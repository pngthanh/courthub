import { HttpException, type HttpStatus } from '@nestjs/common';
import type { ErrorCode } from './error-code';

/**
 * The exception business code throws when it wants a specific error code in the response,
 * for example `throw new AppException(ErrorCode.NotFound, 'Court not found', HttpStatus.NOT_FOUND)`.
 *
 * `message` is written in English for developers and logs; the web app shows a Vietnamese
 * message chosen from `code`. `details` carries structured data (field errors, conflicting ids).
 */
export class AppException extends HttpException {
  constructor(
    readonly code: ErrorCode,
    message: string,
    status: HttpStatus,
    readonly details?: unknown,
  ) {
    super({ code, message, details }, status);
  }
}
