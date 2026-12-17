import { HttpStatus } from '@nestjs/common';
import type { ErrorDefinition } from './error-definition';
import { ErrorCode } from './error-code';

/** Errors shared by every module. Module-specific ones live next to their module. */
export const CommonErrors = {
  validationFailed: {
    status: HttpStatus.BAD_REQUEST,
    code: ErrorCode.ValidationError,
    message: 'Request validation failed',
  },
  forbidden: {
    status: HttpStatus.FORBIDDEN,
    code: ErrorCode.Forbidden,
    message: 'You do not have permission to perform this action',
  },
  rateLimited: {
    status: HttpStatus.TOO_MANY_REQUESTS,
    code: ErrorCode.RateLimited,
    message: 'Too many requests, please try again later',
  },
  /** A row stayed locked longer than lock_timeout, or a deadlock persisted (runInTransaction). */
  serviceBusy: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    code: ErrorCode.ServiceBusy,
    message: 'The resource is busy, please try again',
  },
} as const satisfies Record<string, ErrorDefinition>;
