import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError, ClientErrorCode } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { isRecord } from '@/lib/api/response-format';

const VALIDATION_ERROR = 'VALIDATION_ERROR';
const INVALID_FIELD_MESSAGE = 'Giá trị chưa hợp lệ.';

export interface ServerErrorOptions<T extends FieldValues> {
  setError: UseFormSetError<T>;
  /** The fields of the form; the API may name them in its error details. */
  fields: readonly Path<T>[];
  /** Error code → the field it concerns (e.g. CURRENT_PASSWORD_INCORRECT → currentPassword). */
  codeFields?: Partial<Record<string, Path<T>>>;
  /** Vietnamese text per error code, where the form can say more than the generic message. */
  codeMessages?: Partial<Record<string, string>>;
}

export interface ServerErrorResult<T extends FieldValues> {
  /** Message for the whole form (an Alert), when the error is not fully explained per field. */
  formMessage?: string;
  /** First field marked with an error: where the keyboard focus should go. */
  firstField?: Path<T>;
}

/**
 * Shows an API error on a form: errors that concern fields are written under those fields, and
 * the result says what to show for the whole form and which field should get the focus. (The
 * focus is moved by the caller once the form is enabled again: a field inside the disabled
 * fieldset of a running submit cannot take it.)
 *
 * The API's own `message` is English and meant for developers, so it is never shown: texts come
 * from the error code (error-messages.ts) or from `codeMessages`.
 */
export function applyServerErrors<T extends FieldValues>(
  error: unknown,
  options: ServerErrorOptions<T>,
): ServerErrorResult<T> {
  const apiError =
    error instanceof ApiError
      ? error
      : new ApiError(0, ClientErrorCode.UnknownError, 'Unexpected error');
  const message = options.codeMessages?.[apiError.code] ?? getErrorMessage(apiError.code);

  const codeField = options.codeFields?.[apiError.code];
  if (codeField !== undefined) {
    options.setError(codeField, { type: 'server', message });
    return { firstField: codeField };
  }

  const named = fieldsNamedIn(apiError.details).filter((field): field is Path<T> =>
    (options.fields as readonly string[]).includes(field),
  );
  for (const field of named) {
    options.setError(field, {
      type: 'server',
      message: fieldMessage(apiError.code, field, message),
    });
  }

  // A conflict is fully explained under its fields; anything else also gets the form message.
  return {
    formMessage: named.length > 0 && apiError.code !== VALIDATION_ERROR ? undefined : message,
    firstField: named[0],
  };
}

/**
 * EMAIL_TAKEN may list both email and phone: each field gets its own text (PHONE_TAKEN's text
 * for the phone field).
 */
function fieldMessage(code: string, field: string, fallback: string): string {
  if (code === VALIDATION_ERROR) {
    return INVALID_FIELD_MESSAGE;
  }
  if (code.endsWith('_TAKEN')) {
    return getErrorMessage(`${field.toUpperCase()}_TAKEN`);
  }
  return fallback;
}

/**
 * Field names in an API error: `details.fields` of a conflict (EMAIL_TAKEN, PHONE_TAKEN) or the
 * `field` entries of VALIDATION_ERROR.
 */
function fieldsNamedIn(details: unknown): string[] {
  if (Array.isArray(details)) {
    return details
      .map((entry) => (isRecord(entry) && typeof entry.field === 'string' ? entry.field : ''))
      .filter((field) => field !== '');
  }
  if (isRecord(details) && Array.isArray(details.fields)) {
    return details.fields.filter((field): field is string => typeof field === 'string');
  }
  return [];
}
