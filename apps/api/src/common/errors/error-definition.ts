import type { HttpStatus } from '@nestjs/common';
import { AppException } from './app.exception';
import type { ErrorCode } from './error-code';

/**
 * One error the API can return: status, code and the exact message. Code that throws the error
 * and the Swagger example that documents it use the same definition, so they cannot drift apart.
 */
export interface ErrorDefinition {
  status: HttpStatus;
  code: ErrorCode;
  message: string;
}

export function toException(error: ErrorDefinition, details?: unknown): AppException {
  return new AppException(error.code, error.message, error.status, details);
}
