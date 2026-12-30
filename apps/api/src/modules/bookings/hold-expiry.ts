import { Prisma } from '../../generated/prisma/client';
import type { TransactionClient } from '../../common/database/run-in-transaction';

/**
 * PENDING_DEPOSIT → EXPIRED for holds that ran out. One implementation for both callers:
 *
 * - the booking that needs the slot ('slot'): waits for the rows (FOR UPDATE, ordered by id, the
 *   global lock order for bookings), because the exclusion constraint bookings_no_overlap goes
 *   by status and would otherwise reject the new booking until the job ran;
 * - the background job ('batch'): FOR UPDATE SKIP LOCKED, so several workers, or a worker and a
 *   booking, never wait for each other and never process the same row twice.
 *
 * A hold is still valid while now < hold_expires_at, so it expires when hold_expires_at <= now.
 * The status is checked again in the UPDATE itself: a row another transaction changed while this
 * one waited (paid, cancelled, already expired) is left alone, and exactly one HOLD_EXPIRED
 * history row is written per booking that actually changed.
 */

export type ExpiryScope =
  { kind: 'slot'; courtId: string; from: Date; to: Date } | { kind: 'batch'; limit: number };

export const HOLD_EXPIRED_REASON = 'HOLD_EXPIRED';

export async function expireHolds(
  tx: TransactionClient,
  now: Date,
  scope: ExpiryScope,
): Promise<string[]> {
  const due =
    scope.kind === 'slot'
      ? Prisma.sql`
          SELECT id FROM bookings
          WHERE status = 'PENDING_DEPOSIT' AND hold_expires_at <= ${now}
            AND court_id = ${scope.courtId}::uuid
            AND start_at < ${scope.to} AND end_at > ${scope.from}
          ORDER BY id
          FOR UPDATE`
      : Prisma.sql`
          SELECT id FROM bookings
          WHERE status = 'PENDING_DEPOSIT' AND hold_expires_at <= ${now}
          ORDER BY hold_expires_at, id
          LIMIT ${scope.limit}
          FOR UPDATE SKIP LOCKED`;

  const rows = await tx.$queryRaw<{ booking_id: string }[]>`
    WITH due AS (${due}),
    expired AS (
      UPDATE bookings b
      SET status = 'EXPIRED', updated_at = ${now}
      FROM due
      WHERE b.id = due.id AND b.status = 'PENDING_DEPOSIT' AND b.hold_expires_at <= ${now}
      RETURNING b.id
    )
    INSERT INTO booking_status_histories
      (booking_id, from_status, to_status, actor_type, changed_by, reason_code, created_at)
    SELECT id, 'PENDING_DEPOSIT'::booking_status, 'EXPIRED'::booking_status, 'SYSTEM'::actor_type,
      NULL::uuid, ${HOLD_EXPIRED_REASON}, ${now}
    FROM expired
    RETURNING booking_id`;
  return rows.map((row) => row.booking_id);
}
