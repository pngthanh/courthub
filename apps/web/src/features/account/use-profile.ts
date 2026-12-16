'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchProfile } from '@/features/auth/auth-api';

export const PROFILE_QUERY_KEY = ['me'] as const;

/** GET /me (API-06): the profile as the server has it now. */
export function useProfile() {
  return useQuery({
    queryKey: PROFILE_QUERY_KEY,
    queryFn: ({ signal }) => fetchProfile(signal),
  });
}
