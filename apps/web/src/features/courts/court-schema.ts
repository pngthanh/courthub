import { z } from 'zod';
import type { Court, CourtChanges, NewCourt } from './courts-api';

/** Limits of the API (CreateCourtDto, UpdateCourtDto). The API checks them again. */
export const COURT_CODE_MAX = 10;
export const COURT_NAME_MAX = 50;
export const COURT_DESCRIPTION_MAX = 500;
export const SORT_ORDER_MAX = 32_767;

const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]*$/;

/** Upper case, no surrounding spaces: the form shows the code as the API will store it. */
export function normalizeCourtCode(value: string): string {
  return value.normalize('NFC').trim().toUpperCase();
}

/** Spaces at both ends removed and runs of spaces folded into one, as the API stores names. */
export function normalizeText(value: string): string {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ');
}

const name = z
  .string()
  .transform(normalizeText)
  .pipe(
    z
      .string()
      .min(1, 'Vui lòng nhập tên sân.')
      .max(COURT_NAME_MAX, `Tên sân tối đa ${COURT_NAME_MAX} ký tự.`),
  );

const description = z
  .string()
  .transform((value) => value.normalize('NFC').trim())
  .pipe(z.string().max(COURT_DESCRIPTION_MAX, `Mô tả tối đa ${COURT_DESCRIPTION_MAX} ký tự.`));

const sortOrder = z
  .string()
  .trim()
  .min(1, 'Vui lòng nhập thứ tự hiển thị.')
  .regex(/^\d+$/, 'Thứ tự hiển thị là số nguyên không âm.')
  .transform(Number)
  .pipe(
    z
      .number()
      .int()
      .min(0)
      .max(SORT_ORDER_MAX, `Thứ tự hiển thị từ 0 đến ${SORT_ORDER_MAX.toLocaleString('vi-VN')}.`),
  );

export const newCourtSchema = z.object({
  code: z
    .string()
    .transform(normalizeCourtCode)
    .pipe(
      z
        .string()
        .min(1, 'Vui lòng nhập mã sân.')
        .max(COURT_CODE_MAX, `Mã sân tối đa ${COURT_CODE_MAX} ký tự.`)
        .regex(
          CODE_PATTERN,
          'Mã sân chỉ gồm chữ không dấu, chữ số và dấu gạch ngang, bắt đầu bằng chữ hoặc số.',
        ),
    ),
  name,
  description,
  sortOrder,
});

export const courtChangesSchema = z.object({ name, description, sortOrder });

export type NewCourtValues = z.input<typeof newCourtSchema>;
export type CourtFormValues = z.input<typeof courtChangesSchema>;
export type CourtFormOutput = z.output<typeof courtChangesSchema>;

export const EMPTY_COURT: NewCourtValues = { code: '', name: '', description: '', sortOrder: '' };

export function toNewCourt(values: z.output<typeof newCourtSchema>): NewCourt {
  return {
    code: values.code,
    name: values.name,
    sortOrder: values.sortOrder,
    ...(values.description === '' ? {} : { description: values.description }),
  };
}

export function toCourtFormValues(court: Court): CourtFormValues {
  return {
    name: court.name,
    description: court.description ?? '',
    sortOrder: String(court.sortOrder),
  };
}

/** Whether two versions of a court have the same values in the form (the status may differ). */
export function sameCourtInfo(left: Court, right: Court): boolean {
  return (
    left.name === right.name &&
    left.description === right.description &&
    left.sortOrder === right.sortOrder
  );
}

/** Only what changed, with the version the form was loaded from. An empty description clears it. */
export function courtChanges(court: Court, values: CourtFormOutput): CourtChanges {
  const changes: CourtChanges = { expectedUpdatedAt: court.updatedAt };
  if (values.name !== court.name) {
    changes.name = values.name;
  }
  const nextDescription = values.description === '' ? null : values.description;
  if (nextDescription !== court.description) {
    changes.description = nextDescription;
  }
  if (values.sortOrder !== court.sortOrder) {
    changes.sortOrder = values.sortOrder;
  }
  return changes;
}
