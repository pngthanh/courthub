import { HttpStatus, ValidationPipe, type ValidationError } from '@nestjs/common';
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

/**
 * Global validation for request bodies, query strings and route params.
 *
 * - whitelist + forbidNonWhitelisted: unknown fields are rejected instead of silently passed on,
 *   which protects against mass assignment.
 * - transform: payloads become instances of their DTO classes.
 * - Errors use the common format with code VALIDATION_ERROR and one entry per invalid field.
 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) =>
      new AppException(
        ErrorCode.ValidationError,
        'Request validation failed',
        HttpStatus.BAD_REQUEST,
        flattenValidationErrors(errors),
      ),
  });
}
