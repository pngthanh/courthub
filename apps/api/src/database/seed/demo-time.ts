/**
 * Calendar helpers for the demo data, in the facility's time zone.
 *
 * Asia/Ho_Chi_Minh has been UTC+7 all year since 1975, with no daylight saving time, so a fixed
 * offset gives the same result as a time zone database and keeps these functions pure. A local
 * date is written as `YYYY-MM-DD`, a time of day as minutes after local midnight (0–1439).
 */

export const FACILITY_UTC_OFFSET_MINUTES = 7 * 60;

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The instant shifted so that its UTC fields read as facility-local date and time. */
function toLocalFields(instant: Date): Date {
  return new Date(instant.getTime() + FACILITY_UTC_OFFSET_MINUTES * MINUTE_MS);
}

/** Midnight UTC of a local date, used for calendar arithmetic only. */
function parseLocalDate(date: string): number {
  const match = LOCAL_DATE_PATTERN.exec(date);
  if (match === null) {
    throw new Error(`"${date}" is not a date in the form YYYY-MM-DD`);
  }
  const [, year, month, day] = match.map(Number) as [number, number, number, number];
  const value = Date.UTC(year, month - 1, day);
  if (new Date(value).toISOString().slice(0, 10) !== date) {
    throw new Error(`"${date}" is not a calendar date`);
  }
  return value;
}

/** The facility-local calendar date of an instant, e.g. `2026-12-13`. */
export function localDateOf(instant: Date): string {
  return toLocalFields(instant).toISOString().slice(0, 10);
}

/** Minutes since facility-local midnight, rounded down to the whole minute. */
export function localMinuteOf(instant: Date): number {
  const local = toLocalFields(instant);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}

/** The local date `days` days after `date` (negative values go back). */
export function addDays(date: string, days: number): string {
  return new Date(parseLocalDate(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Day of the week of a local date: 0 = Sunday, 6 = Saturday. */
export function dayOfWeek(date: string): number {
  return new Date(parseLocalDate(date)).getUTCDay();
}

/** The instant at `minute` minutes after midnight of the local date `date`. */
export function atLocal(date: string, minute: number): Date {
  return new Date(parseLocalDate(date) + (minute - FACILITY_UTC_OFFSET_MINUTES) * MINUTE_MS);
}

/** `instant` moved by a number of minutes. */
export function addMinutes(instant: Date, minutes: number): Date {
  return new Date(instant.getTime() + minutes * MINUTE_MS);
}
