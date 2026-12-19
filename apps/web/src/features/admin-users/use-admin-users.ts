'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchUser, fetchUsers, type UserListParams } from './admin-users-api';

export const ADMIN_USERS_QUERY_KEY = ['admin', 'users'] as const;

export function userQueryKey(id: string) {
  return [...ADMIN_USERS_QUERY_KEY, 'detail', id] as const;
}

/** API-42. The previous page stays visible while the next one loads (no jump to a skeleton). */
export function useUserList(params: UserListParams) {
  return useQuery({
    queryKey: [...ADMIN_USERS_QUERY_KEY, 'list', params],
    queryFn: ({ signal }) => fetchUsers(params, signal),
    placeholderData: keepPreviousData,
  });
}

export function useUser(id: string) {
  return useQuery({
    queryKey: userQueryKey(id),
    queryFn: ({ signal }) => fetchUser(id, signal),
  });
}
