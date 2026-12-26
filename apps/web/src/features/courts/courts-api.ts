import { ApiError } from '@/lib/api/api-error';
import {
  isIsoUtcTimestamp,
  isNonNegativeNumber,
  isRecord,
  ResponseFormatError,
} from '@/lib/api/response-format';
import { authorizedRequest } from '@/lib/auth/authorized-request';

/** Calls of the court management (M5): /admin/courts. */

export const CourtStatus = { Active: 'ACTIVE', Inactive: 'INACTIVE' } as const;
export type CourtStatus = (typeof CourtStatus)[keyof typeof CourtStatus];

export const COURT_STATUS_LABEL: Readonly<Record<CourtStatus, string>> = {
  ACTIVE: 'Đang hoạt động',
  INACTIVE: 'Ngừng hoạt động',
};

export function isCourtStatus(value: unknown): value is CourtStatus {
  return value === CourtStatus.Active || value === CourtStatus.Inactive;
}

export interface Court {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: CourtStatus;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface Pagination {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface CourtPage {
  items: Court[];
  pagination: Pagination;
}

export interface CourtListParams {
  q?: string;
  status?: CourtStatus;
  page: number;
}

export const COURTS_PAGE_SIZE = 20;
/** The API's largest page: enough for the court pickers of a single facility. */
export const ALL_COURTS_PAGE_SIZE = 100;

export interface NewCourt {
  code: string;
  name: string;
  description?: string;
  sortOrder: number;
}

export interface CourtChanges {
  name?: string;
  description?: string | null;
  sortOrder?: number;
  /** The version the form was loaded from: a newer save by someone else gives 409 CONFLICT. */
  expectedUpdatedAt: string;
}

/** A booking that holds a court (details of COURT_HAS_BOOKINGS, MAINTENANCE_BOOKING_CONFLICT). */
export interface HoldingBooking {
  id: string;
  code: string;
  courtName: string;
  startAt: string;
  endAt: string;
  status: string;
}

export interface HoldingBookings {
  total: number;
  bookings: HoldingBooking[];
}

export const HOLDING_STATUS_LABEL: Readonly<Record<string, string>> = {
  PENDING_DEPOSIT: 'Chờ đặt cọc',
  CONFIRMED: 'Đã xác nhận',
  CHECKED_IN: 'Đang sử dụng',
};

export function text(value: Record<string, unknown>, key: string): string {
  const field = value[key];
  if (typeof field !== 'string' || field === '') {
    throw new ResponseFormatError(`${key} must be a non-empty string`);
  }
  return field;
}

export function wholeNumber(value: Record<string, unknown>, key: string): number {
  const field = value[key];
  if (!isNonNegativeNumber(field) || !Number.isInteger(field)) {
    throw new ResponseFormatError(`${key} must be a whole number`);
  }
  return field;
}

export function timestamp(value: Record<string, unknown>, key: string): string {
  const field = value[key];
  if (!isIsoUtcTimestamp(field)) {
    throw new ResponseFormatError(`${key} must be an ISO timestamp`);
  }
  return field;
}

export function parsePagination(value: unknown): Pagination {
  if (!isRecord(value)) {
    throw new ResponseFormatError('pagination must be an object');
  }
  return {
    page: wholeNumber(value, 'page'),
    pageSize: wholeNumber(value, 'pageSize'),
    totalItems: wholeNumber(value, 'totalItems'),
    totalPages: wholeNumber(value, 'totalPages'),
  };
}

export function parseCourt(value: unknown): Court {
  if (!isRecord(value)) {
    throw new ResponseFormatError('court must be an object');
  }
  if (!isCourtStatus(value.status)) {
    throw new ResponseFormatError('status is not a known court status');
  }
  const { description } = value;
  if (description !== null && typeof description !== 'string') {
    throw new ResponseFormatError('description must be a string or null');
  }
  return {
    id: text(value, 'id'),
    code: text(value, 'code'),
    name: text(value, 'name'),
    description,
    status: value.status,
    sortOrder: wholeNumber(value, 'sortOrder'),
    createdAt: timestamp(value, 'createdAt'),
    updatedAt: timestamp(value, 'updatedAt'),
  };
}

export function parseCourtPage(value: unknown): CourtPage {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new ResponseFormatError('page must have items and pagination');
  }
  return { items: value.items.map(parseCourt), pagination: parsePagination(value.pagination) };
}

export function courtListQuery(params: CourtListParams, pageSize = COURTS_PAGE_SIZE): string {
  const query = new URLSearchParams();
  if (params.q !== undefined && params.q.trim() !== '') {
    query.set('q', params.q.trim());
  }
  if (params.status !== undefined) {
    query.set('status', params.status);
  }
  query.set('page', String(params.page));
  query.set('pageSize', String(pageSize));
  return query.toString();
}

export function fetchCourts(params: CourtListParams, signal?: AbortSignal): Promise<CourtPage> {
  return authorizedRequest(`/admin/courts?${courtListQuery(params)}`, {
    parse: parseCourtPage,
    signal,
  });
}

/** Every court in display order (first page of the largest size), for pickers and filters. */
export function fetchAllCourts(signal?: AbortSignal): Promise<CourtPage> {
  return authorizedRequest(`/admin/courts?${courtListQuery({ page: 1 }, ALL_COURTS_PAGE_SIZE)}`, {
    parse: parseCourtPage,
    signal,
  });
}

export function fetchCourt(id: string, signal?: AbortSignal): Promise<Court> {
  return authorizedRequest(`/admin/courts/${encodeURIComponent(id)}`, {
    parse: parseCourt,
    signal,
  });
}

export function createCourt(input: NewCourt): Promise<Court> {
  return authorizedRequest('/admin/courts', { method: 'POST', body: input, parse: parseCourt });
}

export function updateCourt(id: string, changes: CourtChanges): Promise<Court> {
  return authorizedRequest(`/admin/courts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: changes,
    parse: parseCourt,
  });
}

export function changeCourtStatus(id: string, status: CourtStatus): Promise<Court> {
  return authorizedRequest(`/admin/courts/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: { status },
    parse: parseCourt,
  });
}

/** The bookings listed by COURT_HAS_BOOKINGS or MAINTENANCE_BOOKING_CONFLICT, else undefined. */
export function holdingBookingsOf(error: unknown, code: string): HoldingBookings | undefined {
  if (!(error instanceof ApiError) || error.code !== code) {
    return undefined;
  }
  const { details } = error;
  if (!isRecord(details) || typeof details.total !== 'number' || !Array.isArray(details.bookings)) {
    return { total: 0, bookings: [] };
  }
  const bookings = details.bookings.filter(
    (entry): entry is HoldingBooking =>
      isRecord(entry) &&
      typeof entry.id === 'string' &&
      typeof entry.code === 'string' &&
      typeof entry.courtName === 'string' &&
      isIsoUtcTimestamp(entry.startAt) &&
      isIsoUtcTimestamp(entry.endAt) &&
      typeof entry.status === 'string',
  );
  return { total: details.total, bookings };
}
