import { Injectable } from '@nestjs/common';
import { readDecisionTime } from '../../common/database/decision-time';
import { runInTransaction, type TransactionClient } from '../../common/database/run-in-transaction';
import type { AppException } from '../../common/errors/app.exception';
import { CommonErrors } from '../../common/errors/common-errors';
import { toException } from '../../common/errors/error-definition';
import {
  addDays,
  formatMinute,
  parseTimeOfDay,
  SLOT_MINUTES,
  vietnamDateOf,
} from '../../common/time/vietnam-time';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { BookingHoursDto, QuoteDto, QuoteRequestDto } from './dto/quote.dto';
import { dayTypeOf, PricingError, quotePrice } from './pricing';
import { PricingErrors } from './pricing.errors';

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
 * apply when booking (M6): lead time, the booking window (maxAdvanceDays), free courts,
 * maintenance and the pending-hold limit. A quote holds nothing.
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
    const startMinute = parseTimeOfDay(input.startTime);
    const endMinute = parseTimeOfDay(input.endTime);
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
      select: {
        openMinute: true,
        closeMinute: true,
        minDurationMinutes: true,
        maxDurationMinutes: true,
        depositPercent: true,
      },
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
    if (startMinute < settings.openMinute || endMinute > settings.closeMinute) {
      return {
        kind: 'rejected',
        error: toException(PricingErrors.outsideOpeningHours, {
          openingHours: `${formatMinute(settings.openMinute)}-${formatMinute(settings.closeMinute)}`,
        }),
      };
    }
    const duration = endMinute - startMinute;
    if (duration < settings.minDurationMinutes || duration > settings.maxDurationMinutes) {
      return {
        kind: 'rejected',
        error: toException(PricingErrors.durationOutOfRange, {
          minDurationMinutes: settings.minDurationMinutes,
          maxDurationMinutes: settings.maxDurationMinutes,
        }),
      };
    }

    const holiday = await tx.holiday.findUnique({
      where: { date: new Date(`${date}T00:00:00.000Z`) },
      select: { name: true },
    });
    const dayType = dayTypeOf(date, holiday !== null);
    const bands = await tx.priceRule.findMany({
      where: { dayType },
      select: { startMinute: true, endMinute: true, pricePerHour: true },
    });

    try {
      const quote = quotePrice({
        date,
        startMinute,
        endMinute,
        dayType,
        bands,
        depositPercent: settings.depositPercent,
      });
      return {
        kind: 'done',
        quote: { ...quote, holidayName: holiday?.name ?? null, quotedAt: now.toISOString() },
      };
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
  }
}
