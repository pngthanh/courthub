'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { type CourtListParams, fetchAllCourts, fetchCourt, fetchCourts } from './courts-api';

export const COURTS_QUERY_KEY = ['admin', 'courts'] as const;

export function courtQueryKey(id: string) {
  return [...COURTS_QUERY_KEY, 'detail', id] as const;
}

/** The previous page stays visible while the next one loads (no jump to a skeleton). */
export function useCourtList(params: CourtListParams) {
  return useQuery({
    queryKey: [...COURTS_QUERY_KEY, 'list', params],
    queryFn: ({ signal }) => fetchCourts(params, signal),
    placeholderData: keepPreviousData,
  });
}

/** Every court, for the court pickers of maintenance. */
export function useAllCourts() {
  return useQuery({
    queryKey: [...COURTS_QUERY_KEY, 'all'],
    queryFn: ({ signal }) => fetchAllCourts(signal),
  });
}

export function useCourt(id: string) {
  return useQuery({
    queryKey: courtQueryKey(id),
    queryFn: ({ signal }) => fetchCourt(id, signal),
    // The Admin is often typing here: no refresh each time the window gets the focus.
    refetchOnWindowFocus: false,
  });
}
