import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Public } from '../../../common/auth/public.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { Role, UserStatus } from '../../../generated/prisma/enums';
import type { UserAuthState } from '../../users/user-profile';
import type { UsersService } from '../../users/users.service';
import type { AccessTokenClaims, AccessTokenService } from '../access-token.service';
import { JwtAuthGuard, readBearerToken } from './jwt-auth.guard';

const USER_ID = '6f1c2a7e-0d6b-4c55-9a64-0b1f3f0a2b11';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl';

class Probe {
  @Public()
  open(): void {
    // decorated stub
  }

  closed(): void {
    // no decorator: protected
  }
}

function account(overrides: Partial<UserAuthState> = {}): UserAuthState {
  return {
    id: USER_ID,
    email: 'an@example.com',
    fullName: 'An',
    phone: '0912345678',
    role: Role.CUSTOMER,
    createdAt: new Date('2027-01-01T00:00:00Z'),
    status: UserStatus.ACTIVE,
    tokenVersion: 3,
    ...overrides,
  };
}

interface Harness {
  guard: JwtAuthGuard;
  verify: jest.Mock<Promise<AccessTokenClaims | undefined>, [string]>;
  findAuthState: jest.Mock<Promise<UserAuthState | null>, [string]>;
}

function harness(claims: AccessTokenClaims | undefined, user: UserAuthState | null): Harness {
  const verify = jest
    .fn<Promise<AccessTokenClaims | undefined>, [string]>()
    .mockResolvedValue(claims);
  const findAuthState = jest.fn<Promise<UserAuthState | null>, [string]>().mockResolvedValue(user);
  const guard = new JwtAuthGuard(
    new Reflector(),
    { verify } as unknown as AccessTokenService,
    { findAuthState } as unknown as UsersService,
  );
  return { guard, verify, findAuthState };
}

function exchange(handler: keyof Probe, authorization?: string) {
  const request: { headers: Record<string, string>; user?: unknown } = {
    headers: authorization === undefined ? {} : { authorization },
  };
  const setHeader = jest.fn();
  const context = {
    getHandler: () => Probe.prototype[handler],
    getClass: () => Probe,
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ setHeader }) }),
  } as unknown as ExecutionContext;
  return { context, request, setHeader };
}

async function rejection(promise: Promise<unknown>): Promise<AppException> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppException) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the guard to refuse');
}

describe('readBearerToken', () => {
  it.each([
    [`Bearer ${JWT}`, JWT],
    [`bearer ${JWT}`, JWT],
    [`  Bearer ${JWT}  `, JWT],
    [undefined, undefined],
    ['Basic dXNlcjpwYXNz', undefined],
    ['Bearer', undefined],
    ['Bearer not-a-jwt', undefined],
    [`Bearer ${JWT} extra`, undefined],
    [`Bearer ${'a'.repeat(3000)}.b.c`, undefined],
  ])('reads %j', (header, expected) => {
    expect(readBearerToken(header)).toBe(expected);
  });
});

describe('JwtAuthGuard', () => {
  it('lets @Public() routes through without looking at the token', async () => {
    const { guard, verify } = harness(undefined, null);
    await expect(guard.canActivate(exchange('open').context)).resolves.toBe(true);
    expect(verify).not.toHaveBeenCalled();
  });

  it('accepts a valid token of an active user and attaches the user read from the database', async () => {
    const { guard, findAuthState } = harness(
      { sub: USER_ID, ver: 3 },
      account({ role: Role.STAFF }),
    );
    const { context, request } = exchange('closed', `Bearer ${JWT}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(findAuthState).toHaveBeenCalledWith(USER_ID);
    expect(request.user).toEqual({
      id: USER_ID,
      email: 'an@example.com',
      fullName: 'An',
      phone: '0912345678',
      role: Role.STAFF,
      createdAt: new Date('2027-01-01T00:00:00Z'),
    });
  });

  it('answers 401 with WWW-Authenticate when the header is missing', async () => {
    const { guard } = harness(undefined, null);
    const { context, setHeader } = exchange('closed');
    const error = await rejection(guard.canActivate(context));
    expect([error.getStatus(), error.code, error.message]).toEqual([
      401,
      'UNAUTHORIZED',
      'Authentication is required',
    ]);
    expect(setHeader).toHaveBeenCalledWith('WWW-Authenticate', 'Bearer realm="courthub"');
  });

  it('answers 401 for a token that does not verify', async () => {
    const { guard, findAuthState } = harness(undefined, account());
    const { context, setHeader } = exchange('closed', `Bearer ${JWT}`);
    const error = await rejection(guard.canActivate(context));
    expect([error.getStatus(), error.message]).toEqual([401, 'Access token is invalid or expired']);
    expect(setHeader).toHaveBeenCalledWith(
      'WWW-Authenticate',
      'Bearer realm="courthub", error="invalid_token"',
    );
    expect(findAuthState).not.toHaveBeenCalled();
  });

  it.each([
    ['a deleted account', null, 401, 'UNAUTHORIZED'],
    ['a locked account', account({ status: UserStatus.LOCKED }), 403, 'ACCOUNT_LOCKED'],
    ['an older token version', account({ tokenVersion: 4 }), 401, 'TOKEN_REVOKED'],
  ])('refuses %s', async (_label, user, status, code) => {
    const { guard } = harness({ sub: USER_ID, ver: 3 }, user);
    const { context, request } = exchange('closed', `Bearer ${JWT}`);
    const error = await rejection(guard.canActivate(context));
    expect([error.getStatus(), error.code]).toEqual([status, code]);
    expect(request.user).toBeUndefined();
  });

  it('checks the lock before the token version', async () => {
    const { guard } = harness(
      { sub: USER_ID, ver: 3 },
      account({ status: UserStatus.LOCKED, tokenVersion: 4 }),
    );
    const error = await rejection(guard.canActivate(exchange('closed', `Bearer ${JWT}`).context));
    expect(error.code).toBe('ACCOUNT_LOCKED');
  });
});
