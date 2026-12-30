import { Prisma } from '../../generated/prisma/client';
import type { BookingStatus, CourtStatus } from '../../generated/prisma/enums';
import type { TransactionClient } from '../../common/database/run-in-transaction';

/**
 * Locks and occupancy queries of one court. The booking module (M6, BookingsService) takes the
 * same lock before it checks maintenance and existing bookings and inserts a booking, so that a
 * booking and a maintenance window or a deactivation of the same court never pass their checks
 * side by side.
 *
 * Lock order (global): idempotency key → facility_settings → user rows → court → booking.
 */

/** At most this many conflicting rows are listed in an error; `total` gives the full count. */
export const MAX_LISTED = 50;

export interface LockedCourt {
  id: string;
  code: string;
  name: string;
  status: CourtStatus;
  updatedAt: Date;
}

/** `SELECT … FROM courts WHERE id = $1 FOR UPDATE`; null when the court does not exist. */
export async function lockCourt(tx: TransactionClient, id: string): Promise<LockedCourt | null> {
  const rows = await tx.$queryRaw<
    { id: string; code: string; name: string; status: CourtStatus; updated_at: Date }[]
  >`SELECT id, code, name, status, updated_at FROM courts WHERE id = ${id}::uuid FOR UPDATE`;
  const row = rows[0];
  return row === undefined
    ? null
    : { id: row.id, code: row.code, name: row.name, status: row.status, updatedAt: row.updated_at };
}

export interface OccupyingBooking {
  id: string;
  code: string;
  courtName: string;
  startAt: string;
  endAt: string;
  status: BookingStatus;
}

/**
 * Bookings that hold the court during [from, to) at `now` (to = null: no end).
 *
 * "Holds the court" is the business rule: CONFIRMED, CHECKED_IN, and PENDING_DEPOSIT whose hold
 * has not expired by `now`. The exclusion constraint bookings_no_overlap goes by status only: a
 * PENDING_DEPOSIT booking whose hold expired keeps blocking new bookings in the database until it
 * becomes EXPIRED (the expiry job, or the booking that wants the slot: bookings/hold-expiry.ts),
 * but it no longer blocks a maintenance window or a deactivation here, because nobody can pay
 * for it any more.
 * Bookings that already ended are ignored.
 */
export async function occupyingBookings(
  tx: TransactionClient,
  courtId: string,
  from: Date,
  to: Date | null,
  now: Date,
): Promise<{ total: number; bookings: OccupyingBooking[] }> {
  const upper = to === null ? Prisma.empty : Prisma.sql`AND b.start_at < ${to}`;
  const rows = await tx.$queryRaw<
    {
      id: string;
      code: string;
      court_name: string;
      start_at: Date;
      end_at: Date;
      status: BookingStatus;
      total: number;
    }[]
  >`
    SELECT b.id, b.code, c.name AS court_name, b.start_at, b.end_at, b.status,
      count(*) OVER ()::int AS total
    FROM bookings b
    JOIN courts c ON c.id = b.court_id
    WHERE b.court_id = ${courtId}::uuid
      AND b.end_at > ${from} ${upper}
      AND b.end_at > ${now}
      AND (
        b.status IN ('CONFIRMED', 'CHECKED_IN')
        OR (b.status = 'PENDING_DEPOSIT' AND b.hold_expires_at > ${now})
      )
    ORDER BY b.start_at, b.code
    LIMIT ${MAX_LISTED}`;
  return {
    total: rows[0]?.total ?? 0,
    bookings: rows.map((row) => ({
      id: row.id,
      code: row.code,
      courtName: row.court_name,
      startAt: row.start_at.toISOString(),
      endAt: row.end_at.toISOString(),
      status: row.status,
    })),
  };
}

export interface OverlappingMaintenance {
  id: string;
  startAt: string;
  endAt: string;
}

/** Maintenance windows of the court, not cancelled, that share a moment with [from, to). */
export async function overlappingMaintenances(
  tx: TransactionClient,
  courtId: string,
  from: Date,
  to: Date,
): Promise<OverlappingMaintenance[]> {
  const rows = await tx.$queryRaw<{ id: string; start_at: Date; end_at: Date }[]>`
    SELECT id, start_at, end_at FROM court_maintenances
    WHERE court_id = ${courtId}::uuid AND cancelled_at IS NULL
      AND start_at < ${to} AND end_at > ${from}
    ORDER BY start_at
    LIMIT ${MAX_LISTED}`;
  return rows.map((row) => ({
    id: row.id,
    startAt: row.start_at.toISOString(),
    endAt: row.end_at.toISOString(),
  }));
}
