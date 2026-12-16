import { applyDecorators } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { AuthErrors } from '../auth/auth-errors';
import { ACCESS_TOKEN_SECURITY } from './security-schemes';
import { ApiErrorResponses, type ErrorExample } from './api-error-response';

/**
 * Documents an endpoint that needs an access token: the bearer scheme and the errors every such
 * endpoint can return, plus the endpoint's own errors.
 */
export function ApiAuthenticated(...extra: ErrorExample[]): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiBearerAuth(ACCESS_TOKEN_SECURITY),
    ApiErrorResponses(
      { error: AuthErrors.authenticationRequired, summary: 'No Authorization header' },
      { error: AuthErrors.accessTokenInvalid, summary: 'Bad signature, wrong format or expired' },
      { error: AuthErrors.tokenRevoked, summary: 'Locked, role or password changed since issue' },
      { error: AuthErrors.accountLocked, summary: 'The account is locked' },
      ...extra,
    ),
  );
}
