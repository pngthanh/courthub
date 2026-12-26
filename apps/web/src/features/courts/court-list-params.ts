import { type CourtListParams, isCourtStatus } from './courts-api';

const MAX_PAGE = 100_000;

/**
 * Filters of the court list, kept in the address (?q=&status=&page=) so a reload, the Back button
 * or a shared link shows the same list. Unknown values are ignored instead of sent to the API.
 */
export function readCourtListParams(search: URLSearchParams): CourtListParams {
  const q = search.get('q')?.trim() ?? '';
  const status = search.get('status');
  const page = Number(search.get('page'));
  return {
    q: q === '' ? undefined : q.slice(0, 50),
    status: isCourtStatus(status) ? status : undefined,
    page: Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : 1,
  };
}

export function courtListHref(base: string, params: CourtListParams): string {
  const query = new URLSearchParams();
  if (params.q !== undefined && params.q.trim() !== '') {
    query.set('q', params.q.trim());
  }
  if (params.status !== undefined) {
    query.set('status', params.status);
  }
  if (params.page > 1) {
    query.set('page', String(params.page));
  }
  const text = query.toString();
  return text === '' ? base : `${base}?${text}`;
}
