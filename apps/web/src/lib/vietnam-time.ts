import { formatDateTime, formatTimeRange } from './format';

/**
 * Vietnam wall-clock time for forms (UTC+7 all year: Vietnam has no daylight saving time).
 * Dates are `YYYY-MM-DD` strings, times are minutes after midnight (1440 = 24:00).
 */

export const SLOT_MINUTES = 30;
/** Years of the business dates the API accepts. */
export const MIN_YEAR = 2000;
export const MAX_YEAR = 2099;
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A real calendar date in the form YYYY-MM-DD (2027-02-29 is not) in the years the API accepts.
 * A date field reports 0002, 0020 and 0202 while the year 2027 is typed: those are not dates yet.
 */
export function isCalendarDate(value: string): boolean {
  const year = Number(DATE_PATTERN.exec(value)?.[1]);
  if (!(year >= MIN_YEAR && year <= MAX_YEAR)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** The date `days` after `date` (both YYYY-MM-DD). */
export function addDays(date: string, days: number): string {
  const next = new Date(`${date}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

/** The Vietnam date of an instant. */
export function vietnamDateOf(instant: Date | string | number): string {
  return new Date(new Date(instant).getTime() + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);
}

/** Minutes → `HH:mm` (1440 → `24:00`). */
export function minuteLabel(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

/** "05:30" → 330; the inverse of minuteLabel. */
export function minuteOfLabel(label: string): number {
  const [hours = '', minutes = ''] = label.split(':');
  return Number(hours) * 60 + Number(minutes);
}

/**
 * The instant at `minute` of the Vietnam day `date`, with an explicit +07:00 offset as the API
 * requires; 24:00 is written as 00:00 of the next day.
 */
export function vietnamInstant(date: string, minute: number): string {
  const day = minute >= 1440 ? addDays(date, Math.floor(minute / 1440)) : date;
  return `${day}T${minuteLabel(minute % 1440)}:00+07:00`;
}

/** Minutes from the start of the Vietnam day `date` to `instant` (its end is 1440). */
export function minuteOfVietnamDay(instant: string, date: string): number {
  return Math.round((Date.parse(instant) - Date.parse(vietnamInstant(date, 0))) / 60_000);
}

/** Times on the half-hour grid from `from` to `to`, both included. */
export function slotOptions(from: number, to: number): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = [];
  for (let minute = from; minute <= to; minute += SLOT_MINUTES) {
    options.push({ value: String(minute), label: minuteLabel(minute) });
  }
  return options;
}

/**
 * A window in Vietnam time: one day as `05/01/2027, 22:00–24:00`, across days as
 * `22:00 05/01/2027 – 06:00 06/01/2027`.
 */
export function formatWindow(startAt: string, endAt: string): string {
  const startDate = vietnamDateOf(startAt);
  const endsSameDay =
    vietnamDateOf(endAt) === startDate ||
    Date.parse(endAt) === Date.parse(vietnamInstant(startDate, 1440));
  return endsSameDay
    ? formatTimeRange(startAt, endAt)
    : `${formatDateTime(startAt)} – ${formatDateTime(endAt)}`;
}

/** `2027-01-06` → `06/01/2027`. */
export function formatCalendarDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day ?? ''}/${month ?? ''}/${year ?? ''}`;
}

const WEEKDAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];

/** `2027-01-06` → `Thứ tư`. */
export function weekdayLabel(date: string): string {
  return WEEKDAYS[new Date(`${date}T00:00:00.000Z`).getUTCDay()] ?? '';
}
