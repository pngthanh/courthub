import { DayType } from '../../generated/prisma/enums';
import type { PriceBand } from './demo-data';
import { atLocal, dayOfWeek } from './demo-time';

/**
 * Prices the sample bookings of the seed with the demo price list.
 *
 * This is deliberately small: it only handles what the seed needs (a booking inside one local
 * day, bands that cover it). The booking module builds the real pricing rules later; the seed
 * must not depend on it.
 */

export interface PriceSegment {
  /** ISO 8601 instant, inclusive. */
  startAt: string;
  /** ISO 8601 instant, exclusive. */
  endAt: string;
  pricePerHour: number;
  /** Whole dong: minutes × pricePerHour ÷ 60. */
  amount: number;
}

/** What a booking stores about its price (`bookings.pricing_snapshot`). */
export interface PricingSnapshot {
  dayType: DayType;
  segments: PriceSegment[];
}

export interface BookingPrice {
  snapshot: PricingSnapshot;
  totalAmount: number;
}

const SATURDAY = 6;
const SUNDAY = 0;

/** Holidays first, then Saturday and Sunday, otherwise a weekday. */
export function dayTypeOf(date: string, holidays: ReadonlySet<string>): DayType {
  if (holidays.has(date)) {
    return DayType.HOLIDAY;
  }
  const weekday = dayOfWeek(date);
  return weekday === SATURDAY || weekday === SUNDAY ? DayType.WEEKEND : DayType.WEEKDAY;
}

/**
 * Splits [startMinute, endMinute) of a local date over the price bands of its day type.
 * Throws when part of the time has no price, which would mean the demo price list is incomplete.
 */
export function priceBooking(
  date: string,
  startMinute: number,
  endMinute: number,
  dayType: DayType,
  bands: readonly PriceBand[],
): BookingPrice {
  const segments: PriceSegment[] = [];
  let covered = 0;

  for (const band of [...bands].sort((a, b) => a.startMinute - b.startMinute)) {
    const from = Math.max(startMinute, band.startMinute);
    const to = Math.min(endMinute, band.endMinute);
    if (from >= to) {
      continue;
    }
    segments.push({
      startAt: atLocal(date, from).toISOString(),
      endAt: atLocal(date, to).toISOString(),
      pricePerHour: band.pricePerHour,
      amount: ((to - from) * band.pricePerHour) / 60,
    });
    covered += to - from;
  }

  if (covered !== endMinute - startMinute) {
    throw new Error(`The demo price list does not cover ${date} ${startMinute}–${endMinute}`);
  }

  return {
    snapshot: { dayType, segments },
    totalAmount: segments.reduce((sum, segment) => sum + segment.amount, 0),
  };
}

/**
 * Deposit = min(total, total × percent rounded up to a multiple of 1,000 đ), in integers only:
 * `min(total, ceilDiv(total × percent, 100000) × 1000)`.
 */
export function depositAmount(totalAmount: number, depositPercent: number): number {
  const numerator = totalAmount * depositPercent;
  const ceilDiv = Math.floor((numerator + 100_000 - 1) / 100_000);
  return Math.min(totalAmount, ceilDiv * 1_000);
}
