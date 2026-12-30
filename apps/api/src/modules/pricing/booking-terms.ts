import { createHash } from 'node:crypto';
import type { PriceQuote } from './pricing';

/**
 * The terms a customer agrees to when booking a slot (BR-17, BR-18), next to the price. Kept in
 * one place: the quote shows them, the booking stores them, and the fingerprint covers them, so
 * the three cannot disagree.
 */

/**
 * Share of the amount paid that a cancellation before the deadline refunds. The project's demo
 * data and policy use 100%; a cancellation after the deadline is the cancellation module's
 * decision, not stored here.
 */
export const REFUND_PERCENT_BEFORE_DEADLINE = 100;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export interface TermsSettings {
  /** How long an online booking waits for its deposit, minutes. */
  holdMinutes: number;
  /** Hours before the start after which the customer can no longer cancel by themselves. */
  cancelCutoffHours: number;
}

export interface BookingTerms {
  holdMinutes: number;
  /** startAt − cancelCutoffHours. Can already be past when the booking starts soon. */
  cancelDeadlineAt: string;
  refundPercent: number;
}

export function bookingTerms(startAt: Date, settings: TermsSettings): BookingTerms {
  return {
    holdMinutes: settings.holdMinutes,
    cancelDeadlineAt: new Date(
      startAt.getTime() - settings.cancelCutoffHours * HOUR_MS,
    ).toISOString(),
    refundPercent: REFUND_PERCENT_BEFORE_DEADLINE,
  };
}

/**
 * When a new hold runs out: `holdMinutes` after the decision time, but never after the start
 * (CHECK bookings_hold_before_start). The caller guarantees startAt > now, so the hold is always
 * in the future.
 */
export function holdExpiryOf(now: Date, startAt: Date, holdMinutes: number): Date {
  return new Date(Math.min(now.getTime() + holdMinutes * MINUTE_MS, startAt.getTime()));
}

/**
 * Identifies what the customer was shown: day type, every segment, total, deposit and terms.
 * Recomputed on the server when booking; a different value means prices, holidays or the policy
 * changed since the quote, and the customer must look at the new price again.
 *
 * It is a comparison value, not a secret or a signature: the booking never uses an amount sent
 * by the client, so a forged fingerprint can only make the request fail.
 */
export function quoteFingerprint(quote: PriceQuote, terms: BookingTerms): string {
  const canonical = JSON.stringify([
    quote.date,
    quote.startAt,
    quote.endAt,
    quote.dayType,
    quote.segments.map((segment) => [
      segment.startAt,
      segment.endAt,
      segment.pricePerHour,
      segment.amount,
    ]),
    quote.totalAmount,
    quote.depositPercent,
    quote.depositAmount,
    terms.holdMinutes,
    terms.cancelDeadlineAt,
    terms.refundPercent,
  ]);
  return createHash('sha256').update(canonical).digest('hex');
}
