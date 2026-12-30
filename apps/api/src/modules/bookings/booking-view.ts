import { formatMinute, vietnamDateOf, vietnamMinuteOf } from '../../common/time/vietnam-time';
import { BookingStatus, DayType } from '../../generated/prisma/enums';
import type { PricedSlot } from '../pricing/slot-pricing';
import type { BookingDto, BookingPricingDto } from './dto/booking.dto';

/**
 * What a booking stores in pricing_snapshot (M6): the M5 shape { dayType, segments } plus what
 * the customer was shown next to it. Amounts and terms are also columns; the snapshot keeps the
 * detail they were computed from.
 */
export interface BookingSnapshot {
  dayType: DayType;
  holidayName: string | null;
  depositPercent: number;
  segments: { startAt: string; endAt: string; pricePerHour: number; amount: number }[];
  totalAmount: number;
  depositAmount: number;
}

export function bookingSnapshotOf(priced: PricedSlot): BookingSnapshot {
  return {
    dayType: priced.quote.dayType,
    holidayName: priced.holidayName,
    depositPercent: priced.quote.depositPercent,
    segments: priced.quote.segments.map((segment) => ({ ...segment })),
    totalAmount: priced.quote.totalAmount,
    depositAmount: priced.quote.depositAmount,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const DAY_TYPES: readonly unknown[] = Object.values(DayType);

/** Reads any stored snapshot (M6, the seed's M2 shape, or none) without trusting its shape. */
export function pricingOf(snapshot: unknown): BookingPricingDto {
  if (!isRecord(snapshot)) {
    return { dayType: null, holidayName: null, depositPercent: null, segments: [] };
  }
  const segments = Array.isArray(snapshot.segments)
    ? snapshot.segments.filter(
        (segment): segment is BookingPricingDto['segments'][number] =>
          isRecord(segment) &&
          typeof segment.startAt === 'string' &&
          typeof segment.endAt === 'string' &&
          typeof segment.pricePerHour === 'number' &&
          typeof segment.amount === 'number',
      )
    : [];
  return {
    dayType: DAY_TYPES.includes(snapshot.dayType) ? (snapshot.dayType as DayType) : null,
    holidayName: typeof snapshot.holidayName === 'string' ? snapshot.holidayName : null,
    depositPercent: typeof snapshot.depositPercent === 'number' ? snapshot.depositPercent : null,
    segments: segments.map((segment) => ({
      startAt: segment.startAt,
      endAt: segment.endAt,
      pricePerHour: segment.pricePerHour,
      amount: segment.amount,
    })),
  };
}

export interface BookingRow {
  id: string;
  code: string;
  status: BookingStatus;
  source: BookingDto['source'];
  startAt: Date;
  endAt: Date;
  totalAmount: number;
  depositAmount: number;
  paidAmount: number;
  pricingSnapshot: unknown;
  cancelDeadlineAt: Date;
  refundPercent: number;
  holdExpiresAt: Date | null;
  createdAt: Date;
  court: { id: string; code: string; name: string };
}

export const BOOKING_ROW_SELECT = {
  id: true,
  code: true,
  status: true,
  source: true,
  startAt: true,
  endAt: true,
  totalAmount: true,
  depositAmount: true,
  paidAmount: true,
  pricingSnapshot: true,
  cancelDeadlineAt: true,
  refundPercent: true,
  holdExpiresAt: true,
  createdAt: true,
  court: { select: { id: true, code: true, name: true } },
} as const;

/** Local end time; a booking ending at midnight shows 24:00 on its own date. */
function endTimeOf(startAt: Date, endAt: Date): string {
  return vietnamDateOf(endAt) !== vietnamDateOf(startAt) && vietnamMinuteOf(endAt) === 0
    ? '24:00'
    : formatMinute(vietnamMinuteOf(endAt));
}

/**
 * The customer's view of a booking. Contact details are left out on purpose: the customer knows
 * them, and this body is also stored with the idempotency key.
 */
export function toBookingDto(row: BookingRow, serverTime: Date): BookingDto {
  const holdActive =
    row.status === BookingStatus.PENDING_DEPOSIT &&
    row.holdExpiresAt !== null &&
    serverTime.getTime() < row.holdExpiresAt.getTime();
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    source: row.source,
    court: { ...row.court },
    date: vietnamDateOf(row.startAt),
    startTime: formatMinute(vietnamMinuteOf(row.startAt)),
    endTime: endTimeOf(row.startAt, row.endAt),
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
    totalAmount: row.totalAmount,
    depositAmount: row.depositAmount,
    paidAmount: row.paidAmount,
    amountDue: row.totalAmount - row.paidAmount,
    depositDue: Math.max(0, row.depositAmount - row.paidAmount),
    pricing: pricingOf(row.pricingSnapshot),
    cancelDeadlineAt: row.cancelDeadlineAt.toISOString(),
    refundPercent: row.refundPercent,
    holdExpiresAt: row.holdExpiresAt?.toISOString() ?? null,
    holdActive,
    createdAt: row.createdAt.toISOString(),
    serverTime: serverTime.toISOString(),
  };
}
