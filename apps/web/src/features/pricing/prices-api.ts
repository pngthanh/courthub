import { ApiError } from '@/lib/api/api-error';
import { isRecord, ResponseFormatError } from '@/lib/api/response-format';
import { authorizedRequest } from '@/lib/auth/authorized-request';

/** Calls of the price list (M5): /admin/price-rules. */

export const DayType = { Weekday: 'WEEKDAY', Weekend: 'WEEKEND', Holiday: 'HOLIDAY' } as const;
export type DayType = (typeof DayType)[keyof typeof DayType];

export const DAY_TYPES = [DayType.Weekday, DayType.Weekend, DayType.Holiday] as const;

export const DAY_TYPE_LABEL: Readonly<Record<DayType, string>> = {
  WEEKDAY: 'Ngày thường',
  WEEKEND: 'Cuối tuần',
  HOLIDAY: 'Ngày lễ',
};

export const DAY_TYPE_HINT: Readonly<Record<DayType, string>> = {
  WEEKDAY: 'Thứ hai đến thứ sáu không phải ngày lễ.',
  WEEKEND: 'Thứ bảy và chủ nhật không phải ngày lễ.',
  HOLIDAY: 'Các ngày trong danh sách ngày lễ, kể cả khi rơi vào cuối tuần.',
};

export function isDayType(value: unknown): value is DayType {
  return value === DayType.Weekday || value === DayType.Weekend || value === DayType.Holiday;
}

export interface PriceBand {
  startMinute: number;
  endMinute: number;
  pricePerHour: number;
}

export interface DayTypePrices {
  dayType: DayType;
  /** Version of this day type's bands: a save from an older version is refused (409). */
  version: string;
  bands: PriceBand[];
}

export interface PriceTable {
  openMinute: number;
  closeMinute: number;
  dayTypes: DayTypePrices[];
}

export interface Gap {
  startMinute: number;
  endMinute: number;
}

function minute(value: unknown, key: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 1440) {
    throw new ResponseFormatError(`${key} must be a minute of the day`);
  }
  return value;
}

function parseBand(value: unknown): PriceBand {
  if (!isRecord(value)) {
    throw new ResponseFormatError('band must be an object');
  }
  const price = value.pricePerHour;
  if (typeof price !== 'number' || !Number.isSafeInteger(price) || price <= 0) {
    throw new ResponseFormatError('pricePerHour must be a positive whole number');
  }
  return {
    startMinute: minute(value.startMinute, 'startMinute'),
    endMinute: minute(value.endMinute, 'endMinute'),
    pricePerHour: price,
  };
}

export function parsePriceTable(value: unknown): PriceTable {
  if (!isRecord(value) || !Array.isArray(value.dayTypes)) {
    throw new ResponseFormatError('price table must have dayTypes');
  }
  const dayTypes = value.dayTypes.map((entry): DayTypePrices => {
    if (
      !isRecord(entry) ||
      !isDayType(entry.dayType) ||
      typeof entry.version !== 'string' ||
      !Array.isArray(entry.bands)
    ) {
      throw new ResponseFormatError('day type entry must have dayType, version and bands');
    }
    return { dayType: entry.dayType, version: entry.version, bands: entry.bands.map(parseBand) };
  });
  return {
    openMinute: minute(value.openMinute, 'openMinute'),
    closeMinute: minute(value.closeMinute, 'closeMinute'),
    dayTypes,
  };
}

export function fetchPriceTable(signal?: AbortSignal): Promise<PriceTable> {
  return authorizedRequest('/admin/price-rules', { parse: parsePriceTable, signal });
}

export function saveDayTypePrices(
  dayType: DayType,
  expectedVersion: string,
  bands: PriceBand[],
): Promise<PriceTable> {
  return authorizedRequest(`/admin/price-rules/${dayType}`, {
    method: 'PUT',
    body: { expectedVersion, bands },
    parse: parsePriceTable,
  });
}

/** The gaps listed by PRICE_TABLE_INCOMPLETE, or undefined for any other error. */
export function gapsOf(error: unknown): Gap[] | undefined {
  if (!(error instanceof ApiError) || error.code !== 'PRICE_TABLE_INCOMPLETE') {
    return undefined;
  }
  const { details } = error;
  if (!isRecord(details) || !Array.isArray(details.gaps)) {
    return [];
  }
  return details.gaps.filter(
    (entry): entry is Gap =>
      isRecord(entry) &&
      typeof entry.startMinute === 'number' &&
      typeof entry.endMinute === 'number',
  );
}
