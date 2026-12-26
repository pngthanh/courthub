import { timestamp } from '@/features/courts/courts-api';
import { isRecord, ResponseFormatError } from '@/lib/api/response-format';
import { authorizedRequest } from '@/lib/auth/authorized-request';
import { isCalendarDate } from '@/lib/vietnam-time';
import { type DayType, isDayType } from './prices-api';

/** Calls of the price quote (M5): /pricing/hours and /pricing/quote, for every signed-in role. */

export interface BookingHours {
  timezone: string;
  openMinute: number;
  closeMinute: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  slotMinutes: number;
  /** Today in Vietnam (YYYY-MM-DD), by the server's clock. */
  today: string;
}

export interface QuoteRequest {
  date: string;
  /** `HH:mm`; the end may be `24:00`. */
  startTime: string;
  endTime: string;
}

export interface QuoteSegment {
  startAt: string;
  endAt: string;
  pricePerHour: number;
  amount: number;
}

export interface Quote {
  date: string;
  dayType: DayType;
  holidayName: string | null;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  segments: QuoteSegment[];
  totalAmount: number;
  depositPercent: number;
  depositAmount: number;
  remainingAmount: number;
  quotedAt: string;
}

function whole(value: Record<string, unknown>, key: string): number {
  const field = value[key];
  if (typeof field !== 'number' || !Number.isSafeInteger(field) || field < 0) {
    throw new ResponseFormatError(`${key} must be a whole number`);
  }
  return field;
}

export function parseBookingHours(value: unknown): BookingHours {
  if (!isRecord(value) || typeof value.timezone !== 'string') {
    throw new ResponseFormatError('hours must be an object with a time zone');
  }
  if (typeof value.today !== 'string' || !isCalendarDate(value.today)) {
    throw new ResponseFormatError('today must be a calendar date');
  }
  return {
    timezone: value.timezone,
    openMinute: whole(value, 'openMinute'),
    closeMinute: whole(value, 'closeMinute'),
    minDurationMinutes: whole(value, 'minDurationMinutes'),
    maxDurationMinutes: whole(value, 'maxDurationMinutes'),
    slotMinutes: whole(value, 'slotMinutes'),
    today: value.today,
  };
}

export function parseQuote(value: unknown): Quote {
  if (!isRecord(value) || !isDayType(value.dayType) || !Array.isArray(value.segments)) {
    throw new ResponseFormatError('quote must have a day type and segments');
  }
  if (typeof value.date !== 'string' || !isCalendarDate(value.date)) {
    throw new ResponseFormatError('date must be a calendar date');
  }
  const { holidayName } = value;
  if (holidayName !== null && typeof holidayName !== 'string') {
    throw new ResponseFormatError('holidayName must be a string or null');
  }
  return {
    date: value.date,
    dayType: value.dayType,
    holidayName,
    startAt: timestamp(value, 'startAt'),
    endAt: timestamp(value, 'endAt'),
    durationMinutes: whole(value, 'durationMinutes'),
    segments: value.segments.map((segment): QuoteSegment => {
      if (!isRecord(segment)) {
        throw new ResponseFormatError('segment must be an object');
      }
      return {
        startAt: timestamp(segment, 'startAt'),
        endAt: timestamp(segment, 'endAt'),
        pricePerHour: whole(segment, 'pricePerHour'),
        amount: whole(segment, 'amount'),
      };
    }),
    totalAmount: whole(value, 'totalAmount'),
    depositPercent: whole(value, 'depositPercent'),
    depositAmount: whole(value, 'depositAmount'),
    remainingAmount: whole(value, 'remainingAmount'),
    quotedAt: timestamp(value, 'quotedAt'),
  };
}

export function fetchBookingHours(signal?: AbortSignal): Promise<BookingHours> {
  return authorizedRequest('/pricing/hours', { parse: parseBookingHours, signal });
}

export function requestQuote(input: QuoteRequest, signal?: AbortSignal): Promise<Quote> {
  return authorizedRequest('/pricing/quote', {
    method: 'POST',
    body: input,
    parse: parseQuote,
    signal,
  });
}
