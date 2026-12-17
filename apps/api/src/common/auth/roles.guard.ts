import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Role } from '../../generated/prisma/enums';
import { CommonErrors } from '../errors/common-errors';
import { toException } from '../errors/error-definition';
import { AuthErrors } from './auth-errors';
import { ROLES_KEY } from './roles.decorator';

/**
 * Global guard that runs after JwtAuthGuard. It compares the role read from the database for this
 * request with the roles allowed by @Roles(); the role written in the access token is never used.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (allowed === undefined) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest<Request>();
    if (user === undefined) {
      // @Roles on a @Public route: refuse rather than guess.
      throw toException(AuthErrors.authenticationRequired);
    }
    if (!allowed.includes(user.role)) {
      throw toException(CommonErrors.forbidden);
    }
    return true;
  }
}
