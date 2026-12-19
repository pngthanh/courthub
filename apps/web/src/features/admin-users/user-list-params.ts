import { isRole, type Role } from '@/lib/auth/roles';
import { isUserStatus, type UserListParams, type UserStatus } from './admin-users-api';

const MAX_PAGE = 100_000;

/**
 * Filters of the user list, kept in the address (?q=&role=&status=&page=) so a reload, the Back
 * button or a shared link shows the same list. Unknown values are ignored instead of sent to the
 * API, which would refuse them.
 */
export function readUserListParams(search: URLSearchParams): UserListParams {
  const q = search.get('q')?.trim() ?? '';
  const role = search.get('role');
  const status = search.get('status');
  const page = Number(search.get('page'));
  return {
    q: q === '' ? undefined : q.slice(0, 100),
    role: isRole(role) ? role : undefined,
    status: isUserStatus(status) ? status : undefined,
    page: Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : 1,
  };
}

export function userListHref(
  base: string,
  params: { q?: string; role?: Role; status?: UserStatus; page?: number },
): string {
  const query = new URLSearchParams();
  if (params.q !== undefined && params.q.trim() !== '') {
    query.set('q', params.q.trim());
  }
  if (params.role !== undefined) {
    query.set('role', params.role);
  }
  if (params.status !== undefined) {
    query.set('status', params.status);
  }
  if (params.page !== undefined && params.page > 1) {
    query.set('page', String(params.page));
  }
  const text = query.toString();
  return text === '' ? base : `${base}?${text}`;
}
