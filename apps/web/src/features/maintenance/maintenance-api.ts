import { type Pagination, parsePagination, text, timestamp } from '@/features/courts/courts-api';
import { ApiError } from '@/lib/api/api-error';
import { isIsoUtcTimestamp, isRecord, ResponseFormatError } from '@/lib/api/response-format';
import { authorizedRequest } from '@/lib/auth/authorized-request';

/** Calls of the maintenance windows (M5): /admin/maintenances. */

export const MaintenanceState = {
  Scheduled: 'SCHEDULED',
  InProgress: 'IN_PROGRESS',
  Completed: 'COMPLETED',
  Cancelled: 'CANCELLED',
} as const;
export type MaintenanceState = (typeof MaintenanceState)[keyof typeof MaintenanceState];

export const MAINTENANCE_STATES = [
  MaintenanceState.Scheduled,
  MaintenanceState.InProgress,
  MaintenanceState.Completed,
  MaintenanceState.Cancelled,
] as const;

export const MAINTENANCE_STATE_LABEL: Readonly<Record<MaintenanceState, string>> = {
  SCHEDULED: 'Sắp diễn ra',
  IN_PROGRESS: 'Đang bảo trì',
  COMPLETED: 'Đã xong',
  CANCELLED: 'Đã hủy',
};

export function isMaintenanceState(value: unknown): value is MaintenanceState {
  return (MAINTENANCE_STATES as readonly unknown[]).includes(value);
}

export interface Maintenance {
  id: string;
  court: { id: string; code: string; name: string };
  startAt: string;
  endAt: string;
  reason: string;
  state: MaintenanceState;
  createdBy: { id: string; fullName: string };
  createdAt: string;
  cancelledAt: string | null;
}

export interface MaintenancePage {
  items: Maintenance[];
  pagination: Pagination;
}

export interface MaintenanceListParams {
  courtId?: string;
  /** A Vietnam date, YYYY-MM-DD: windows that touch that day. */
  date?: string;
  state?: MaintenanceState;
  page: number;
}

export const MAINTENANCE_PAGE_SIZE = 20;

export interface NewMaintenance {
  courtId: string;
  /** Instants with an explicit offset, e.g. 2027-01-06T10:00:00+07:00. */
  startAt: string;
  endAt: string;
  reason: string;
}

/** A maintenance window listed by MAINTENANCE_OVERLAP. */
export interface OverlappingWindow {
  id: string;
  startAt: string;
  endAt: string;
}

export function parseMaintenance(value: unknown): Maintenance {
  if (!isRecord(value) || !isRecord(value.court) || !isRecord(value.createdBy)) {
    throw new ResponseFormatError('maintenance must have a court and an author');
  }
  if (!isMaintenanceState(value.state)) {
    throw new ResponseFormatError('state is not a known maintenance state');
  }
  const { cancelledAt } = value;
  if (cancelledAt !== null && !isIsoUtcTimestamp(cancelledAt)) {
    throw new ResponseFormatError('cancelledAt must be null or an ISO timestamp');
  }
  return {
    id: text(value, 'id'),
    court: {
      id: text(value.court, 'id'),
      code: text(value.court, 'code'),
      name: text(value.court, 'name'),
    },
    startAt: timestamp(value, 'startAt'),
    endAt: timestamp(value, 'endAt'),
    reason: text(value, 'reason'),
    state: value.state,
    createdBy: { id: text(value.createdBy, 'id'), fullName: text(value.createdBy, 'fullName') },
    createdAt: timestamp(value, 'createdAt'),
    cancelledAt,
  };
}

export function parseMaintenancePage(value: unknown): MaintenancePage {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new ResponseFormatError('page must have items and pagination');
  }
  return {
    items: value.items.map(parseMaintenance),
    pagination: parsePagination(value.pagination),
  };
}

export function maintenanceListQuery(params: MaintenanceListParams): string {
  const query = new URLSearchParams();
  if (params.courtId !== undefined) {
    query.set('courtId', params.courtId);
  }
  if (params.date !== undefined) {
    query.set('date', params.date);
  }
  if (params.state !== undefined) {
    query.set('state', params.state);
  }
  query.set('page', String(params.page));
  query.set('pageSize', String(MAINTENANCE_PAGE_SIZE));
  return query.toString();
}

export function fetchMaintenances(
  params: MaintenanceListParams,
  signal?: AbortSignal,
): Promise<MaintenancePage> {
  return authorizedRequest(`/admin/maintenances?${maintenanceListQuery(params)}`, {
    parse: parseMaintenancePage,
    signal,
  });
}

export function createMaintenance(input: NewMaintenance): Promise<Maintenance> {
  return authorizedRequest('/admin/maintenances', {
    method: 'POST',
    body: input,
    parse: parseMaintenance,
  });
}

export function cancelMaintenance(id: string): Promise<Maintenance> {
  return authorizedRequest(`/admin/maintenances/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    parse: parseMaintenance,
  });
}

/** The windows listed by MAINTENANCE_OVERLAP, or undefined for any other error. */
export function overlappingWindowsOf(error: unknown): OverlappingWindow[] | undefined {
  if (!(error instanceof ApiError) || error.code !== 'MAINTENANCE_OVERLAP') {
    return undefined;
  }
  const { details } = error;
  if (!isRecord(details) || !Array.isArray(details.maintenances)) {
    return [];
  }
  return details.maintenances.filter(
    (entry): entry is OverlappingWindow =>
      isRecord(entry) &&
      typeof entry.id === 'string' &&
      isIsoUtcTimestamp(entry.startAt) &&
      isIsoUtcTimestamp(entry.endAt),
  );
}

/** The earliest allowed start of MAINTENANCE_IN_PAST, or undefined. */
export function earliestStartOf(error: unknown): string | undefined {
  if (!(error instanceof ApiError) || error.code !== 'MAINTENANCE_IN_PAST') {
    return undefined;
  }
  const { details } = error;
  return isRecord(details) && isIsoUtcTimestamp(details.earliestStartAt)
    ? details.earliestStartAt
    : undefined;
}
