import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from './authenticated-user';

/**
 * Injects the signed-in user into a route handler: `me(@CurrentUser() user: AuthenticatedUser)`.
 * Only valid on routes protected by JwtAuthGuard; on a @Public() route it is a programming error.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const { user } = context.switchToHttp().getRequest<Request>();
    if (user === undefined) {
      throw new Error('@CurrentUser() used on a route that is not protected by JwtAuthGuard');
    }
    return user;
  },
);
