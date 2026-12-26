'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchMaintenances, type MaintenanceListParams } from './maintenance-api';

export const MAINTENANCES_QUERY_KEY = ['admin', 'maintenances'] as const;

export function useMaintenanceList(params: MaintenanceListParams) {
  return useQuery({
    queryKey: [...MAINTENANCES_QUERY_KEY, 'list', params],
    queryFn: ({ signal }) => fetchMaintenances(params, signal),
    placeholderData: keepPreviousData,
  });
}
