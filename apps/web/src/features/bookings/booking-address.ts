import { BOOKING_PATH } from '@/lib/auth/roles';
import { type BookingChoice, readBookingChoice } from './booking-choice';

/**
 * Everything /booking keeps in its address (M7), so a reload, the way back from the login page
 * after the session ended, or a shared link shows the same thing:
 *
 *   /booking?date=2027-01-06&start=930&end=990&court=<uuid>&page=2&q=mái&step=confirm
 *
 * - `date`, `start`, `end`, `court`: the choice (M6 names, so M6 links keep working);
 * - `page`, `q`: which courts are listed (a page of the API's list, an optional search);
 * - `step=confirm`: the confirmation dialog is open. After a reload it opens again, asks for the
 *   price again, and finds the Idempotency-Key of an unanswered request for the same choice.
 *
 * Malformed values are dropped, never sent to the API.
 */
export interface BookingAddress {
  choice: BookingChoice;
  page: number;
  q: string;
  confirm: boolean;
}

export const MAX_SEARCH_LENGTH = 50;
const MAX_PAGE = 100_000;

export function readBookingAddress(search: URLSearchParams, today: string): BookingAddress {
  const page = Number(search.get('page'));
  const q = (search.get('q') ?? '').normalize('NFC').trim().slice(0, MAX_SEARCH_LENGTH);
  return {
    choice: readBookingChoice(search, today),
    page: Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : 1,
    q,
    confirm: search.get('step') === 'confirm',
  };
}

export function bookingAddressHref(address: BookingAddress): string {
  const { choice } = address;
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
  if (address.page > 1) {
    query.set('page', String(address.page));
  }
  if (address.q !== '') {
    query.set('q', address.q);
  }
  if (address.confirm) {
    query.set('step', 'confirm');
  }
  return `${BOOKING_PATH}?${query.toString()}`;
}
