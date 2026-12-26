/**
 * Calendar dates and times of day in the facility's time zone, Asia/Ho_Chi_Minh.
 *
 * Vietnam is UTC+7 all year (no daylight saving), so a fixed offset is exact. Everything here is
 * pure: no clock, no database. Instants are stored in UTC (timestamptz); business dates
 * ("YYYY-MM-DD") and minutes after local midnight (0–1440, 1440 = 24:00 = end of the day) are
 * always meant in Vietnam time.
 */

export const VIETNAM_UTC_OFFSET_MINUTES = 7 * 60;

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const OFFSET_MS = VIETNAM_UTC_OFFSET_MINUTES * MINUTE_MS;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Years a business date may have. Wide enough for history, narrow enough to catch typos. */
export const MIN_BUSINESS_YEAR = 2000;
export const MAX_BUSINESS_YEAR = 2099;

/**
 * True for a real calendar date written YYYY-MM-DD: 2028-02-29 is valid (leap year),
 * 2027-02-29 and 2027-04-31 are not.
 */
export function isCalendarDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (match === null) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < MIN_BUSINESS_YEAR || year > MAX_BUSINESS_YEAR || month < 1 || month > 12) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function utcMidnightOf(date: string): number {
  if (!isCalendarDate(date)) {
    throw new RangeError(`Not a calendar date: ${date}`);
  }
  return Date.parse(`${date}T00:00:00.000Z`);
}

/** The instant of `minute` (0–1440) on the Vietnam date `date`. 1440 is the next midnight. */
export function atVietnamMinute(date: string, minute: number): Date {
  if (!Number.isInteger(minute) || minute < 0 || minute > 1440) {
    throw new RangeError(`Not a minute of the day: ${minute}`);
  }
  return new Date(utcMidnightOf(date) - OFFSET_MS + minute * MINUTE_MS);
}

/** [start, end) of the Vietnam date `date` as instants. */
export function vietnamDayRange(date: string): { start: Date; end: Date } {
  return { start: atVietnamMinute(date, 0), end: atVietnamMinute(date, 1440) };
}

/** The Vietnam date of an instant, YYYY-MM-DD. */
export function vietnamDateOf(instant: Date): string {
  return new Date(instant.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** Minutes after Vietnam midnight of an instant (0–1439). */
export function vietnamMinuteOf(instant: Date): number {
  const local = instant.getTime() + OFFSET_MS;
  return Math.floor((((local % DAY_MS) + DAY_MS) % DAY_MS) / MINUTE_MS);
}

export function addDays(date: string, days: number): string {
  return new Date(utcMidnightOf(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday, for the calendar date itself (no time zone involved). */
export function dayOfWeek(date: string): number {
  return new Date(utcMidnightOf(date)).getUTCDay();
}

/** "HH:mm" of a minute of the day; 1440 is written 24:00. */
export function formatMinute(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

/** "HH:mm" (00:00–24:00) to minutes after midnight, or undefined. */
export function parseTimeOfDay(value: string): number | undefined {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (match === null) {
    return undefined;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (minutes > 59 || hours > 24 || (hours === 24 && minutes !== 0)) {
    return undefined;
  }
  return hours * 60 + minutes;
}

/** Bookings and maintenance windows start and end on the half hour (epoch seconds mod 1800). */
export const SLOT_MINUTES = 30;
const SLOT_MS = SLOT_MINUTES * MINUTE_MS;

export function isOnSlotGrid(instant: Date): boolean {
  return instant.getTime() % SLOT_MS === 0;
}

/** Start of the half-hour slot that contains `instant`. */
export function slotStartOf(instant: Date): Date {
  return new Date(Math.floor(instant.getTime() / SLOT_MS) * SLOT_MS);
}
