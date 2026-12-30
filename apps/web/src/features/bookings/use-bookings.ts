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

export function availabilityQueryKey(date: string, page: number) {
  return [...BOOKINGS_QUERY_KEY, 'availability', date, page] as const;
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

/**
 * Free courts of one date. Never shown for another date than the one asked (no placeholder
 * data): a list of another day next to the chosen date would be wrong, not just old.
 */
export function useAvailability(date: string | undefined, page: number) {
  return useQuery({
    queryKey: availabilityQueryKey(date ?? '', page),
    queryFn: ({ signal }) => fetchAvailability(date ?? '', page, signal),
    enabled: date !== undefined,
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

export function useMyBookings(params: MyBookingsParams) {
  return useQuery({
    queryKey: [...BOOKINGS_QUERY_KEY, 'mine', 'list', params],
    queryFn: ({ signal }) => fetchMyBookings(params, signal),
    placeholderData: keepPreviousData,
    staleTime: 0,
    retry: retryUnlessRefused,
  });
}

export function useMyBooking(id: string) {
  return useQuery({
    queryKey: myBookingQueryKey(id),
    queryFn: ({ signal }) => fetchMyBooking(id, signal),
    staleTime: 0,
    // Back in the tab: the hold may have ended or the booking may have changed meanwhile.
    refetchOnWindowFocus: 'always',
    retry: retryUnlessRefused,
  });
}
