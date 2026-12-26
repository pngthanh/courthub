import { DayType } from '../../generated/prisma/enums';
import { atVietnamMinute, dayOfWeek, isCalendarDate } from '../../common/time/vietnam-time';

/**
 * Pure price calculation: no database, no network, no clock, and inputs are never modified. The
 * quote endpoint (M5) and the booking module (M6) read the data, then call these functions, so a
 * quote and the price stored with a booking come from the same code.
 *
 * Money is whole Vietnamese dong in integers. Times of day are minutes after Vietnam midnight on
 * the 30-minute grid; 1440 is 24:00.
 */

/** bookings.total_amount and the other amount columns are PostgreSQL integers. */
export const MAX_STORED_AMOUNT = 2_147_483_647;

export interface PriceBand {
  /** Inclusive. */
  startMinute: number;
  /** Exclusive. */
  endMinute: number;
  /** Whole dong per hour. */
  pricePerHour: number;
}

export interface PriceSegment {
  /** ISO 8601 instant (UTC), inclusive. */
  startAt: string;
  /** ISO 8601 instant (UTC), exclusive. */
  endAt: string;
  pricePerHour: number;
  /** minutes × pricePerHour ÷ 60, whole dong. */
  amount: number;
}

/** The shape stored in bookings.pricing_snapshot (same as the seed's sample bookings). */
export interface PricingSnapshot {
  dayType: DayType;
  segments: PriceSegment[];
}

export interface QuoteInput {
  /** Vietnam date, YYYY-MM-DD. */
  date: string;
  startMinute: number;
  endMinute: number;
  dayType: DayType;
  /** Bands of `dayType` only. */
  bands: readonly PriceBand[];
  /** Whole percent, 0–100. */
  depositPercent: number;
}

export interface PriceQuote {
  date: string;
  dayType: DayType;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  segments: PriceSegment[];
  totalAmount: number;
  depositPercent: number;
  depositAmount: number;
  remainingAmount: number;
}

export type PricingProblem =
  /** Part of the time has no price. */
  | { kind: 'uncovered'; gaps: { startMinute: number; endMinute: number }[] }
  /** Two bands claim the same minutes, so some minutes would be priced twice. */
  | { kind: 'overlap'; first: PriceBand; second: PriceBand }
  /** An amount does not fit the integer columns, or an intermediate product is not exact. */
  | { kind: 'overflow' }
  /** The request itself is not a valid range (programming error of the caller). */
  | { kind: 'invalid-input'; message: string };

export class PricingError extends Error {
  constructor(readonly problem: PricingProblem) {
    super(`Pricing failed: ${problem.kind}`);
    this.name = 'PricingError';
  }
}

const SATURDAY = 6;
const SUNDAY = 0;
const SLOT = 30;

/** Holidays first, then Saturday and Sunday, otherwise a weekday. */
export function dayTypeOf(date: string, isHoliday: boolean): DayType {
  if (!isCalendarDate(date)) {
    throw new PricingError({ kind: 'invalid-input', message: `not a calendar date: ${date}` });
  }
  if (isHoliday) {
    return DayType.HOLIDAY;
  }
  const weekday = dayOfWeek(date);
  return weekday === SATURDAY || weekday === SUNDAY ? DayType.WEEKEND : DayType.WEEKDAY;
}

function isSlotMinute(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 1440 && value % SLOT === 0;
}

/** Throws when two bands share a minute. Works on a sorted copy. */
export function assertNoOverlap(bands: readonly PriceBand[]): PriceBand[] {
  const sorted = [...bands].sort(
    (left, right) => left.startMinute - right.startMinute || left.endMinute - right.endMinute,
  );
  let previous: PriceBand | undefined;
  for (const current of sorted) {
    if (previous !== undefined && current.startMinute < previous.endMinute) {
      throw new PricingError({ kind: 'overlap', first: { ...previous }, second: { ...current } });
    }
    previous = current;
  }
  return sorted;
}

/** minutes × pricePerHour ÷ 60, checked to be exact and to fit an integer column. */
function amountOf(minutes: number, pricePerHour: number): number {
  const product = minutes * pricePerHour;
  if (!Number.isSafeInteger(product) || product % 60 !== 0) {
    throw new PricingError({ kind: 'overflow' });
  }
  const amount = product / 60;
  if (amount > MAX_STORED_AMOUNT) {
    throw new PricingError({ kind: 'overflow' });
  }
  return amount;
}

/**
 * Splits [startMinute, endMinute) of `date` over the bands: every minute is priced exactly once,
 * by the band that contains it. Throws `uncovered` (with the gaps) when some minute has no band,
 * `overlap` when bands overlap — never a price of 0 or a default price.
 */
export function priceSegments(
  date: string,
  startMinute: number,
  endMinute: number,
  bands: readonly PriceBand[],
): { segments: PriceSegment[]; totalAmount: number } {
  if (!isCalendarDate(date)) {
    throw new PricingError({ kind: 'invalid-input', message: `not a calendar date: ${date}` });
  }
  if (!isSlotMinute(startMinute) || !isSlotMinute(endMinute) || startMinute >= endMinute) {
    throw new PricingError({
      kind: 'invalid-input',
      message: `not a range on the half-hour grid: ${startMinute}–${endMinute}`,
    });
  }
  for (const band of bands) {
    if (
      !isSlotMinute(band.startMinute) ||
      !isSlotMinute(band.endMinute) ||
      band.startMinute >= band.endMinute ||
      !Number.isSafeInteger(band.pricePerHour) ||
      band.pricePerHour <= 0
    ) {
      throw new PricingError({ kind: 'invalid-input', message: 'invalid price band' });
    }
  }

  const sorted = assertNoOverlap(bands);
  const segments: PriceSegment[] = [];
  const gaps: { startMinute: number; endMinute: number }[] = [];
  let cursor = startMinute;
  let totalAmount = 0;

  for (const band of sorted) {
    if (cursor >= endMinute) {
      break;
    }
    if (band.endMinute <= cursor) {
      continue;
    }
    if (band.startMinute > cursor) {
      const gapEnd = Math.min(band.startMinute, endMinute);
      gaps.push({ startMinute: cursor, endMinute: gapEnd });
      cursor = gapEnd;
      if (cursor >= endMinute) {
        break;
      }
    }
    const to = Math.min(endMinute, band.endMinute);
    const amount = amountOf(to - cursor, band.pricePerHour);
    segments.push({
      startAt: atVietnamMinute(date, cursor).toISOString(),
      endAt: atVietnamMinute(date, to).toISOString(),
      pricePerHour: band.pricePerHour,
      amount,
    });
    totalAmount += amount;
    if (totalAmount > MAX_STORED_AMOUNT) {
      throw new PricingError({ kind: 'overflow' });
    }
    cursor = to;
  }
  if (cursor < endMinute) {
    gaps.push({ startMinute: cursor, endMinute });
  }
  if (gaps.length > 0) {
    throw new PricingError({ kind: 'uncovered', gaps });
  }
  return { segments, totalAmount };
}

/**
 * Deposit = min(total, ceilDiv(total × percent, 100000) × 1000): the percentage, rounded up to a
 * whole thousand dong, never more than the total. Integers only.
 * 65,000 đ at 30% → 19,500 → 20,000 đ; 500 đ at 30% → 500 đ.
 */
export function depositFor(totalAmount: number, depositPercent: number): number {
  if (
    !Number.isSafeInteger(totalAmount) ||
    totalAmount < 0 ||
    totalAmount > MAX_STORED_AMOUNT ||
    !Number.isInteger(depositPercent) ||
    depositPercent < 0 ||
    depositPercent > 100
  ) {
    throw new PricingError({ kind: 'invalid-input', message: 'invalid total or percent' });
  }
  const numerator = totalAmount * depositPercent;
  const thousands = Math.floor((numerator + 99_999) / 100_000);
  return Math.min(totalAmount, thousands * 1_000);
}

/** The full quote: segments, total, deposit and the rest, for one Vietnam date. */
export function quotePrice(input: QuoteInput): PriceQuote {
  const { segments, totalAmount } = priceSegments(
    input.date,
    input.startMinute,
    input.endMinute,
    input.bands,
  );
  const depositAmount = depositFor(totalAmount, input.depositPercent);
  return {
    date: input.date,
    dayType: input.dayType,
    startAt: atVietnamMinute(input.date, input.startMinute).toISOString(),
    endAt: atVietnamMinute(input.date, input.endMinute).toISOString(),
    durationMinutes: input.endMinute - input.startMinute,
    segments,
    totalAmount,
    depositPercent: input.depositPercent,
    depositAmount,
    remainingAmount: totalAmount - depositAmount,
  };
}

/** What a booking stores (M6): the day type and the segments of the quote. */
export function snapshotOf(quote: PriceQuote): PricingSnapshot {
  return {
    dayType: quote.dayType,
    segments: quote.segments.map((segment) => ({ ...segment })),
  };
}
