import { isCalendarDate, SLOT_MINUTES } from '@/lib/vietnam-time';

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
