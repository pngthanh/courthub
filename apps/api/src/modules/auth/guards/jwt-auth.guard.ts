import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { AuthErrors } from '../../../common/auth/auth-errors';
import { IS_PUBLIC_KEY } from '../../../common/auth/public.decorator';
import { toException } from '../../../common/errors/error-definition';
import { UserStatus } from '../../../generated/prisma/enums';
import { toAuthenticatedUser } from '../../users/user-profile';
import { UsersService } from '../../users/users.service';
import { AccessTokenService } from '../access-token.service';

/** Longer headers are refused before any signature work. Our tokens are about 200 characters. */
const MAX_AUTHORIZATION_LENGTH = 2048;
const BEARER_PATTERN = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i;

/** The token of an `Authorization: Bearer <jwt>` header, or undefined for anything else. */
export function readBearerToken(header: string | undefined): string | undefined {
  if (header === undefined || header.length > MAX_AUTHORIZATION_LENGTH) {
    return undefined;
  }
  return BEARER_PATTERN.exec(header.trim())?.[1];
}

/**
 * Global guard: every route needs a valid access token unless it is marked @Public(). Forgetting
 * a decorator therefore closes an endpoint instead of opening it.
 *
 * Section 12 of the design, step by step: verify signature and expiry, read the user by id,
 * then reject a missing user (401), a locked account (403 ACCOUNT_LOCKED) and a token issued for
 * an older token_version (401 TOKEN_REVOKED). The user read here, with its current role, is what
 * RolesGuard and the controllers see.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessTokens: AccessTokenService,
    private readonly users: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic === true) {
      return true;
    }

    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const token = readBearerToken(request.headers.authorization);
    if (token === undefined) {
      // RFC 6750: a 401 for a bearer-protected resource names the scheme.
      response.setHeader('WWW-Authenticate', 'Bearer realm="courthub"');
      throw toException(AuthErrors.authenticationRequired);
    }
    const claims = await this.accessTokens.verify(token);
    if (claims === undefined) {
      response.setHeader('WWW-Authenticate', 'Bearer realm="courthub", error="invalid_token"');
      throw toException(AuthErrors.accessTokenInvalid);
    }

    const user = await this.users.findAuthState(claims.sub);
    if (user === null) {
      response.setHeader('WWW-Authenticate', 'Bearer realm="courthub", error="invalid_token"');
      throw toException(AuthErrors.accountNotFound);
    }
    if (user.status === UserStatus.LOCKED) {
      throw toException(AuthErrors.accountLocked);
    }
    if (user.tokenVersion !== claims.ver) {
      response.setHeader('WWW-Authenticate', 'Bearer realm="courthub", error="invalid_token"');
      throw toException(AuthErrors.tokenRevoked);
    }

    request.user = toAuthenticatedUser(user);
    return true;
  }
}
