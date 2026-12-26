import { z } from 'zod';
import { normalizeText } from '@/features/courts/court-schema';
import { isCalendarDate, vietnamInstant } from '@/lib/vietnam-time';
import type { NewMaintenance } from './maintenance-api';

export const REASON_MAX = 255;
/** The API's limit for one window. */
export const MAINTENANCE_MAX_DAYS = 31;

const date = z.string().refine(isCalendarDate, 'Vui lòng chọn ngày hợp lệ.');
const minute = z
  .string()
  .regex(/^\d+$/, 'Vui lòng chọn giờ.')
  .transform(Number)
  .pipe(z.number().int().min(0).max(1440));

export const maintenanceSchema = z
  .object({
    courtId: z.string().min(1, 'Vui lòng chọn sân.'),
    startDate: date,
    startMinute: minute,
    endDate: date,
    endMinute: minute,
    reason: z
      .string()
      .transform(normalizeText)
      .pipe(
        z
          .string()
          .min(1, 'Vui lòng nhập lý do bảo trì.')
          .max(REASON_MAX, `Lý do tối đa ${REASON_MAX} ký tự.`),
      ),
  })
  .superRefine((values, context) => {
    const start = Date.parse(vietnamInstant(values.startDate, values.startMinute));
    const end = Date.parse(vietnamInstant(values.endDate, values.endMinute));
    if (Number.isNaN(start) || Number.isNaN(end)) {
      return;
    }
    if (end <= start) {
      context.addIssue({
        code: 'custom',
        path: ['endMinute'],
        message: 'Giờ kết thúc phải sau giờ bắt đầu.',
      });
    } else if (end - start > MAINTENANCE_MAX_DAYS * 24 * 60 * 60 * 1000) {
      context.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: `Một lần bảo trì kéo dài tối đa ${MAINTENANCE_MAX_DAYS} ngày.`,
      });
    }
  });

export type MaintenanceFormValues = z.input<typeof maintenanceSchema>;
export type MaintenanceFormOutput = z.output<typeof maintenanceSchema>;

export function toNewMaintenance(values: MaintenanceFormOutput): NewMaintenance {
  return {
    courtId: values.courtId,
    startAt: vietnamInstant(values.startDate, values.startMinute),
    endAt: vietnamInstant(values.endDate, values.endMinute),
    reason: values.reason,
  };
}
