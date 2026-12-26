import { isCalendarDate } from '@/lib/vietnam-time';
import { isMaintenanceState, type MaintenanceListParams } from './maintenance-api';

const MAX_PAGE = 100_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Filters of the maintenance list, kept in the address (?courtId=&date=&state=&page=). Values the
 * API would refuse (not a UUID, not a real date) are ignored.
 */
export function readMaintenanceListParams(search: URLSearchParams): MaintenanceListParams {
  const courtId = search.get('courtId') ?? '';
  const date = search.get('date') ?? '';
  const state = search.get('state');
  const page = Number(search.get('page'));
  return {
    courtId: UUID.test(courtId) ? courtId.toLowerCase() : undefined,
    date: isCalendarDate(date) ? date : undefined,
    state: isMaintenanceState(state) ? state : undefined,
    page: Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : 1,
  };
}

export function maintenanceListHref(base: string, params: MaintenanceListParams): string {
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
  if (params.page > 1) {
    query.set('page', String(params.page));
  }
  const text = query.toString();
  return text === '' ? base : `${base}?${text}`;
}
