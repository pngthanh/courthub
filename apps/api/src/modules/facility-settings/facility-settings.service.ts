import { Injectable, Logger } from '@nestjs/common';
import { readDecisionTime } from '../../common/database/decision-time';
import { runInTransaction, type TransactionClient } from '../../common/database/run-in-transaction';
import type { AppException } from '../../common/errors/app.exception';
import { CommonErrors } from '../../common/errors/common-errors';
import { toException } from '../../common/errors/error-definition';
import type { BookingStatus, DayType } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import type { FacilitySettingsDto } from './dto/facility-settings.dto';
import type { UpdateSettingsDto } from './dto/update-settings.dto';
import { SettingsErrors } from './facility-settings.errors';
import {
  formatMinute,
  NUMERIC_SETTINGS,
  relationErrors,
  type SettingsValues,
  uncoveredDayTypes,
} from './settings-rules';

/** The time zone the opening hours are read in. Fixed by a CHECK on facility_settings. */
export const FACILITY_TIME_ZONE = 'Asia/Ho_Chi_Minh';

/** At most this many conflicting bookings are listed; `total` gives the full count. */
export const MAX_LISTED_CONFLICTS = 50;

const SETTINGS_ID = 1;

interface SettingsRecord extends SettingsValues {
  timezone: string;
  updatedAt: Date;
  updatedBy: { id: string; fullName: string } | null;
}

/** A future booking that would end up outside the new opening hours (BR-34). */
export interface ConflictingBooking {
  id: string;
  code: string;
  courtName: string;
  startAt: string;
  endAt: string;
  status: BookingStatus;
}

type UpdateOutcome =
  { kind: 'saved'; settings: SettingsRecord } | { kind: 'rejected'; error: AppException };

/**
 * Facility settings (FR-25, UC-23, BR-33, BR-34): one row, id 1.
 *
 * A change locks the settings row FOR UPDATE, the first lock of the global order (settings →
 * user → court → booking). The booking module (M6) reads the settings FOR SHARE while it creates
 * a booking, so a change of the opening hours waits for bookings being created and they wait for
 * it: no booking can slip in outside hours that were just narrowed. Price table saves (M5) take
 * the same FOR UPDATE lock, so "the price table covers the opening hours" stays true.
 */
@Injectable()
export class FacilitySettingsService {
  private readonly logger = new Logger(FacilitySettingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
  ) {}

  async get(): Promise<FacilitySettingsDto> {
    const settings = await this.read(this.prisma);
    if (settings === null) {
      throw toException(SettingsErrors.notInitialised);
    }
    return toDto(settings);
  }

  async update(actorId: string, input: UpdateSettingsDto): Promise<FacilitySettingsDto> {
    const outcome = await runInTransaction(this.prisma, async (tx): Promise<UpdateOutcome> => {
      // 1. Settings row, 2. the acting Admin (still an active Admin?), then the decision time.
      await tx.$queryRaw`SELECT 1 FROM facility_settings WHERE id = ${SETTINGS_ID} FOR UPDATE`;
      const current = await this.read(tx);
      if (current === null) {
        return { kind: 'rejected', error: toException(SettingsErrors.notInitialised) };
      }
      if (!(await this.users.lockActiveAdmin(tx, actorId))) {
        return { kind: 'rejected', error: toException(SettingsErrors.notAdmin) };
      }
      if (
        input.expectedUpdatedAt !== undefined &&
        new Date(input.expectedUpdatedAt).getTime() !== current.updatedAt.getTime()
      ) {
        return {
          kind: 'rejected',
          error: toException(SettingsErrors.changedMeanwhile, {
            updatedAt: current.updatedAt.toISOString(),
          }),
        };
      }

      const next = merge(current, input);
      const invalid = relationErrors(next);
      if (invalid.length > 0) {
        return { kind: 'rejected', error: toException(CommonErrors.validationFailed, invalid) };
      }
      if (!changed(current, next)) {
        return { kind: 'saved', settings: current };
      }

      const now = await readDecisionTime(tx);
      if (next.openMinute !== current.openMinute || next.closeMinute !== current.closeMinute) {
        const rejection = await this.checkOpeningHours(tx, next, now);
        if (rejection !== undefined) {
          return { kind: 'rejected', error: rejection };
        }
      }

      await tx.facilitySettings.update({
        where: { id: SETTINGS_ID },
        data: {
          name: next.name,
          address: next.address,
          phone: next.phone,
          ...Object.fromEntries(NUMERIC_SETTINGS.map((field) => [field, next[field]])),
          updatedAt: now,
          updatedById: actorId,
        },
      });
      const saved = await this.read(tx);
      if (saved === null) {
        throw new Error('facility_settings row disappeared inside its own transaction');
      }
      return { kind: 'saved', settings: saved };
    });

    if (outcome.kind === 'rejected') {
      throw outcome.error;
    }
    this.logger.log({ actorId }, 'Facility settings saved');
    return toDto(outcome.settings);
  }

  /**
   * BR-34. The price table must cover the new hours for every day type (otherwise some bookable
   * time has no price), and no future booking that still occupies a court may fall outside them.
   * Bookings are never changed here: the Admin moves or cancels them first.
   */
  private async checkOpeningHours(
    tx: TransactionClient,
    next: SettingsValues,
    now: Date,
  ): Promise<AppException | undefined> {
    const bands = await tx.priceRule.findMany({
      select: { dayType: true, startMinute: true, endMinute: true },
    });
    const uncovered: DayType[] = uncoveredDayTypes(bands, next.openMinute, next.closeMinute);
    if (uncovered.length > 0) {
      return toException(SettingsErrors.priceTableIncomplete, {
        dayTypes: uncovered,
        openingHours: `${formatMinute(next.openMinute)}-${formatMinute(next.closeMinute)}`,
      });
    }

    const conflicts = await this.bookingsOutside(tx, next.openMinute, next.closeMinute, now);
    if (conflicts.total > 0) {
      return toException(SettingsErrors.openingHoursConflict, conflicts);
    }
    return undefined;
  }

  /**
   * Bookings that occupy a court now or later (CONFIRMED, CHECKED_IN, and PENDING_DEPOSIT whose
   * hold has not expired: an expired hold no longer occupies the court) and start before the new
   * opening time or end after the new closing time.
   *
   * Times are compared in the facility's time zone, against the local date the booking starts
   * on: a booking ending at local midnight ends at minute 1440, which fits closing time 24:00
   * but not 23:30.
   */
  private async bookingsOutside(
    tx: TransactionClient,
    openMinute: number,
    closeMinute: number,
    now: Date,
  ): Promise<{ total: number; bookings: ConflictingBooking[] }> {
    const rows = await tx.$queryRaw<
      {
        id: string;
        code: string;
        court_name: string;
        start_at: Date;
        end_at: Date;
        status: BookingStatus;
        total: number;
      }[]
    >`
      WITH local AS (
        SELECT b.id, b.code, c.name AS court_name, b.start_at, b.end_at, b.status,
          date_trunc('day', b.start_at AT TIME ZONE ${FACILITY_TIME_ZONE}) AS local_day,
          b.start_at AT TIME ZONE ${FACILITY_TIME_ZONE} AS local_start,
          b.end_at AT TIME ZONE ${FACILITY_TIME_ZONE} AS local_end
        FROM bookings b
        JOIN courts c ON c.id = b.court_id
        WHERE b.end_at > ${now}
          AND (
            b.status IN ('CONFIRMED', 'CHECKED_IN')
            OR (b.status = 'PENDING_DEPOSIT' AND b.hold_expires_at > ${now})
          )
      )
      SELECT id, code, court_name, start_at, end_at, status, count(*) OVER ()::int AS total
      FROM local
      WHERE extract(epoch FROM local_start - local_day) / 60 < ${openMinute}
         OR extract(epoch FROM local_end - local_day) / 60 > ${closeMinute}
      ORDER BY start_at, code
      LIMIT ${MAX_LISTED_CONFLICTS}`;
    return {
      total: rows[0]?.total ?? 0,
      bookings: rows.map((row) => ({
        id: row.id,
        code: row.code,
        courtName: row.court_name,
        startAt: row.start_at.toISOString(),
        endAt: row.end_at.toISOString(),
        status: row.status,
      })),
    };
  }

  private async read(db: TransactionClient): Promise<SettingsRecord | null> {
    return db.facilitySettings.findUnique({
      where: { id: SETTINGS_ID },
      select: {
        name: true,
        address: true,
        phone: true,
        timezone: true,
        openMinute: true,
        closeMinute: true,
        minDurationMinutes: true,
        maxDurationMinutes: true,
        minLeadMinutes: true,
        maxAdvanceDays: true,
        maxPendingPerCustomer: true,
        depositPercent: true,
        holdMinutes: true,
        cancelCutoffHours: true,
        earlyCheckInMinutes: true,
        noShowGraceMinutes: true,
        updatedAt: true,
        updatedBy: { select: { id: true, fullName: true } },
      },
    });
  }
}

function merge(current: SettingsRecord, input: UpdateSettingsDto): SettingsValues {
  const next: SettingsValues = {
    name: input.name ?? current.name,
    address: input.address ?? current.address,
    phone: input.phone ?? current.phone,
    ...Object.fromEntries(NUMERIC_SETTINGS.map((field) => [field, input[field] ?? current[field]])),
  } as SettingsValues;
  return next;
}

function changed(current: SettingsValues, next: SettingsValues): boolean {
  return (
    current.name !== next.name ||
    current.address !== next.address ||
    current.phone !== next.phone ||
    NUMERIC_SETTINGS.some((field) => current[field] !== next[field])
  );
}

function toDto(settings: SettingsRecord): FacilitySettingsDto {
  return {
    name: settings.name,
    address: settings.address,
    phone: settings.phone,
    timezone: settings.timezone,
    ...Object.fromEntries(NUMERIC_SETTINGS.map((field) => [field, settings[field]])),
    updatedAt: settings.updatedAt.toISOString(),
    updatedBy: settings.updatedBy,
  } as FacilitySettingsDto;
}
