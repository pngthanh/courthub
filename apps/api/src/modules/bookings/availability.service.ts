import { Injectable } from '@nestjs/common';
import { readDecisionTime } from '../../common/database/decision-time';
import { containsPattern } from '../../common/database/like-pattern';
import { runInTransaction, type TransactionClient } from '../../common/database/run-in-transaction';
import { toException } from '../../common/errors/error-definition';
import { pageInfo } from '../../common/pagination/pagination';
import {
  SLOT_MINUTES,
  vietnamDateOf,
  vietnamDayRange,
  vietnamMinuteOf,
} from '../../common/time/vietnam-time';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PricingErrors } from '../pricing/pricing.errors';
import {
  earliestStartAt,
  freeRanges,
  lastBookableDate,
  type MinuteRange,
  minutesWithinDay,
} from './booking-rules';
import { BookingErrors } from './bookings.errors';
import type { AvailabilityDto, AvailabilityQueryDto } from './dto/availability.dto';

interface BusyRow {
  court_id: string;
  start_at: Date;
  end_at: Date;
}

/**
 * Free time of the active courts on one Vietnam date, for choosing a slot. Information at the
 * moment of reading only: POST /bookings checks everything again under its locks.
 *
 * One REPEATABLE READ snapshot and four set-based queries per page (courts, their count,
 * maintenance, bookings), whatever the number of courts. Nothing about other customers or the reason of a
 * maintenance leaves this method: only free minute ranges.
 */
@Injectable()
export class AvailabilityService {
  constructor(private readonly prisma: PrismaService) {}

  availability(query: AvailabilityQueryDto): Promise<AvailabilityDto> {
    return runInTransaction(this.prisma, (tx) => this.read(tx, query), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  }

  private async read(tx: TransactionClient, query: AvailabilityQueryDto): Promise<AvailabilityDto> {
    const now = await readDecisionTime(tx);
    const settings = await tx.facilitySettings.findUnique({
      where: { id: 1 },
      select: {
        openMinute: true,
        closeMinute: true,
        minDurationMinutes: true,
        maxDurationMinutes: true,
        minLeadMinutes: true,
        maxAdvanceDays: true,
      },
    });
    if (settings === null) {
      throw toException(PricingErrors.settingsMissing);
    }
    const today = vietnamDateOf(now);
    const latestDate = lastBookableDate(now, settings.maxAdvanceDays);
    if (query.date < today || query.date > latestDate) {
      throw toException(BookingErrors.dateOutOfRange, { earliestDate: today, latestDate });
    }

    const day = vietnamDayRange(query.date);
    const earliest = earliestStartAt(now, settings.minLeadMinutes);
    const window: MinuteRange = {
      startMinute: Math.max(settings.openMinute, earliestMinuteOn(query.date, day, earliest)),
      endMinute: settings.closeMinute,
    };

    // Ordered like the schedule grid (sort order, code, id), so pages never skip or repeat.
    const filter = courtFilter(query.q);
    const [courts, counted] = await Promise.all([
      tx.$queryRaw<{ id: string; code: string; name: string }[]>`
        SELECT id, code, name FROM courts
        WHERE status = 'ACTIVE' ${filter}
        ORDER BY sort_order, code, id
        LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
      tx.$queryRaw<{ total: number }[]>`
        SELECT count(*)::int AS total FROM courts WHERE status = 'ACTIVE' ${filter}`,
    ]);
    const total = counted[0]?.total ?? 0;

    const busy = new Map<string, MinuteRange[]>(courts.map((court) => [court.id, []]));
    if (courts.length > 0) {
      const ids = Prisma.join(courts.map((court) => Prisma.sql`${court.id}::uuid`));
      const [maintenance, bookings] = await Promise.all([
        tx.$queryRaw<BusyRow[]>`
          SELECT court_id, start_at, end_at FROM court_maintenances
          WHERE court_id IN (${ids}) AND cancelled_at IS NULL
            AND start_at < ${day.end} AND end_at > ${day.start}`,
        // The bookings that hold a court: a hold that ran out does not, even before the job
        // marks it EXPIRED.
        tx.$queryRaw<BusyRow[]>`
          SELECT court_id, start_at, end_at FROM bookings
          WHERE court_id IN (${ids})
            AND start_at < ${day.end} AND end_at > ${day.start}
            AND (
              status IN ('CONFIRMED', 'CHECKED_IN')
              OR (status = 'PENDING_DEPOSIT' AND hold_expires_at > ${now})
            )`,
      ]);
      for (const row of [...maintenance, ...bookings]) {
        busy.get(row.court_id)?.push(minutesWithinDay(day.start, row.start_at, row.end_at));
      }
    }

    return {
      date: query.date,
      openMinute: settings.openMinute,
      closeMinute: settings.closeMinute,
      slotMinutes: SLOT_MINUTES,
      minDurationMinutes: settings.minDurationMinutes,
      maxDurationMinutes: settings.maxDurationMinutes,
      earliestStartAt: earliest.toISOString(),
      earliestDate: today,
      latestDate,
      courts: courts.map((court) => ({
        ...court,
        freeRanges: freeRanges(window, busy.get(court.id) ?? []),
      })),
      pagination: pageInfo(query.page, query.pageSize, total),
      serverTime: now.toISOString(),
    };
  }
}

/**
 * The search of M7: code or name contains `q`, any letter case. The pattern escapes LIKE
 * wildcards ("C_1" finds the literal "C_1") and is always a query parameter.
 */
function courtFilter(q: string | undefined): Prisma.Sql {
  if (q === undefined) {
    return Prisma.empty;
  }
  const pattern = containsPattern(q);
  return Prisma.sql`AND (code ILIKE ${pattern} OR name ILIKE ${pattern})`;
}

/** First bookable minute of `date` given the earliest allowed start (1440 = none that day). */
function earliestMinuteOn(date: string, day: { start: Date; end: Date }, earliest: Date): number {
  if (earliest.getTime() <= day.start.getTime()) {
    return 0;
  }
  if (earliest.getTime() >= day.end.getTime() || vietnamDateOf(earliest) !== date) {
    return 1440;
  }
  return vietnamMinuteOf(earliest);
}
