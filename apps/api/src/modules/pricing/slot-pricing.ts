import type { TransactionClient } from '../../common/database/run-in-transaction';
import type { AppException } from '../../common/errors/app.exception';
import { CommonErrors } from '../../common/errors/common-errors';
import { toException } from '../../common/errors/error-definition';
import { formatMinute, parseTimeOfDay } from '../../common/time/vietnam-time';
import { type BookingTerms, bookingTerms, quoteFingerprint } from './booking-terms';
import { dayTypeOf, type PriceQuote, PricingError, quotePrice } from './pricing';
import { PricingErrors } from './pricing.errors';

/**
 * Pricing of one slot from the database, shared by the quote (M5) and the booking (M6) so both
 * apply the same checks and give the same amounts. The caller decides the isolation: the quote
 * reads one REPEATABLE READ snapshot, the booking holds facility_settings FOR SHARE, which every
 * writer of hours, prices, holidays and the deposit locks FOR UPDATE.
 */

export const SETTINGS_FOR_PRICING = {
  openMinute: true,
  closeMinute: true,
  minDurationMinutes: true,
  maxDurationMinutes: true,
  depositPercent: true,
  holdMinutes: true,
  cancelCutoffHours: true,
} as const;

export interface PricingSettings {
  openMinute: number;
  closeMinute: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  depositPercent: number;
  holdMinutes: number;
  cancelCutoffHours: number;
}

export interface PricedSlot {
  quote: PriceQuote;
  holidayName: string | null;
  terms: BookingTerms;
  fingerprint: string;
}

export type SlotPricing =
  ({ kind: 'priced' } & PricedSlot) | { kind: 'rejected'; error: AppException };

/**
 * "HH:mm" → minutes, with the rules a slot needs beyond the DTO pattern: 24:00 only as an end,
 * and the end after the start. Throws 400 VALIDATION_ERROR.
 */
export function parseSlotTimes(
  startTime: string,
  endTime: string,
): { startMinute: number; endMinute: number } {
  const startMinute = parseTimeOfDay(startTime);
  const endMinute = parseTimeOfDay(endTime);
  if (startMinute === undefined || endMinute === undefined) {
    throw toException(CommonErrors.validationFailed, [
      { field: 'startTime', messages: ['startTime and endTime must be HH:mm'] },
    ]);
  }
  if (startMinute === 1440) {
    throw toException(CommonErrors.validationFailed, [
      { field: 'startTime', messages: ['startTime must be before 24:00'] },
    ]);
  }
  if (endMinute <= startMinute) {
    throw toException(CommonErrors.validationFailed, [
      { field: 'endTime', messages: ['endTime must be after startTime'] },
    ]);
  }
  return { startMinute, endMinute };
}

/** Opening hours [open, close) and the duration limits; null when the slot respects both. */
export function openingAndDurationError(
  settings: PricingSettings,
  startMinute: number,
  endMinute: number,
): AppException | null {
  if (startMinute < settings.openMinute || endMinute > settings.closeMinute) {
    return toException(PricingErrors.outsideOpeningHours, {
      openingHours: `${formatMinute(settings.openMinute)}-${formatMinute(settings.closeMinute)}`,
    });
  }
  const duration = endMinute - startMinute;
  if (duration < settings.minDurationMinutes || duration > settings.maxDurationMinutes) {
    return toException(PricingErrors.durationOutOfRange, {
      minDurationMinutes: settings.minDurationMinutes,
      maxDurationMinutes: settings.maxDurationMinutes,
    });
  }
  return null;
}

/**
 * Prices [startMinute, endMinute) of the Vietnam date `date`: holiday > weekend > weekday, the
 * bands of that day type, the deposit, the booking terms and their fingerprint. A price list
 * with a gap or an overlap is a clear 422, never a price of 0.
 */
export async function priceSlot(
  tx: TransactionClient,
  settings: PricingSettings,
  date: string,
  startMinute: number,
  endMinute: number,
): Promise<SlotPricing> {
  const holiday = await tx.holiday.findUnique({
    where: { date: new Date(`${date}T00:00:00.000Z`) },
    select: { name: true },
  });
  const dayType = dayTypeOf(date, holiday !== null);
  const bands = await tx.priceRule.findMany({
    where: { dayType },
    select: { startMinute: true, endMinute: true, pricePerHour: true },
  });

  let quote: PriceQuote;
  try {
    quote = quotePrice({
      date,
      startMinute,
      endMinute,
      dayType,
      bands,
      depositPercent: settings.depositPercent,
    });
  } catch (error) {
    if (error instanceof PricingError) {
      return {
        kind: 'rejected',
        error:
          error.problem.kind === 'uncovered'
            ? toException(PricingErrors.priceTableIncomplete, {
                dayTypes: [dayType],
                gaps: error.problem.gaps,
              })
            : toException(PricingErrors.priceTableInvalid, {
                dayType,
                reason: error.problem.kind,
              }),
      };
    }
    throw error;
  }

  const terms = bookingTerms(new Date(quote.startAt), settings);
  return {
    kind: 'priced',
    quote,
    holidayName: holiday?.name ?? null,
    terms,
    fingerprint: quoteFingerprint(quote, terms),
  };
}
