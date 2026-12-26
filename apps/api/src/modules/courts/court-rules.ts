import type { FieldError } from '../../common/validation/create-validation-pipe';
import { isOnSlotGrid } from '../../common/time/vietnam-time';

/**
 * Pure rules of courts and maintenance windows. The services read the inputs under row locks,
 * with the database clock, and apply these decisions; keeping them here lets every branch be
 * tested without a database.
 */

/** Upper-case letters, digits and "-", 1–10 characters (courts.code is varchar(10)). */
export const COURT_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{0,9}$/;
export const COURT_NAME_MAX_LENGTH = 50;
export const COURT_DESCRIPTION_MAX_LENGTH = 500;
/** courts.sort_order is a smallint with a CHECK (sort_order >= 0). */
export const SORT_ORDER_MAX = 32_767;

export const MAINTENANCE_REASON_MAX_LENGTH = 255;
/** A single window may close a court for at most this many days. */
export const MAINTENANCE_MAX_DAYS = 31;
/** A window must end within this many days from now. */
export const MAINTENANCE_MAX_AHEAD_DAYS = 366;

const DAY_MS = 24 * 60 * 60 * 1000;

/** " c-01 " → "C-01". Codes are compared in upper case, so "c01" and "C01" cannot coexist. */
export function normalizeCourtCode({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.normalize('NFC').trim().toUpperCase() : value;
}

/** Optional text: trimmed; blank means "no description" (null). */
export function normalizeOptionalText({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.normalize('NFC').trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Checks of a maintenance window that do not depend on the clock: the 30-minute grid of the
 * database CHECK, end after start, and the maximum length. Each problem names the field to fix.
 */
export function maintenanceWindowErrors(startAt: Date, endAt: Date): FieldError[] {
  const errors: FieldError[] = [];
  if (!isOnSlotGrid(startAt)) {
    errors.push({ field: 'startAt', messages: ['startAt must be on the half hour'] });
  }
  if (!isOnSlotGrid(endAt)) {
    errors.push({ field: 'endAt', messages: ['endAt must be on the half hour'] });
  }
  if (endAt.getTime() <= startAt.getTime()) {
    errors.push({ field: 'endAt', messages: ['endAt must be after startAt'] });
  } else if (endAt.getTime() - startAt.getTime() > MAINTENANCE_MAX_DAYS * DAY_MS) {
    errors.push({
      field: 'endAt',
      messages: [`a maintenance window lasts at most ${MAINTENANCE_MAX_DAYS} days`],
    });
  }
  return errors;
}

/** True when the window ends too far from `now` (it must end within a year). */
export function endsTooFarAhead(endAt: Date, now: Date): boolean {
  return endAt.getTime() - now.getTime() > MAINTENANCE_MAX_AHEAD_DAYS * DAY_MS;
}

export const MaintenanceState = {
  Scheduled: 'SCHEDULED',
  InProgress: 'IN_PROGRESS',
  Completed: 'COMPLETED',
  Cancelled: 'CANCELLED',
} as const;
export type MaintenanceState = (typeof MaintenanceState)[keyof typeof MaintenanceState];

/** State of a window at `now` (the database clock of the request). */
export function maintenanceStateAt(
  window: { startAt: Date; endAt: Date; cancelledAt: Date | null },
  now: Date,
): MaintenanceState {
  if (window.cancelledAt !== null) {
    return MaintenanceState.Cancelled;
  }
  if (window.endAt.getTime() <= now.getTime()) {
    return MaintenanceState.Completed;
  }
  return window.startAt.getTime() <= now.getTime()
    ? MaintenanceState.InProgress
    : MaintenanceState.Scheduled;
}

/** [aStart, aEnd) and [bStart, bEnd) share at least one moment. Touching ends do not. */
export function rangesOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}
