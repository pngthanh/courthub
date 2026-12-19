import type { FieldError } from '../../common/validation/create-validation-pipe';
import { DayType } from '../../generated/prisma/enums';

/**
 * Limits of the facility settings (BR-33, the settings table of the design). The database has
 * the same rules as CHECK constraints (migration 20261213061428); the API checks them first so
 * the answer names the field instead of a constraint.
 */
export const SETTINGS_LIMITS = {
  openMinute: { min: 0, max: 1410, step: 30 },
  closeMinute: { min: 30, max: 1440, step: 30 },
  minDurationMinutes: { min: 30, max: 360, step: 30 },
  maxDurationMinutes: { min: 30, max: 360, step: 30 },
  minLeadMinutes: { min: 0, max: 1440, step: 1 },
  maxAdvanceDays: { min: 1, max: 60, step: 1 },
  maxPendingPerCustomer: { min: 1, max: 5, step: 1 },
  depositPercent: { min: 10, max: 100, step: 1 },
  holdMinutes: { min: 5, max: 30, step: 1 },
  cancelCutoffHours: { min: 0, max: 168, step: 1 },
  earlyCheckInMinutes: { min: 0, max: 60, step: 1 },
  noShowGraceMinutes: { min: 0, max: 60, step: 1 },
} as const;

export type NumericSetting = keyof typeof SETTINGS_LIMITS;

export const NUMERIC_SETTINGS = Object.keys(SETTINGS_LIMITS) as NumericSetting[];

export const FACILITY_NAME_MAX_LENGTH = 100;
export const FACILITY_ADDRESS_MAX_LENGTH = 255;
export const FACILITY_PHONE_MAX_LENGTH = 20;
/** Digits, spaces and + . ( ) -, with at least six digits: "0292 3 888 999", "1900 1234". */
export const FACILITY_PHONE_PATTERN = /^(?=(?:\D*\d){6})[0-9+().\s-]{6,20}$/;

export type SettingsValues = Record<NumericSetting, number> & {
  name: string;
  address: string;
  phone: string;
};

/** "HH:mm" of a minute of the day; 1440 is written 24:00 (end of the day). */
export function formatMinute(minute: number): string {
  const hours = Math.floor(minute / 60);
  return `${String(hours).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

/**
 * Rules between fields, checked on the settings as they will be after the change (a PATCH may
 * send only one of two related fields). Each message names the field a person should fix.
 */
export function relationErrors(next: SettingsValues): FieldError[] {
  const errors: FieldError[] = [];
  if (next.openMinute >= next.closeMinute) {
    errors.push({ field: 'closeMinute', messages: ['closeMinute must be after openMinute'] });
  } else if (next.closeMinute - next.openMinute < next.minDurationMinutes) {
    errors.push({
      field: 'closeMinute',
      messages: ['opening hours must be at least as long as minDurationMinutes'],
    });
  }
  if (next.minDurationMinutes > next.maxDurationMinutes) {
    errors.push({
      field: 'maxDurationMinutes',
      messages: ['maxDurationMinutes must not be less than minDurationMinutes'],
    });
  }
  return errors;
}

export interface PriceBandRange {
  dayType: DayType;
  startMinute: number;
  endMinute: number;
}

/**
 * Day types whose price bands leave part of [openMinute, closeMinute) without a price (BR-34).
 * Bands of one day type never overlap (database exclusion constraint), so walking them in order
 * from the opening minute finds any gap.
 */
export function uncoveredDayTypes(
  bands: readonly PriceBandRange[],
  openMinute: number,
  closeMinute: number,
): DayType[] {
  return Object.values(DayType).filter((dayType) => {
    const ordered = bands
      .filter((band) => band.dayType === dayType)
      .sort((left, right) => left.startMinute - right.startMinute);
    let coveredUntil = openMinute;
    for (const band of ordered) {
      if (band.startMinute > coveredUntil) {
        break;
      }
      coveredUntil = Math.max(coveredUntil, band.endMinute);
      if (coveredUntil >= closeMinute) {
        return false;
      }
    }
    return coveredUntil < closeMinute;
  });
}
