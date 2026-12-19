import {
  isIsoUtcTimestamp,
  isNonNegativeNumber,
  isRecord,
  ResponseFormatError,
} from '@/lib/api/response-format';
import { authorizedRequest } from '@/lib/auth/authorized-request';
import { isRole, type Role } from '@/lib/auth/roles';

/** Calls of the user management (API-42 to API-45) and the customer lookup (API-23). */

export const UserStatus = { Active: 'ACTIVE', Locked: 'LOCKED' } as const;
export type UserStatus = (typeof UserStatus)[keyof typeof UserStatus];

export const STATUS_LABEL: Readonly<Record<UserStatus, string>> = {
  ACTIVE: 'Đang hoạt động',
  LOCKED: 'Đã khóa',
};

export function isUserStatus(value: unknown): value is UserStatus {
  return value === UserStatus.Active || value === UserStatus.Locked;
}

/** An account as the user management shows it (AdminUserDto). */
export interface AdminUser {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  role: Role;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Pagination {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface AdminUserPage {
  items: AdminUser[];
  pagination: Pagination;
}

export interface UserListParams {
  q?: string;
  role?: Role;
  status?: UserStatus;
  page: number;
}

export const USERS_PAGE_SIZE = 20;

export interface NewStaff {
  email: string;
  phone: string;
  fullName: string;
  password: string;
}

export interface CustomerMatch {
  id: string;
  fullName: string;
  phone: string;
}

function text(value: Record<string, unknown>, key: string): string {
  const field = value[key];
  if (typeof field !== 'string' || field === '') {
    throw new ResponseFormatError(`${key} must be a non-empty string`);
  }
  return field;
}

function count(value: Record<string, unknown>, key: string): number {
  const field = value[key];
  if (!isNonNegativeNumber(field) || !Number.isInteger(field)) {
    throw new ResponseFormatError(`${key} must be a whole number`);
  }
  return field;
}

export function parseAdminUser(value: unknown): AdminUser {
  if (!isRecord(value)) {
    throw new ResponseFormatError('user must be an object');
  }
  if (!isRole(value.role)) {
    throw new ResponseFormatError('role is not a known role');
  }
  if (!isUserStatus(value.status)) {
    throw new ResponseFormatError('status is not a known status');
  }
  if (!isIsoUtcTimestamp(value.createdAt) || !isIsoUtcTimestamp(value.updatedAt)) {
    throw new ResponseFormatError('createdAt and updatedAt must be ISO timestamps');
  }
  return {
    id: text(value, 'id'),
    email: text(value, 'email'),
    fullName: text(value, 'fullName'),
    phone: text(value, 'phone'),
    role: value.role,
    status: value.status,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

export function parseAdminUserPage(value: unknown): AdminUserPage {
  if (!isRecord(value) || !Array.isArray(value.items) || !isRecord(value.pagination)) {
    throw new ResponseFormatError('page must have items and pagination');
  }
  const { pagination } = value;
  return {
    items: value.items.map(parseAdminUser),
    pagination: {
      page: count(pagination, 'page'),
      pageSize: count(pagination, 'pageSize'),
      totalItems: count(pagination, 'totalItems'),
      totalPages: count(pagination, 'totalPages'),
    },
  };
}

export function parseCustomerLookup(value: unknown): CustomerMatch[] {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new ResponseFormatError('lookup must have items');
  }
  return value.items.map((item) => {
    if (!isRecord(item)) {
      throw new ResponseFormatError('customer must be an object');
    }
    return { id: text(item, 'id'), fullName: text(item, 'fullName'), phone: text(item, 'phone') };
  });
}

/** Query string of API-42; empty filters are left out. */
export function userListQuery(params: UserListParams): string {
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
  query.set('page', String(params.page));
  query.set('pageSize', String(USERS_PAGE_SIZE));
  return query.toString();
}

export function fetchUsers(params: UserListParams, signal?: AbortSignal): Promise<AdminUserPage> {
  return authorizedRequest(`/admin/users?${userListQuery(params)}`, {
    parse: parseAdminUserPage,
    signal,
  });
}

export function fetchUser(id: string, signal?: AbortSignal): Promise<AdminUser> {
  return authorizedRequest(`/admin/users/${encodeURIComponent(id)}`, {
    parse: parseAdminUser,
    signal,
  });
}

export function createStaff(input: NewStaff): Promise<AdminUser> {
  return authorizedRequest('/admin/users', { method: 'POST', body: input, parse: parseAdminUser });
}

export function changeRole(id: string, role: Role): Promise<AdminUser> {
  return authorizedRequest(`/admin/users/${encodeURIComponent(id)}/role`, {
    method: 'PATCH',
    body: { role },
    parse: parseAdminUser,
  });
}

export function changeStatus(id: string, status: UserStatus): Promise<AdminUser> {
  return authorizedRequest(`/admin/users/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: { status },
    parse: parseAdminUser,
  });
}

export function lookupCustomer(phone: string, signal?: AbortSignal): Promise<CustomerMatch[]> {
  return authorizedRequest(`/admin/customers?phone=${encodeURIComponent(phone)}`, {
    parse: parseCustomerLookup,
    signal,
  });
}
