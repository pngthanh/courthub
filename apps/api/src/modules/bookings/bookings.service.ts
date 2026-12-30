import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { readDecisionTime } from '../../common/database/decision-time';
import {
  getPostgresErrorCode,
  getViolatedConstraint,
  PostgresErrorCode,
} from '../../common/database/postgres-error';
import { runInTransaction, type TransactionClient } from '../../common/database/run-in-transaction';
import { CommonErrors } from '../../common/errors/common-errors';
import { toException } from '../../common/errors/error-definition';
import {
  claimIdempotencyKey,
  requestHash,
  saveIdempotentResponse,
} from '../../common/idempotency/idempotency-keys';
import { offsetOf, pageInfo } from '../../common/pagination/pagination';
import { atVietnamMinute } from '../../common/time/vietnam-time';
import { BookingStatus, Role, UserStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { lockCourt, occupyingBookings, overlappingMaintenances } from '../courts/court-occupancy';
import { holdExpiryOf } from '../pricing/booking-terms';
import { PricingErrors } from '../pricing/pricing.errors';
import { toQuoteDto } from '../pricing/quote.service';
import {
  openingAndDurationError,
  parseSlotTimes,
  type PricingSettings,
  priceSlot,
} from '../pricing/slot-pricing';
import { bookingWindowProblem, newBookingCode, type WindowSettings } from './booking-rules';
import {
  BOOKING_ROW_SELECT,
  bookingSnapshotOf,
  type BookingRow,
  toBookingDto,
} from './booking-view';
import { BookingErrors } from './bookings.errors';
import type {
  BookingDetailDto,
  BookingDto,
  BookingPageDto,
  ListMyBookingsQueryDto,
} from './dto/booking.dto';
import type { CreateBookingDto } from './dto/create-booking.dto';
import { expireHolds } from './hold-expiry';

/** Path hashed with the body of a booking request (method + path + normalised body). */
export const CREATE_BOOKING_PATH = '/api/v1/bookings';
/** History reason of the first row of an online booking. */
export const BOOKING_CREATED_REASON = 'BOOKING_CREATED';
/** A fresh random code that collides is drawn again this many times at most. */
const MAX_CODE_ATTEMPTS = 5;

export interface CreateBookingResult {
  status: number;
  body: BookingDto;
  /** True when the answer is the stored response of an earlier identical request. */
  replayed: boolean;
}

interface LockedSettings extends PricingSettings, WindowSettings {
  maxPendingPerCustomer: number;
}

interface LockedCustomer {
  role: Role;
  status: UserStatus;
  fullName: string;
  phone: string;
}

/**
 * Online bookings of customers (M6): create one waiting for its deposit, list and read one's own.
 *
 * Creating runs in one transaction that takes its locks in the global order
 *   idempotency key → facility_settings FOR SHARE → customer FOR NO KEY UPDATE → court FOR UPDATE
 *   → bookings (expired holds of the slot) FOR UPDATE, by id
 * then reads the database clock and checks everything again, because anything may have changed
 * while it waited. Every refusal throws, so the transaction rolls back with the idempotency key:
 * only a successful booking leaves a key behind.
 */
@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(
    customerId: string,
    idempotencyKey: string,
    input: CreateBookingDto,
  ): Promise<CreateBookingResult> {
    const { startMinute, endMinute } = parseSlotTimes(input.startTime, input.endTime);
    // The normalised request: only the fields the DTO accepts, in canonical form, so a retry
    // that differs only in key order or UUID case still counts as the same request.
    const request = {
      courtId: input.courtId.toLowerCase(),
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      expectedFingerprint: input.expectedFingerprint,
    };
    const hash = requestHash('POST', CREATE_BOOKING_PATH, request);

    let result: CreateBookingResult;
    try {
      result = await runInTransaction(this.prisma, (tx) =>
        this.createIn(tx, customerId, idempotencyKey, hash, request, startMinute, endMinute),
      );
    } catch (error) {
      // Only a writer that skipped the court lock (seed, manual SQL) can make the constraint
      // fire: the slot is taken all the same.
      if (
        getPostgresErrorCode(error) === PostgresErrorCode.ExclusionViolation &&
        getViolatedConstraint(error) === 'bookings_no_overlap'
      ) {
        throw toException(BookingErrors.slotTaken);
      }
      throw error;
    }
    if (!result.replayed) {
      this.logger.log(
        { bookingId: result.body.id, code: result.body.code, courtId: request.courtId },
        'Online booking created',
      );
    }
    return result;
  }

  private async createIn(
    tx: TransactionClient,
    customerId: string,
    idempotencyKey: string,
    hash: string,
    request: CreateBookingDto,
    startMinute: number,
    endMinute: number,
  ): Promise<CreateBookingResult> {
    // 1. The key: first, so a repeated request waits here and never takes the other locks.
    const claim = await claimIdempotencyKey(tx, customerId, idempotencyKey, hash);
    if (claim.kind === 'replay') {
      return { status: claim.status, body: claim.body as BookingDto, replayed: true };
    }
    if (claim.kind === 'reused') {
      throw toException(BookingErrors.idempotencyKeyReused);
    }

    // 2. Settings FOR SHARE: hours, prices, holidays and the deposit cannot change until commit
    //    (their writers lock this row FOR UPDATE), so the price below comes from one version.
    const settings = await this.lockSettings(tx);

    // 3. The customer FOR NO KEY UPDATE: two bookings of the same customer queue here, so the
    //    pending-hold limit is counted after the other one committed. This mode does not block
    //    the FOR KEY SHARE locks that foreign keys take (inserting tokens, keys or bookings that
    //    reference the account), only other writers of the row such as a lock or a role change.
    const customer = await this.lockCustomer(tx, customerId);
    if (customer?.role !== Role.CUSTOMER) {
      throw toException(BookingErrors.notCustomer);
    }
    if (customer.status !== UserStatus.ACTIVE) {
      throw toException(BookingErrors.accountLocked);
    }

    // 4. The court FOR UPDATE: the lock maintenance, deactivation and other bookings of this
    //    court take too (contract in docs/courts-and-pricing.md).
    const court = await lockCourt(tx, request.courtId);
    if (court === null) {
      throw toException(BookingErrors.courtNotFound);
    }
    if (court.status !== 'ACTIVE') {
      throw toException(BookingErrors.courtNotBookable);
    }

    // 5. The decision time, after every lock that may have waited.
    const now = await readDecisionTime(tx);
    const startAt = atVietnamMinute(request.date, startMinute);
    const endAt = atVietnamMinute(request.date, endMinute);

    const windowProblem = bookingWindowProblem(request.date, startAt, now, settings);
    if (windowProblem?.kind === 'date') {
      throw toException(BookingErrors.dateOutOfRange, {
        earliestDate: windowProblem.earliestDate,
        latestDate: windowProblem.latestDate,
      });
    }
    if (windowProblem?.kind === 'too-soon') {
      throw toException(BookingErrors.tooSoon, {
        earliestStartAt: windowProblem.earliestStartAt.toISOString(),
        minLeadMinutes: settings.minLeadMinutes,
      });
    }
    const slotError = openingAndDurationError(settings, startMinute, endMinute);
    if (slotError !== null) {
      throw slotError;
    }

    // Holds still running (now < hold_expires_at); an expired hold never counts.
    const pending = await this.activePendingCount(tx, customerId, now);
    if (pending >= settings.maxPendingPerCustomer) {
      throw toException(BookingErrors.pendingLimitReached, {
        limit: settings.maxPendingPerCustomer,
      });
    }

    if ((await overlappingMaintenances(tx, court.id, startAt, endAt)).length > 0) {
      throw toException(BookingErrors.courtUnderMaintenance);
    }

    // 6. Holds of this slot that ran out still block it in bookings_no_overlap (status-based):
    //    expire them here, whether or not the job has run.
    await expireHolds(tx, now, { kind: 'slot', courtId: court.id, from: startAt, to: endAt });
    if ((await occupyingBookings(tx, court.id, startAt, endAt, now)).total > 0) {
      throw toException(BookingErrors.slotTaken);
    }

    // 7. The price again, from the data locked above; never from the client.
    const priced = await priceSlot(tx, settings, request.date, startMinute, endMinute);
    if (priced.kind === 'rejected') {
      throw priced.error;
    }
    if (priced.fingerprint !== request.expectedFingerprint) {
      throw toException(BookingErrors.priceChanged, { quote: toQuoteDto(priced, now) });
    }

    // 8. The booking, its first history row and the stored response, all in this transaction.
    const id = await this.insertBooking(tx, {
      customerId,
      courtId: court.id,
      contactName: customer.fullName,
      contactPhone: customer.phone,
      startAt,
      endAt,
      totalAmount: priced.quote.totalAmount,
      depositAmount: priced.quote.depositAmount,
      snapshot: bookingSnapshotOf(priced),
      cancelDeadlineAt: new Date(priced.terms.cancelDeadlineAt),
      refundPercent: priced.terms.refundPercent,
      holdExpiresAt: holdExpiryOf(now, startAt, settings.holdMinutes),
      now,
    });
    await tx.bookingStatusHistory.create({
      data: {
        bookingId: id,
        fromStatus: null,
        toStatus: BookingStatus.PENDING_DEPOSIT,
        actorType: 'USER',
        changedById: customerId,
        reasonCode: BOOKING_CREATED_REASON,
        createdAt: now,
      },
    });
    const row = await tx.booking.findUniqueOrThrow({ where: { id }, select: BOOKING_ROW_SELECT });
    const body = toBookingDto(row, now);
    await saveIdempotentResponse(tx, customerId, idempotencyKey, HttpStatus.CREATED, body);
    return { status: HttpStatus.CREATED, body, replayed: false };
  }

  private async lockSettings(tx: TransactionClient): Promise<LockedSettings> {
    const rows = await tx.$queryRaw<
      {
        open_minute: number;
        close_minute: number;
        min_duration_minutes: number;
        max_duration_minutes: number;
        min_lead_minutes: number;
        max_advance_days: number;
        max_pending_per_customer: number;
        deposit_percent: number;
        hold_minutes: number;
        cancel_cutoff_hours: number;
      }[]
    >`
      SELECT open_minute, close_minute, min_duration_minutes, max_duration_minutes,
        min_lead_minutes, max_advance_days, max_pending_per_customer, deposit_percent,
        hold_minutes, cancel_cutoff_hours
      FROM facility_settings WHERE id = 1
      FOR SHARE`;
    const row = rows[0];
    if (row === undefined) {
      throw toException(PricingErrors.settingsMissing);
    }
    return {
      openMinute: row.open_minute,
      closeMinute: row.close_minute,
      minDurationMinutes: row.min_duration_minutes,
      maxDurationMinutes: row.max_duration_minutes,
      minLeadMinutes: row.min_lead_minutes,
      maxAdvanceDays: row.max_advance_days,
      maxPendingPerCustomer: row.max_pending_per_customer,
      depositPercent: row.deposit_percent,
      holdMinutes: row.hold_minutes,
      cancelCutoffHours: row.cancel_cutoff_hours,
    };
  }

  private async lockCustomer(tx: TransactionClient, id: string): Promise<LockedCustomer | null> {
    const rows = await tx.$queryRaw<
      { role: Role; status: UserStatus; full_name: string; phone: string }[]
    >`SELECT role, status, full_name, phone FROM users WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
    const row = rows[0];
    return row === undefined
      ? null
      : { role: row.role, status: row.status, fullName: row.full_name, phone: row.phone };
  }

  private async activePendingCount(
    tx: TransactionClient,
    customerId: string,
    now: Date,
  ): Promise<number> {
    const rows = await tx.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM bookings
      WHERE customer_id = ${customerId}::uuid AND status = 'PENDING_DEPOSIT'
        AND hold_expires_at > ${now}`;
    return rows[0]?.count ?? 0;
  }

  /**
   * INSERT with a fresh random code. ON CONFLICT (code) DO NOTHING turns a code collision into
   * "no row" instead of an error, so the transaction stays usable and the next code is tried;
   * the exclusion constraint is not covered by it and still raises 23P01.
   */
  private async insertBooking(
    tx: TransactionClient,
    booking: {
      customerId: string;
      courtId: string;
      contactName: string;
      contactPhone: string;
      startAt: Date;
      endAt: Date;
      totalAmount: number;
      depositAmount: number;
      snapshot: object;
      cancelDeadlineAt: Date;
      refundPercent: number;
      holdExpiresAt: Date;
      now: Date;
    },
  ): Promise<string> {
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
      const code = newBookingCode();
      const rows = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO bookings (
          code, court_id, customer_id, contact_name, contact_phone, start_at, end_at,
          status, source, total_amount, deposit_amount, paid_amount, pricing_snapshot,
          cancel_deadline_at, refund_percent, hold_expires_at, created_by, created_at, updated_at
        ) VALUES (
          ${code}, ${booking.courtId}::uuid, ${booking.customerId}::uuid, ${booking.contactName},
          ${booking.contactPhone}, ${booking.startAt}, ${booking.endAt},
          'PENDING_DEPOSIT', 'ONLINE', ${booking.totalAmount}, ${booking.depositAmount}, 0,
          ${JSON.stringify(booking.snapshot)}::jsonb, ${booking.cancelDeadlineAt},
          ${booking.refundPercent}, ${booking.holdExpiresAt}, ${booking.customerId}::uuid,
          ${booking.now}, ${booking.now}
        )
        ON CONFLICT (code) DO NOTHING
        RETURNING id`;
      const row = rows[0];
      if (row !== undefined) {
        return row.id;
      }
      this.logger.warn({ attempt: attempt + 1 }, 'Booking code collision, drawing another one');
    }
    // 31^8 codes: reaching this means something else is wrong; the client may retry the key.
    throw toException(CommonErrors.serviceBusy);
  }

  async listMine(customerId: string, query: ListMyBookingsQueryDto): Promise<BookingPageDto> {
    const where = {
      customerId,
      ...(query.status === undefined ? {} : { status: query.status }),
    };
    const [serverTime, rows, total] = await Promise.all([
      readDecisionTime(this.prisma),
      this.prisma.booking.findMany({
        where,
        select: BOOKING_ROW_SELECT,
        orderBy: [{ startAt: 'desc' }, { id: 'desc' }],
        skip: offsetOf(query),
        take: query.pageSize,
      }),
      this.prisma.booking.count({ where }),
    ]);
    return {
      items: rows.map((row: BookingRow) => toBookingDto(row, serverTime)),
      pagination: pageInfo(query.page, query.pageSize, total),
      serverTime: serverTime.toISOString(),
    };
  }

  /** One booking of the customer; someone else's booking is "not found", like a wrong id. */
  async getMine(customerId: string, id: string): Promise<BookingDetailDto> {
    const [serverTime, row] = await Promise.all([
      readDecisionTime(this.prisma),
      this.prisma.booking.findFirst({
        where: { id, customerId },
        select: {
          ...BOOKING_ROW_SELECT,
          statusHistory: {
            select: {
              fromStatus: true,
              toStatus: true,
              actorType: true,
              reasonCode: true,
              createdAt: true,
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          },
        },
      }),
    ]);
    if (row === null) {
      throw toException(BookingErrors.bookingNotFound);
    }
    return Object.assign(toBookingDto(row, serverTime), {
      history: row.statusHistory.map((entry) => ({
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        actorType: entry.actorType,
        reasonCode: entry.reasonCode,
        at: entry.createdAt.toISOString(),
      })),
    });
  }
}
