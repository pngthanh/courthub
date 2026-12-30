import { Injectable } from '@nestjs/common';
import { readDecisionTime } from '../../common/database/decision-time';
import { runInTransaction, type TransactionClient } from '../../common/database/run-in-transaction';
import type { AppException } from '../../common/errors/app.exception';
import { toException } from '../../common/errors/error-definition';
import { addDays, SLOT_MINUTES, vietnamDateOf } from '../../common/time/vietnam-time';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { BookingHoursDto, QuoteDto, QuoteRequestDto } from './dto/quote.dto';
import { PricingErrors } from './pricing.errors';
import {
  openingAndDurationError,
  type PricedSlot,
  parseSlotTimes,
  priceSlot,
  SETTINGS_FOR_PRICING,
} from './slot-pricing';

/** A quote may be asked for today up to this many days ahead. */
export const QUOTE_MAX_DAYS_AHEAD = 365;

type Outcome = { kind: 'done'; quote: QuoteDto } | { kind: 'rejected'; error: AppException };

/**
 * Price quotes for one Vietnam date. Reads the settings, the holiday and the bands in one
 * REPEATABLE READ transaction: an Admin saving prices or hours at the same moment is seen either
 * entirely or not at all, never half. Nothing is locked or written.
 *
 * Checked here because they decide whether the time can be priced: date (today … +365 days),
 * half-hour grid, opening hours, minimum and maximum duration. Not checked here because they only
 * apply when booking (BookingsService): lead time, the booking window (maxAdvanceDays), free
 * courts, maintenance and the pending-hold limit. A quote holds nothing.
 *
 * Since M6 the answer also carries the booking terms (hold, cancellation deadline, refund) and a
 * fingerprint of everything shown; POST /bookings recomputes both and refuses a booking whose
 * price or terms changed since (409 PRICE_CHANGED).
 */
@Injectable()
export class QuoteService {
  constructor(private readonly prisma: PrismaService) {}

  async hours(): Promise<BookingHoursDto> {
    const [settings, now] = await Promise.all([
      this.prisma.facilitySettings.findUnique({
        where: { id: 1 },
        select: {
          timezone: true,
          openMinute: true,
          closeMinute: true,
          minDurationMinutes: true,
          maxDurationMinutes: true,
        },
      }),
      readDecisionTime(this.prisma),
    ]);
    if (settings === null) {
      throw toException(PricingErrors.settingsMissing);
    }
    return { ...settings, slotMinutes: SLOT_MINUTES, today: vietnamDateOf(now) };
  }

  async quote(input: QuoteRequestDto): Promise<QuoteDto> {
    const { startMinute, endMinute } = parseSlotTimes(input.startTime, input.endTime);
    const outcome = await runInTransaction(
      this.prisma,
      (tx) => this.decide(tx, input.date, startMinute, endMinute),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    if (outcome.kind === 'rejected') {
      throw outcome.error;
    }
    return outcome.quote;
  }

  private async decide(
    tx: TransactionClient,
    date: string,
    startMinute: number,
    endMinute: number,
  ): Promise<Outcome> {
    const now = await readDecisionTime(tx);
    const settings = await tx.facilitySettings.findUnique({
      where: { id: 1 },
      select: SETTINGS_FOR_PRICING,
    });
    if (settings === null) {
      return { kind: 'rejected', error: toException(PricingErrors.settingsMissing) };
    }

    const today = vietnamDateOf(now);
    const latest = addDays(today, QUOTE_MAX_DAYS_AHEAD);
    if (date < today || date > latest) {
      return {
        kind: 'rejected',
        error: toException(PricingErrors.dateOutOfRange, {
          earliestDate: today,
          latestDate: latest,
        }),
      };
    }
    const slotError = openingAndDurationError(settings, startMinute, endMinute);
    if (slotError !== null) {
      return { kind: 'rejected', error: slotError };
    }

    const priced = await priceSlot(tx, settings, date, startMinute, endMinute);
    if (priced.kind === 'rejected') {
      return priced;
    }
    return { kind: 'done', quote: toQuoteDto(priced, now) };
  }
}

/** The quote as the API returns it; the booking module reuses it for PRICE_CHANGED details. */
export function toQuoteDto(priced: PricedSlot, now: Date): QuoteDto {
  return {
    ...priced.quote,
    holidayName: priced.holidayName,
    quotedAt: now.toISOString(),
    terms: priced.terms,
    fingerprint: priced.fingerprint,
  };
}
