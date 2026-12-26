'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchBookingHours } from './quote-api';

/** Opening hours, booking durations and today's Vietnam date, by the server's clock. */
export function useBookingHours() {
  return useQuery({
    queryKey: ['pricing', 'hours'],
    queryFn: ({ signal }) => fetchBookingHours(signal),
    refetchOnWindowFocus: false,
  });
}
