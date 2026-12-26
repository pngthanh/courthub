import {
  type ArgumentMetadata,
  HttpStatus,
  ValidationPipe,
  type ValidationError,
} from '@nestjs/common';
import { AppException } from '../errors/app.exception';
import { ErrorCode } from '../errors/error-code';

export interface FieldError {
  /** Dotted path of the invalid field, e.g. `customer.phone` or `items.0.quantity`. */
  field: string;
  messages: string[];
}

/** Flattens class-validator's nested error tree into a list the web app can map to form fields. */
export function flattenValidationErrors(errors: ValidationError[], parentPath = ''): FieldError[] {
  return errors.flatMap((error) => {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;
    const own: FieldError[] = error.constraints
      ? [{ field, messages: Object.values(error.constraints) }]
      : [];
    const nested = error.children?.length ? flattenValidationErrors(error.children, field) : [];
    return [...own, ...nested];
  });
}

function validationFailed(errors: FieldError[]): AppException {
  return new AppException(
    ErrorCode.ValidationError,
    'Request validation failed',
    HttpStatus.BAD_REQUEST,
    errors,
  );
}

/** Dotted paths of the texts that contain the NUL character (U+0000). */
function fieldsWithNul(value: unknown, path = ''): string[] {
  if (typeof value === 'string') {
    return value.includes('\u0000') ? [path] : [];
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  return Object.entries(value).flatMap(([key, child]) =>
    fieldsWithNul(child, path === '' ? key : `${path}.${key}`),
  );
}

/**
 * PostgreSQL cannot store NUL in a text column: without this check such a value passes every DTO
 * rule and fails inside the query, as a 500. It runs on the validated DTO, so the depth it walks
 * is that of the DTO, not of the raw request. Path parameters have their own pipes (404).
 */
class RequestValidationPipe extends ValidationPipe {
  override async transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    const validated: unknown = await super.transform(value, metadata);
    const fields =
      metadata.type === 'body' || metadata.type === 'query' ? fieldsWithNul(validated) : [];
    if (fields.length > 0) {
      throw validationFailed(
        fields.map((field) => ({
          field,
          messages: [`${field} must not contain the NUL character`],
        })),
      );
    }
    return validated;
  }
}

/**
 * Global validation for request bodies, query strings and route params.
 *
 * - whitelist + forbidNonWhitelisted: unknown fields are rejected instead of silently passed on,
 *   which protects against mass assignment.
 * - transform: payloads become instances of their DTO classes.
 * - Text with a NUL character is rejected, whatever the field.
 * - Errors use the common format with code VALIDATION_ERROR and one entry per invalid field.
 */
export function createValidationPipe(): ValidationPipe {
  return new RequestValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) =>
      validationFailed(flattenValidationErrors(errors)),
  });
}
