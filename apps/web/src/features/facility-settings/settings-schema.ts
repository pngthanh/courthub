import { z } from 'zod';
import { formatMinuteOfDay } from '@/lib/format';
import type { FacilitySettings, NumericSetting, SettingsValues } from './settings-api';

/**
 * Limits of the facility settings, the same as the API's (BR-33,
 * apps/api/src/modules/facility-settings/settings-rules.ts) and the database CHECKs.
 */
export const LIMITS: Readonly<Record<NumericSetting, { min: number; max: number; step: number }>> =
  {
    openMinute: { min: 0, max: 1410, step: 30 },
    closeMinute: { min: 30, max: 1440, step: 30 },
    minDurationMinutes: { min: 30, max: 360, step: 30 },
    maxDurationMinutes: { min: 30, max: 360, step: 30 },
    minLeadMinutes: { min: 0, max: 1440, step: 1 },
    maxAdvanceDays: { min: 1, max: 60, step: 1 },
    maxPendingPerCustomer: { min: 1, max: 5, step: 1 },
    depositPercent: { min: 10, max: 100, step: 1 },
    holdMinutes: { min: 5, max: 30, step: 1 },
    cancelCutoffHours: { min: 0, max: 168, step: 1 },
    earlyCheckInMinutes: { min: 0, max: 60, step: 1 },
    noShowGraceMinutes: { min: 0, max: 60, step: 1 },
  };

export const FACILITY_PHONE_PATTERN = /^(?=(?:\D*\d){6})[0-9+().\s-]{6,20}$/;

/** "90" → "1 giờ 30 phút". */
export function durationLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} phút`;
  return rest === 0 ? `${hours} giờ` : `${hours} giờ ${rest} phút`;
}

function optionsOf(setting: NumericSetting, label: (minute: number) => string) {
  const { min, max, step } = LIMITS[setting];
  const options: { value: string; label: string }[] = [];
  for (let minute = min; minute <= max; minute += step) {
    options.push({ value: String(minute), label: label(minute) });
  }
  return options;
}

export const OPEN_OPTIONS = optionsOf('openMinute', formatMinuteOfDay);
export const CLOSE_OPTIONS = optionsOf('closeMinute', (minute) =>
  minute === 1440 ? '24:00 (nửa đêm)' : formatMinuteOfDay(minute),
);
export const DURATION_OPTIONS = optionsOf('minDurationMinutes', durationLabel);

function whole(setting: NumericSetting, label: string, unit: string) {
  const { min, max } = LIMITS[setting];
  const suffix = unit === '' || unit === '%' ? unit : ` ${unit}`;
  const range = `${label} từ ${min} đến ${max}${suffix}.`;
  return z
    .string()
    .trim()
    .min(1, `Vui lòng nhập ${label.toLowerCase()}.`)
    .regex(/^\d+$/, `${label} phải là số nguyên.`)
    .transform(Number)
    .pipe(z.number().min(min, range).max(max, range));
}

function text(label: string, max: number) {
  return z
    .string()
    .transform((value) => value.normalize('NFC').trim().replace(/\s+/g, ' '))
    .pipe(
      z
        .string()
        .min(1, `Vui lòng nhập ${label.toLowerCase()}.`)
        .max(max, `${label} tối đa ${max} ký tự.`),
    );
}

export const settingsSchema = z
  .object({
    name: text('Tên cơ sở', 100),
    address: text('Địa chỉ', 255),
    phone: z
      .string()
      .trim()
      .regex(
        FACILITY_PHONE_PATTERN,
        'Số điện thoại gồm ít nhất 6 chữ số; chỉ dùng chữ số, khoảng trắng và + . ( ) -.',
      ),
    openMinute: whole('openMinute', 'Giờ mở cửa', 'phút'),
    closeMinute: whole('closeMinute', 'Giờ đóng cửa', 'phút'),
    minDurationMinutes: whole('minDurationMinutes', 'Thời lượng tối thiểu', 'phút'),
    maxDurationMinutes: whole('maxDurationMinutes', 'Thời lượng tối đa', 'phút'),
    minLeadMinutes: whole('minLeadMinutes', 'Thời gian đặt trước tối thiểu', 'phút'),
    maxAdvanceDays: whole('maxAdvanceDays', 'Số ngày được đặt trước', 'ngày'),
    maxPendingPerCustomer: whole('maxPendingPerCustomer', 'Số lịch chờ cọc mỗi khách', ''),
    depositPercent: whole('depositPercent', 'Tỷ lệ đặt cọc', '%'),
    holdMinutes: whole('holdMinutes', 'Thời gian giữ chỗ', 'phút'),
    cancelCutoffHours: whole('cancelCutoffHours', 'Hạn tự hủy', 'giờ'),
    earlyCheckInMinutes: whole('earlyCheckInMinutes', 'Thời gian nhận sân sớm', 'phút'),
    noShowGraceMinutes: whole('noShowGraceMinutes', 'Thời gian chờ khách đến', 'phút'),
  })
  .superRefine((values, context) => {
    if (values.openMinute >= values.closeMinute) {
      context.addIssue({
        code: 'custom',
        path: ['closeMinute'],
        message: 'Giờ đóng cửa phải sau giờ mở cửa.',
      });
    } else if (values.closeMinute - values.openMinute < values.minDurationMinutes) {
      context.addIssue({
        code: 'custom',
        path: ['closeMinute'],
        message: 'Thời gian mở cửa phải dài ít nhất bằng thời lượng đặt tối thiểu.',
      });
    }
    if (values.minDurationMinutes > values.maxDurationMinutes) {
      context.addIssue({
        code: 'custom',
        path: ['maxDurationMinutes'],
        message: 'Thời lượng tối đa không được nhỏ hơn thời lượng tối thiểu.',
      });
    }
  });

export type SettingsFormValues = z.input<typeof settingsSchema>;
export type SettingsOutput = z.output<typeof settingsSchema>;

/** Form values (strings) of loaded settings. */
export function toFormValues(settings: FacilitySettings): SettingsFormValues {
  return {
    name: settings.name,
    address: settings.address,
    phone: settings.phone,
    openMinute: String(settings.openMinute),
    closeMinute: String(settings.closeMinute),
    minDurationMinutes: String(settings.minDurationMinutes),
    maxDurationMinutes: String(settings.maxDurationMinutes),
    minLeadMinutes: String(settings.minLeadMinutes),
    maxAdvanceDays: String(settings.maxAdvanceDays),
    maxPendingPerCustomer: String(settings.maxPendingPerCustomer),
    depositPercent: String(settings.depositPercent),
    holdMinutes: String(settings.holdMinutes),
    cancelCutoffHours: String(settings.cancelCutoffHours),
    earlyCheckInMinutes: String(settings.earlyCheckInMinutes),
    noShowGraceMinutes: String(settings.noShowGraceMinutes),
  };
}

/** The fields that differ from the loaded settings: a PATCH sends only these. */
export function changedValues(
  loaded: SettingsValues,
  next: SettingsOutput,
): Partial<SettingsValues> {
  return Object.fromEntries(
    (Object.keys(next) as (keyof SettingsOutput)[])
      .filter((key) => next[key] !== loaded[key])
      .map((key) => [key, next[key]]),
  );
}
