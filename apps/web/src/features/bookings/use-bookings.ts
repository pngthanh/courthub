'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ApiError } from '@/lib/api/api-error';
import type { QuoteRequest } from '@/features/pricing/quote-api';
import {
  fetchAvailability,
  fetchMyBooking,
  fetchMyBookings,
  type MyBookingsParams,
  requestBookingQuote,
} from './bookings-api';

/** Everything of the booking engine in the cache; invalidated after a booking is made. */
export const BOOKINGS_QUERY_KEY = ['bookings'] as const;

export function availabilityQueryKey(date: string, page: number, q = '') {
  return [...BOOKINGS_QUERY_KEY, 'availability', date, page, q] as const;
}

/** Every page and search of one date: what a refresh after a conflict invalidates. */
export function availabilityDateKey(date: string) {
  return [...BOOKINGS_QUERY_KEY, 'availability', date] as const;
}

export function quoteQueryKey(request: QuoteRequest) {
  return [
    ...BOOKINGS_QUERY_KEY,
    'quote',
    request.date,
    request.startTime,
    request.endTime,
  ] as const;
}

export function myBookingQueryKey(id: string) {
  return [...BOOKINGS_QUERY_KEY, 'mine', 'detail', id] as const;
}

/** A refusal (4xx) will not change on a retry; a network failure may. */
function retryUnlessRefused(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    return false;
  }
  return failureCount < 1;
}

/** Free courts of one page of one date (optionally a search). */
export function useAvailability(date: string | undefined, page: number, q = '') {
  return useQuery({
    queryKey: availabilityQueryKey(date ?? '', page, q),
    // The signal is passed on: a request for a date, page or search the customer already left is
    // cancelled instead of finishing in the background.
    queryFn: ({ signal }) => fetchAvailability({ date: date ?? '', page, q }, signal),
    enabled: date !== undefined,
    // The previous answer stays available while the next loads, for the date window and the page
    // count only: the page never shows its courts for another date (isPlaceholderData).
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    retry: retryUnlessRefused,
  });
}

/** The quote of the chosen slot; one cache entry per date and times, so a late answer of an older choice is never shown. */
export function useBookingQuote(request: QuoteRequest | undefined) {
  return useQuery({
    queryKey:
      request === undefined ? [...BOOKINGS_QUERY_KEY, 'quote', 'none'] : quoteQueryKey(request),
    queryFn: ({ signal }) => {
      if (request === undefined) {
        throw new Error('No slot chosen');
      }
      return requestBookingQuote(request, signal);
    },
    enabled: request !== undefined,
    // Prices can change at any time: every visit of the choice asks again.
    staleTime: 0,
    retry: retryUnlessRefused,
  });
}

/** While the server has not confirmed that an ended hold is EXPIRED, it is asked again this often. */
export const EXPIRY_RECHECK_MS = 15_000;

function awaitingExpiry(bookings: readonly { status: string; holdActive: boolean }[]): boolean {
  return bookings.some((booking) => booking.status === 'PENDING_DEPOSIT' && !booking.holdActive);
}

export function useMyBookings(params: MyBookingsParams) {
  return useQuery({
    queryKey: [...BOOKINGS_QUERY_KEY, 'mine', 'list', params],
    queryFn: ({ signal }) => fetchMyBookings(params, signal),
    // The previous page stays while the next loads, but never the list of another status filter:
    // bookings of the wrong status under a filter would be wrong, not just old.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[4] !== undefined &&
      (previousQuery.queryKey[4] as MyBookingsParams).status === params.status
        ? previous
        : undefined,
    refetchInterval: (query) =>
      query.state.data !== undefined && awaitingExpiry(query.state.data.items)
        ? EXPIRY_RECHECK_MS
        : false,
    staleTime: 0,
    retry: retryUnlessRefused,
  });
}

export function useMyBooking(id: string) {
  return useQuery({
    queryKey: myBookingQueryKey(id),
    queryFn: ({ signal }) => fetchMyBooking(id, signal),
    refetchInterval: (query) =>
      query.state.data !== undefined && awaitingExpiry([query.state.data])
        ? EXPIRY_RECHECK_MS
        : false,
    staleTime: 0,
    // Back in the tab: the hold may have ended or the booking may have changed meanwhile.
    refetchOnWindowFocus: 'always',
    retry: retryUnlessRefused,
  });
}
