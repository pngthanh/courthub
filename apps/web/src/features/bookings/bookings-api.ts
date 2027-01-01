import {
  type Pagination,
  parsePagination,
  text,
  timestamp,
  wholeNumber,
} from '@/features/courts/courts-api';
import { isDayType, type DayType } from '@/features/pricing/prices-api';
import {
  parseQuote,
  type Quote,
  type QuoteRequest,
  type QuoteSegment,
} from '@/features/pricing/quote-api';
import { isRecord, ResponseFormatError } from '@/lib/api/response-format';
import { authorizedRequest } from '@/lib/auth/authorized-request';
import { isCalendarDate, SLOT_MINUTES } from '@/lib/vietnam-time';

/**
 * Calls of online booking (M6): free courts, the quote with its terms, creating a booking with an
 * Idempotency-Key, and the customer's own bookings. Every response is checked before use.
 */

export const BookingStatus = {
  PendingDeposit: 'PENDING_DEPOSIT',
  Confirmed: 'CONFIRMED',
  CheckedIn: 'CHECKED_IN',
  Completed: 'COMPLETED',
  Cancelled: 'CANCELLED',
  Expired: 'EXPIRED',
  NoShow: 'NO_SHOW',
} as const;

export type BookingStatus = (typeof BookingStatus)[keyof typeof BookingStatus];

const BOOKING_STATUSES: readonly string[] = Object.values(BookingStatus);

export function isBookingStatus(value: unknown): value is BookingStatus {
  return typeof value === 'string' && BOOKING_STATUSES.includes(value);
}

export const BOOKING_STATUS_LABEL: Readonly<Record<BookingStatus, string>> = {
  PENDING_DEPOSIT: 'Chờ đặt cọc',
  CONFIRMED: 'Đã xác nhận',
  CHECKED_IN: 'Đang chơi',
  COMPLETED: 'Đã hoàn thành',
  CANCELLED: 'Đã hủy',
  EXPIRED: 'Hết hạn giữ chỗ',
  NO_SHOW: 'Vắng mặt',
};

/** Free time of one court on the chosen date, in minutes of the Vietnam day, [start, end). */
export interface FreeRange {
  startMinute: number;
  endMinute: number;
}

export interface CourtAvailability {
  id: string;
  code: string;
  name: string;
  freeRanges: FreeRange[];
}

export interface Availability {
  date: string;
  openMinute: number;
  closeMinute: number;
  slotMinutes: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  /** First start a booking may have now (lead time), as an instant. */
  earliestStartAt: string;
  earliestDate: string;
  latestDate: string;
  courts: CourtAvailability[];
  pagination: Pagination;
  serverTime: string;
}

export interface BookingTerms {
  holdMinutes: number;
  cancelDeadlineAt: string;
  refundPercent: number;
}

/** The M5 quote plus what a booking of the slot gets, and the value to confirm it with. */
export interface BookingQuote extends Quote {
  terms: BookingTerms;
  fingerprint: string;
}

export interface BookingPricing {
  dayType: DayType | null;
  holidayName: string | null;
  depositPercent: number | null;
  segments: QuoteSegment[];
}

export interface Booking {
  id: string;
  code: string;
  status: BookingStatus;
  court: { id: string; code: string; name: string };
  date: string;
  startTime: string;
  endTime: string;
  startAt: string;
  endAt: string;
  totalAmount: number;
  depositAmount: number;
  paidAmount: number;
  amountDue: number;
  depositDue: number;
  pricing: BookingPricing;
  cancelDeadlineAt: string;
  refundPercent: number;
  holdExpiresAt: string | null;
  /** PENDING_DEPOSIT and the hold has not ended at serverTime. */
  holdActive: boolean;
  createdAt: string;
  /** The server's clock when it answered: the countdown runs on it, not on the device clock. */
  serverTime: string;
}

export interface BookingHistoryEntry {
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus;
  actorType: string;
  reasonCode: string;
  at: string;
}

export interface BookingDetail extends Booking {
  history: BookingHistoryEntry[];
}

export interface BookingPage {
  items: Booking[];
  pagination: Pagination;
  serverTime: string;
}

export interface NewBooking extends QuoteRequest {
  courtId: string;
  /** The fingerprint of the quote the customer confirmed. */
  expectedFingerprint: string;
}

/**
 * Courts per page of the schedule (M7). Small enough for a readable grid on one screen; the
 * customer pages or searches for the others (the API allows up to 50).
 */
export const AVAILABILITY_PAGE_SIZE = 10;
export const MY_BOOKINGS_PAGE_SIZE = 10;

function minute(value: Record<string, unknown>, key: string): number {
  const field = wholeNumber(value, key);
  if (field > 1440) {
    throw new ResponseFormatError(`${key} must be a minute of the day`);
  }
  return field;
}

function calendarDate(value: Record<string, unknown>, key: string): string {
  const field = value[key];
  if (typeof field !== 'string' || !isCalendarDate(field)) {
    throw new ResponseFormatError(`${key} must be a calendar date`);
  }
  return field;
}

function nullableText(value: Record<string, unknown>, key: string): string | null {
  const field = value[key];
  if (field !== null && typeof field !== 'string') {
    throw new ResponseFormatError(`${key} must be a string or null`);
  }
  return field;
}

function list(value: Record<string, unknown>, key: string): unknown[] {
  const field = value[key];
  if (!Array.isArray(field)) {
    throw new ResponseFormatError(`${key} must be a list`);
  }
  return field;
}

function parseCourtAvailability(value: unknown): CourtAvailability {
  if (!isRecord(value)) {
    throw new ResponseFormatError('court must be an object');
  }
  return {
    id: text(value, 'id'),
    code: text(value, 'code'),
    name: text(value, 'name'),
    freeRanges: list(value, 'freeRanges').map((range): FreeRange => {
      if (!isRecord(range)) {
        throw new ResponseFormatError('free range must be an object');
      }
      return { startMinute: minute(range, 'startMinute'), endMinute: minute(range, 'endMinute') };
    }),
  };
}

export function parseAvailability(value: unknown): Availability {
  if (!isRecord(value)) {
    throw new ResponseFormatError('availability must be an object');
  }
  // The grid advances by this step and the booking URL accepts only half-hour boundaries.
  if (value.slotMinutes !== SLOT_MINUTES) {
    throw new ResponseFormatError('Unsupported booking slot duration');
  }
  return {
    date: calendarDate(value, 'date'),
    openMinute: minute(value, 'openMinute'),
    closeMinute: minute(value, 'closeMinute'),
    slotMinutes: SLOT_MINUTES,
    minDurationMinutes: wholeNumber(value, 'minDurationMinutes'),
    maxDurationMinutes: wholeNumber(value, 'maxDurationMinutes'),
    earliestStartAt: timestamp(value, 'earliestStartAt'),
    earliestDate: calendarDate(value, 'earliestDate'),
    latestDate: calendarDate(value, 'latestDate'),
    courts: list(value, 'courts').map(parseCourtAvailability),
    pagination: parsePagination(value.pagination),
    serverTime: timestamp(value, 'serverTime'),
  };
}

function parseTerms(value: unknown): BookingTerms {
  if (!isRecord(value)) {
    throw new ResponseFormatError('terms must be an object');
  }
  return {
    holdMinutes: wholeNumber(value, 'holdMinutes'),
    cancelDeadlineAt: timestamp(value, 'cancelDeadlineAt'),
    refundPercent: wholeNumber(value, 'refundPercent'),
  };
}

const FINGERPRINT = /^[0-9a-f]{64}$/;

export function parseBookingQuote(value: unknown): BookingQuote {
  const quote = parseQuote(value);
  if (
    !isRecord(value) ||
    typeof value.fingerprint !== 'string' ||
    !FINGERPRINT.test(value.fingerprint)
  ) {
    throw new ResponseFormatError('fingerprint must be a SHA-256 hex string');
  }
  return { ...quote, terms: parseTerms(value.terms), fingerprint: value.fingerprint };
}

function parseSegment(value: unknown): QuoteSegment {
  if (!isRecord(value)) {
    throw new ResponseFormatError('segment must be an object');
  }
  return {
    startAt: timestamp(value, 'startAt'),
    endAt: timestamp(value, 'endAt'),
    pricePerHour: wholeNumber(value, 'pricePerHour'),
    amount: wholeNumber(value, 'amount'),
  };
}

function parsePricing(value: unknown): BookingPricing {
  if (!isRecord(value)) {
    throw new ResponseFormatError('pricing must be an object');
  }
  const { dayType, depositPercent } = value;
  if (dayType !== null && !isDayType(dayType)) {
    throw new ResponseFormatError('dayType must be a day type or null');
  }
  if (
    depositPercent !== null &&
    (typeof depositPercent !== 'number' || !Number.isSafeInteger(depositPercent))
  ) {
    throw new ResponseFormatError('depositPercent must be a whole number or null');
  }
  return {
    dayType,
    holidayName: nullableText(value, 'holidayName'),
    depositPercent,
    segments: list(value, 'segments').map(parseSegment),
  };
}

function status(value: Record<string, unknown>, key: string): BookingStatus {
  const field = value[key];
  if (!isBookingStatus(field)) {
    throw new ResponseFormatError(`${key} must be a booking status`);
  }
  return field;
}

const TIME_OF_DAY = /^([01]\d|2[0-4]):[0-5]\d$/;

function timeOfDay(value: Record<string, unknown>, key: string): string {
  const field = value[key];
  if (typeof field !== 'string' || !TIME_OF_DAY.test(field)) {
    throw new ResponseFormatError(`${key} must be HH:mm`);
  }
  return field;
}

export function parseBooking(value: unknown): Booking {
  if (!isRecord(value) || !isRecord(value.court)) {
    throw new ResponseFormatError('booking must be an object with a court');
  }
  if (typeof value.holdActive !== 'boolean') {
    throw new ResponseFormatError('holdActive must be a boolean');
  }
  const holdExpiresAt = value.holdExpiresAt === null ? null : timestamp(value, 'holdExpiresAt');
  return {
    id: text(value, 'id'),
    code: text(value, 'code'),
    status: status(value, 'status'),
    court: {
      id: text(value.court, 'id'),
      code: text(value.court, 'code'),
      name: text(value.court, 'name'),
    },
    date: calendarDate(value, 'date'),
    startTime: timeOfDay(value, 'startTime'),
    endTime: timeOfDay(value, 'endTime'),
    startAt: timestamp(value, 'startAt'),
    endAt: timestamp(value, 'endAt'),
    totalAmount: wholeNumber(value, 'totalAmount'),
    depositAmount: wholeNumber(value, 'depositAmount'),
    paidAmount: wholeNumber(value, 'paidAmount'),
    amountDue: wholeNumber(value, 'amountDue'),
    depositDue: wholeNumber(value, 'depositDue'),
    pricing: parsePricing(value.pricing),
    cancelDeadlineAt: timestamp(value, 'cancelDeadlineAt'),
    refundPercent: wholeNumber(value, 'refundPercent'),
    holdExpiresAt,
    holdActive: value.holdActive,
    createdAt: timestamp(value, 'createdAt'),
    serverTime: timestamp(value, 'serverTime'),
  };
}

export function parseBookingDetail(value: unknown): BookingDetail {
  const booking = parseBooking(value);
  const history = isRecord(value) ? value.history : undefined;
  if (!Array.isArray(history)) {
    throw new ResponseFormatError('history must be a list');
  }
  return {
    ...booking,
    history: history.map((entry): BookingHistoryEntry => {
      if (!isRecord(entry)) {
        throw new ResponseFormatError('history entry must be an object');
      }
      return {
        fromStatus: entry.fromStatus === null ? null : status(entry, 'fromStatus'),
        toStatus: status(entry, 'toStatus'),
        actorType: text(entry, 'actorType'),
        reasonCode: text(entry, 'reasonCode'),
        at: timestamp(entry, 'at'),
      };
    }),
  };
}

export function parseBookingPage(value: unknown): BookingPage {
  if (!isRecord(value)) {
    throw new ResponseFormatError('page must be an object');
  }
  return {
    items: list(value, 'items').map(parseBooking),
    pagination: parsePagination(value.pagination),
    serverTime: timestamp(value, 'serverTime'),
  };
}

export interface AvailabilityParams {
  date: string;
  page: number;
  /** Part of a court code or name (M7); empty: every active court. */
  q?: string;
}

export function fetchAvailability(
  params: AvailabilityParams,
  signal?: AbortSignal,
): Promise<Availability> {
  const query = new URLSearchParams({
    date: params.date,
    page: String(params.page),
    pageSize: String(AVAILABILITY_PAGE_SIZE),
  });
  if (params.q !== undefined && params.q !== '') {
    query.set('q', params.q);
  }
  return authorizedRequest(`/availability?${query.toString()}`, {
    parse: parseAvailability,
    signal,
  });
}

export function requestBookingQuote(
  input: QuoteRequest,
  signal?: AbortSignal,
): Promise<BookingQuote> {
  return authorizedRequest('/pricing/quote', {
    method: 'POST',
    body: input,
    parse: parseBookingQuote,
    signal,
  });
}

/**
 * POST /bookings. The same `idempotencyKey` must be sent again when the outcome is unknown
 * (timeout, network error): the server then answers with the booking it already made.
 */
export function createBooking(
  input: NewBooking,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<Booking> {
  return authorizedRequest('/bookings', {
    method: 'POST',
    body: input,
    headers: { 'Idempotency-Key': idempotencyKey },
    parse: parseBooking,
    signal,
  });
}

export interface MyBookingsParams {
  page: number;
  status?: BookingStatus;
}

export function fetchMyBookings(
  params: MyBookingsParams,
  signal?: AbortSignal,
): Promise<BookingPage> {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(MY_BOOKINGS_PAGE_SIZE),
  });
  if (params.status !== undefined) {
    query.set('status', params.status);
  }
  return authorizedRequest(`/me/bookings?${query.toString()}`, { parse: parseBookingPage, signal });
}

export function fetchMyBooking(id: string, signal?: AbortSignal): Promise<BookingDetail> {
  return authorizedRequest(`/me/bookings/${encodeURIComponent(id)}`, {
    parse: parseBookingDetail,
    signal,
  });
}

/** The current quote the API sent with PRICE_CHANGED, if the error carries one. */
export function changedQuoteOf(details: unknown): BookingQuote | undefined {
  if (!isRecord(details)) {
    return undefined;
  }
  try {
    return parseBookingQuote(details.quote);
  } catch {
    return undefined;
  }
}
