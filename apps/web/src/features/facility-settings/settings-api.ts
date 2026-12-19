import { ApiError } from '@/lib/api/api-error';
import { isIsoUtcTimestamp, isRecord, ResponseFormatError } from '@/lib/api/response-format';
import { authorizedRequest } from '@/lib/auth/authorized-request';

/** Calls of the facility settings (API-46, API-47). */

export const NUMERIC_SETTINGS = [
  'openMinute',
  'closeMinute',
  'minDurationMinutes',
  'maxDurationMinutes',
  'minLeadMinutes',
  'maxAdvanceDays',
  'maxPendingPerCustomer',
  'depositPercent',
  'holdMinutes',
  'cancelCutoffHours',
  'earlyCheckInMinutes',
  'noShowGraceMinutes',
] as const;

export type NumericSetting = (typeof NUMERIC_SETTINGS)[number];

export const TEXT_SETTINGS = ['name', 'address', 'phone'] as const;
export type TextSetting = (typeof TEXT_SETTINGS)[number];

export type SettingsValues = Record<NumericSetting, number> & Record<TextSetting, string>;

export interface FacilitySettings extends SettingsValues {
  timezone: string;
  updatedAt: string;
  updatedBy: { id: string; fullName: string } | null;
}

export type SettingsChanges = Partial<SettingsValues> & { expectedUpdatedAt?: string };

export const DayType = { Weekday: 'WEEKDAY', Weekend: 'WEEKEND', Holiday: 'HOLIDAY' } as const;
export type DayType = (typeof DayType)[keyof typeof DayType];

export const DAY_TYPE_LABEL: Readonly<Record<string, string>> = {
  WEEKDAY: 'Ngày thường',
  WEEKEND: 'Cuối tuần',
  HOLIDAY: 'Ngày lễ',
};

export const BOOKING_STATUS_LABEL: Readonly<Record<string, string>> = {
  PENDING_DEPOSIT: 'Chờ đặt cọc',
  CONFIRMED: 'Đã xác nhận',
  CHECKED_IN: 'Đang sử dụng',
};

/** One future booking outside new opening hours (details of OPENING_HOURS_CONFLICT). */
export interface ConflictingBooking {
  id: string;
  code: string;
  courtName: string;
  startAt: string;
  endAt: string;
  status: string;
}

export interface OpeningHoursConflict {
  total: number;
  bookings: ConflictingBooking[];
}

export function parseSettings(value: unknown): FacilitySettings {
  if (!isRecord(value)) {
    throw new ResponseFormatError('settings must be an object');
  }
  const numbers = Object.fromEntries(
    NUMERIC_SETTINGS.map((key) => {
      const field = value[key];
      if (typeof field !== 'number' || !Number.isInteger(field)) {
        throw new ResponseFormatError(`${key} must be a whole number`);
      }
      return [key, field];
    }),
  ) as Record<NumericSetting, number>;
  const texts = Object.fromEntries(
    [...TEXT_SETTINGS, 'timezone'].map((key) => {
      const field = value[key];
      if (typeof field !== 'string' || field === '') {
        throw new ResponseFormatError(`${key} must be a non-empty string`);
      }
      return [key, field];
    }),
  ) as Record<TextSetting | 'timezone', string>;
  if (!isIsoUtcTimestamp(value.updatedAt)) {
    throw new ResponseFormatError('updatedAt must be an ISO timestamp');
  }
  const editor = value.updatedBy;
  let updatedBy: FacilitySettings['updatedBy'] = null;
  if (editor !== null) {
    if (!isRecord(editor) || typeof editor.id !== 'string' || typeof editor.fullName !== 'string') {
      throw new ResponseFormatError('updatedBy must be null or an editor');
    }
    updatedBy = { id: editor.id, fullName: editor.fullName };
  }
  return { ...numbers, ...texts, updatedAt: value.updatedAt, updatedBy };
}

export function fetchSettings(signal?: AbortSignal): Promise<FacilitySettings> {
  return authorizedRequest('/admin/settings', { parse: parseSettings, signal });
}

export function updateSettings(changes: SettingsChanges): Promise<FacilitySettings> {
  return authorizedRequest('/admin/settings', {
    method: 'PATCH',
    body: changes,
    parse: parseSettings,
  });
}

/** The bookings an OPENING_HOURS_CONFLICT error lists, or undefined for any other error. */
export function openingHoursConflictOf(error: unknown): OpeningHoursConflict | undefined {
  if (!(error instanceof ApiError) || error.code !== 'OPENING_HOURS_CONFLICT') {
    return undefined;
  }
  const { details } = error;
  if (!isRecord(details) || typeof details.total !== 'number' || !Array.isArray(details.bookings)) {
    return { total: 0, bookings: [] };
  }
  const bookings = details.bookings.filter(
    (entry): entry is ConflictingBooking =>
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

/** Day types named by PRICE_TABLE_INCOMPLETE, or undefined for any other error. */
export function uncoveredDayTypesOf(error: unknown): string[] | undefined {
  if (!(error instanceof ApiError) || error.code !== 'PRICE_TABLE_INCOMPLETE') {
    return undefined;
  }
  const { details } = error;
  return isRecord(details) && Array.isArray(details.dayTypes)
    ? details.dayTypes.filter((entry): entry is string => typeof entry === 'string')
    : [];
}
