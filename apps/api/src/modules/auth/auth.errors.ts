import { HttpStatus } from '@nestjs/common';
import type { ErrorDefinition } from '../../common/errors/error-definition';
import { ErrorCode } from '../../common/errors/error-code';

/** Errors of the /auth/* endpoints and of the password change. */
export const SessionErrors = {
  invalidCredentials: {
    status: HttpStatus.UNAUTHORIZED,
    code: ErrorCode.InvalidCredentials,
    message: 'Email or password is incorrect',
  },
  refreshTokenMissing: {
    status: HttpStatus.UNAUTHORIZED,
    code: ErrorCode.Unauthorized,
    message: 'Refresh token is missing or invalid',
  },
  refreshTokenExpired: {
    status: HttpStatus.UNAUTHORIZED,
    code: ErrorCode.Unauthorized,
    message: 'Refresh token has expired',
  },
  refreshTokenReused: {
    status: HttpStatus.UNAUTHORIZED,
    code: ErrorCode.RefreshTokenReused,
    message: 'Refresh token was already used; this session has been revoked',
  },
  originNotAllowed: {
    status: HttpStatus.FORBIDDEN,
    code: ErrorCode.OriginNotAllowed,
    message: 'Origin header is missing or not allowed',
  },
  currentPasswordIncorrect: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.CurrentPasswordIncorrect,
    message: 'Current password is incorrect',
  },
} as const satisfies Record<string, ErrorDefinition>;
