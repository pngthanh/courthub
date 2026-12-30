import type { QuoteRequest } from '@/features/pricing/quote-api';
import { BOOKING_PATH } from '@/lib/auth/roles';
import {
  isCalendarDate,
  minuteLabel,
  minuteOfLabel,
  minuteOfVietnamDay,
  SLOT_MINUTES,
  vietnamDateOf,
} from '@/lib/vietnam-time';
import type { Availability, CourtAvailability, FreeRange, NewBooking } from './bookings-api';

/**
 * What the customer picked on /booking, kept in the address (?date=&start=&end=&court=) so a
 * reload shows the same choice, and the same choice finds its stored Idempotency-Key again.
 * Times are minutes of the Vietnam day; '' means "not chosen".
 */
export interface BookingChoice {
  date: string;
  start: string;
  end: string;
  court: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function minuteParam(value: string | null): string {
  if (value === null || !/^\d{1,4}$/.test(value)) {
    return '';
  }
  const minute = Number(value);
  return minute <= 1440 && minute % SLOT_MINUTES === 0 ? String(minute) : '';
}

/** Unknown or malformed values are dropped, never sent to the API. */
export function readBookingChoice(search: URLSearchParams, today: string): BookingChoice {
  const date = search.get('date') ?? '';
  const court = search.get('court') ?? '';
  return {
    date: isCalendarDate(date) ? date : today,
    start: minuteParam(search.get('start')),
    end: minuteParam(search.get('end')),
    court: UUID.test(court) ? court.toLowerCase() : '',
  };
}

export function bookingChoiceHref(choice: BookingChoice): string {
  const query = new URLSearchParams();
  query.set('date', choice.date);
  if (choice.start !== '') {
    query.set('start', choice.start);
  }
  if (choice.end !== '') {
    query.set('end', choice.end);
  }
  if (choice.court !== '') {
    query.set('court', choice.court);
  }
  return `${BOOKING_PATH}?${query.toString()}`;
}

function range(from: number, to: number, step: number): number[] {
  const values: number[] = [];
  for (let value = from; value <= to; value += step) {
    values.push(value);
  }
  return values;
}

/**
 * First minute of `date` a booking may start at now (lead time and grid included), or undefined
 * when no start on that date is allowed any more (or yet).
 */
export function earliestMinuteOn(date: string, availability: Availability): number | undefined {
  if (date < availability.earliestDate || date > availability.latestDate) {
    return undefined;
  }
  const earliestDay = vietnamDateOf(availability.earliestStartAt);
  if (date < earliestDay) {
    return undefined;
  }
  return date === earliestDay ? minuteOfVietnamDay(availability.earliestStartAt, date) : 0;
}

/** Starts the customer can pick: on the grid, after the earliest start, leaving the minimum duration. */
export function startOptions(date: string, availability: Availability): number[] {
  const earliest = earliestMinuteOn(date, availability);
  if (earliest === undefined) {
    return [];
  }
  const first = Math.max(availability.openMinute, earliest);
  const aligned = Math.ceil(first / availability.slotMinutes) * availability.slotMinutes;
  return range(
    aligned,
    availability.closeMinute - availability.minDurationMinutes,
    availability.slotMinutes,
  );
}

export function endOptions(start: number, availability: Availability): number[] {
  return range(
    start + availability.minDurationMinutes,
    Math.min(start + availability.maxDurationMinutes, availability.closeMinute),
    availability.slotMinutes,
  );
}

/** True when one free range holds the whole slot [start, end). */
export function isFree(ranges: readonly FreeRange[], start: number, end: number): boolean {
  return ranges.some((range) => range.startMinute <= start && end <= range.endMinute);
}

/**
 * The part of the choice that is still valid for this availability: a start or end that is not
 * offered any more (the lead time passed, another date) and a court that is not free for the
 * times are dropped. Without availability (loading, error) only the date stays.
 */
export function effectiveChoice(
  choice: BookingChoice,
  availability: Availability | undefined,
): BookingChoice {
  const none: BookingChoice = { date: choice.date, start: '', end: '', court: '' };
  if (availability?.date !== choice.date || choice.start === '') {
    return none;
  }
  const start = Number(choice.start);
  if (!startOptions(choice.date, availability).includes(start)) {
    return none;
  }
  const end = choice.end === '' ? undefined : Number(choice.end);
  if (end === undefined || !endOptions(start, availability).includes(end)) {
    return { ...none, start: choice.start };
  }
  const court = availability.courts.find((entry) => entry.id === choice.court);
  const courtFits = court !== undefined && isFree(court.freeRanges, start, end);
  return { ...choice, court: courtFits ? choice.court : '' };
}

export function quoteRequestOf(choice: BookingChoice): QuoteRequest | undefined {
  if (choice.start === '' || choice.end === '') {
    return undefined;
  }
  return {
    date: choice.date,
    startTime: minuteLabel(Number(choice.start)),
    endTime: minuteLabel(Number(choice.end)),
  };
}

/** The choice that leads to this booking request, the reverse of quoteRequestOf plus the court. */
export function choiceOf(booking: NewBooking): BookingChoice {
  return {
    date: booking.date,
    start: String(minuteOfLabel(booking.startTime)),
    end: String(minuteOfLabel(booking.endTime)),
    court: booking.courtId,
  };
}

/** "05:00–15:30, 16:30–23:00": the free time of a court, for the court list. */
export function freeTimeLabel(court: CourtAvailability): string {
  if (court.freeRanges.length === 0) {
    return 'Không còn giờ trống';
  }
  return court.freeRanges
    .map((range) => `${minuteLabel(range.startMinute)}–${minuteLabel(range.endMinute)}`)
    .join(', ');
}
