import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from '../errors/app.exception';
import { Role } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from './authenticated-user';
import { Roles } from './roles.decorator';
import { RolesGuard } from './roles.guard';

class Probe {
  @Roles(Role.ADMIN)
  adminOnly(): void {
    // decorated stub
  }

  @Roles(Role.STAFF, Role.ADMIN)
  staffArea(): void {
    // decorated stub
  }

  open(): void {
    // no @Roles
  }
}

function contextFor(handler: keyof Probe, user?: Partial<AuthenticatedUser>): ExecutionContext {
  return {
    getHandler: () => Probe.prototype[handler],
    getClass: () => Probe,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

function rejection(run: () => unknown): AppException {
  try {
    run();
  } catch (error) {
    if (error instanceof AppException) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the guard to refuse');
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('lets any signed-in user through a route without @Roles', () => {
    expect(guard.canActivate(contextFor('open', { role: Role.CUSTOMER }))).toBe(true);
  });

  it.each([
    ['adminOnly', Role.ADMIN, true],
    ['adminOnly', Role.STAFF, false],
    ['adminOnly', Role.CUSTOMER, false],
    ['staffArea', Role.STAFF, true],
    ['staffArea', Role.ADMIN, true],
    ['staffArea', Role.CUSTOMER, false],
  ] as const)('%s as %s allowed: %s', (handler, role, allowed) => {
    const run = () => guard.canActivate(contextFor(handler, { role }));
    if (allowed) {
      expect(run()).toBe(true);
    } else {
      const error = rejection(run);
      expect([error.getStatus(), error.code]).toEqual([403, 'FORBIDDEN']);
    }
  });

  it('refuses with 401 when a @Roles route has no authenticated user', () => {
    const error = rejection(() => guard.canActivate(contextFor('adminOnly')));
    expect([error.getStatus(), error.code]).toEqual([401, 'UNAUTHORIZED']);
  });
});
