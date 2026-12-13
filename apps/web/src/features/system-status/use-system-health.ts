'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from './system-health';

/** How often the status card refreshes by itself while the page is open. */
export const HEALTH_REFRESH_INTERVAL_MS = 30_000;

export function useSystemHealth() {
  return useQuery({
    queryKey: ['system-health'],
    queryFn: ({ signal }) => fetchHealth(signal),
    refetchInterval: HEALTH_REFRESH_INTERVAL_MS,
    // A failed health check is itself the answer; retrying would only delay showing it.
    retry: false,
  });
}
