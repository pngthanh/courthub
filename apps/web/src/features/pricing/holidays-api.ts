import { isRecord, parseNoContent, ResponseFormatError } from '@/lib/api/response-format';
import { authorizedRequest } from '@/lib/auth/authorized-request';
import { isCalendarDate, MAX_YEAR, MIN_YEAR } from '@/lib/vietnam-time';

/** Calls of the holiday list (M5): /admin/holidays. Dates are Vietnam calendar dates. */

export interface Holiday {
  date: string;
  name: string;
}

export interface HolidayYear {
  year: number;
  items: Holiday[];
}

export const HOLIDAY_NAME_MAX = 100;

export function parseHoliday(value: unknown): Holiday {
  if (!isRecord(value) || typeof value.date !== 'string' || !isCalendarDate(value.date)) {
    throw new ResponseFormatError('holiday must have a calendar date');
  }
  if (typeof value.name !== 'string' || value.name === '') {
    throw new ResponseFormatError('holiday must have a name');
  }
  return { date: value.date, name: value.name };
}

export function parseHolidayYear(value: unknown): HolidayYear {
  if (!isRecord(value) || typeof value.year !== 'number' || !Array.isArray(value.items)) {
    throw new ResponseFormatError('holiday list must have year and items');
  }
  return { year: value.year, items: value.items.map(parseHoliday) };
}

export function fetchHolidays(
  year: number | undefined,
  signal?: AbortSignal,
): Promise<HolidayYear> {
  const query = year === undefined ? '' : `?year=${year}`;
  return authorizedRequest(`/admin/holidays${query}`, { parse: parseHolidayYear, signal });
}

export function createHoliday(holiday: Holiday): Promise<Holiday> {
  return authorizedRequest('/admin/holidays', {
    method: 'POST',
    body: holiday,
    parse: parseHoliday,
  });
}

export function renameHoliday(date: string, name: string): Promise<Holiday> {
  return authorizedRequest(`/admin/holidays/${encodeURIComponent(date)}`, {
    method: 'PATCH',
    body: { name },
    parse: parseHoliday,
  });
}

export function deleteHoliday(date: string): Promise<undefined> {
  return authorizedRequest(`/admin/holidays/${encodeURIComponent(date)}`, {
    method: 'DELETE',
    parse: parseNoContent,
  });
}

/** `?year=` of the address: a year the API accepts, else undefined (the API's current year). */
export function readHolidayYear(search: URLSearchParams): number | undefined {
  const year = Number(search.get('year'));
  return Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR ? year : undefined;
}
