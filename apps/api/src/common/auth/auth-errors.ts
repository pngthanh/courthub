import { HttpStatus } from '@nestjs/common';
import type { ErrorDefinition } from '../errors/error-definition';
import { ErrorCode } from '../errors/error-code';

/**
 * Errors of the per-request authentication check (JwtAuthGuard, RolesGuard), documented on every
 * protected endpoint. The web app reacts to any 401 by refreshing the session once.
 */
export const AuthErrors = {
  authenticationRequired: {
    status: HttpStatus.UNAUTHORIZED,
    code: ErrorCode.Unauthorized,
    message: 'Authentication is required',
  },
  accessTokenInvalid: {
    status: HttpStatus.UNAUTHORIZED,
    code: ErrorCode.Unauthorized,
    message: 'Access token is invalid or expired',
  },
  accountNotFound: {
    status: HttpStatus.UNAUTHORIZED,
    code: ErrorCode.Unauthorized,
    message: 'The account of this token no longer exists',
  },
  tokenRevoked: {
    status: HttpStatus.UNAUTHORIZED,
    code: ErrorCode.TokenRevoked,
    message: 'Access token was revoked; refresh the session',
  },
  accountLocked: {
    status: HttpStatus.FORBIDDEN,
    code: ErrorCode.AccountLocked,
    message: 'The account is locked',
  },
} as const satisfies Record<string, ErrorDefinition>;
