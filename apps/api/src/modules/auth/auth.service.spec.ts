import { Logger } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { Role, TokenRevokeReason, UserStatus } from '../../generated/prisma/enums';
import type { PrismaService } from '../../prisma/prisma.service';
import type { UserCredentials, UsersService } from '../users/users.service';
import type { AccessTokenService } from './access-token.service';
import { AuthService } from './auth.service';
import { generateRefreshToken } from './refresh-token';
import type { LockedRefreshToken } from './refresh-token.repository';

/**
 * AuthService with its collaborators replaced by mocks. The database behaviour (locks, rotation
 * under concurrency) is covered by test/auth.e2e-spec.ts; these tests pin down the decisions
 * taken before and after the transaction.
 */

const NOW = new Date('2027-01-05T10:00:00.000Z');
const USER_ID = '6f1c2a7e-0d6b-4c55-9a64-0b1f3f0a2b11';
const CLIENT = { userAgent: 'jest', ip: '198.51.100.7' };

function account(overrides: Partial<UserCredentials> = {}): UserCredentials {
  return {
    id: USER_ID,
    email: 'an@example.com',
    fullName: 'An',
    phone: '0912345678',
    role: Role.CUSTOMER,
    createdAt: NOW,
    status: UserStatus.ACTIVE,
    tokenVersion: 0,
    passwordHash: '$argon2id$stored',
    ...overrides,
  };
}

function lockedToken(overrides: Partial<LockedRefreshToken> = {}): LockedRefreshToken {
  return {
    id: 'token-1',
    userId: USER_ID,
    familyId: 'family-1',
    expiresAt: new Date(NOW.getTime() + 3600_000),
    revokedAt: null,
    revokedReason: null,
    ...overrides,
  };
}

function setup() {
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(0),
    $queryRaw: jest.fn().mockResolvedValue([{ now: NOW }]),
  };
  const transactions = { committed: 0 };
  const prisma = {
    $transaction: jest.fn(async (work: (client: typeof tx) => Promise<unknown>) => {
      const result = await work(tx);
      transactions.committed += 1;
      return result;
    }),
  };
  const users = {
    findTakenFields: jest.fn().mockResolvedValue({ email: false, phone: false }),
    createCustomer: jest.fn(),
    findCredentialsByEmail: jest.fn(),
    findPasswordHash: jest.fn(),
    lockForSession: jest.fn(),
    replacePasswordHashIfUnchanged: jest.fn().mockResolvedValue(undefined),
    changePassword: jest.fn(),
  };
  const hasher = {
    hash: jest.fn().mockResolvedValue('$argon2id$new'),
    verify: jest.fn().mockResolvedValue(true),
    verifyDummy: jest.fn().mockResolvedValue(undefined),
    needsRehash: jest.fn().mockReturnValue(false),
  };
  const accessTokens = { sign: jest.fn().mockResolvedValue('signed.access.token') };
  const refreshTokens = {
    issue: jest
      .fn()
      .mockResolvedValue({ id: 'token-2', token: generateRefreshToken(), expiresAt: NOW }),
    findOwnerId: jest.fn().mockResolvedValue(USER_ID),
    lockByHash: jest.fn().mockResolvedValue(lockedToken()),
    isFamilyActive: jest.fn().mockResolvedValue(true),
    markRotated: jest.fn().mockResolvedValue(undefined),
    revokeFamily: jest.fn().mockResolvedValue(2),
    revokeAllForUser: jest.fn().mockResolvedValue(3),
  };
  const service = new AuthService(
    prisma as unknown as PrismaService,
    users as unknown as UsersService,
    hasher,
    accessTokens as unknown as AccessTokenService,
    refreshTokens,
  );
  return { service, prisma, users, hasher, accessTokens, refreshTokens, transactions };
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
  throw new Error('expected an AppException');
}

describe('AuthService', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('register', () => {
    const input = {
      email: 'an@example.com',
      phone: '0912345678',
      fullName: 'An',
      password: 'CauLong2027',
    };

    it('refuses a taken email before spending time on hashing', async () => {
      const { service, users, hasher, prisma } = setup();
      users.findTakenFields.mockResolvedValue({ email: true, phone: false });

      const error = await rejection(service.register(input, CLIENT));
      expect([error.getStatus(), error.code, error.details]).toEqual([
        409,
        'EMAIL_TAKEN',
        { fields: ['email'] },
      ]);
      expect(hasher.hash).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('stores the hash, never the password, and starts a new session family', async () => {
      const { service, users, refreshTokens } = setup();
      users.createCustomer.mockResolvedValue(account());

      const session = await service.register(input, CLIENT);
      expect(users.createCustomer).toHaveBeenCalledWith(
        expect.anything(),
        {
          email: input.email,
          phone: input.phone,
          fullName: input.fullName,
          passwordHash: '$argon2id$new',
        },
        NOW,
      );
      expect(refreshTokens.issue).toHaveBeenCalledWith(expect.anything(), {
        userId: USER_ID,
        familyId: undefined,
        client: CLIENT,
        now: NOW,
      });
      expect(session.body).toMatchObject({
        tokenType: 'Bearer',
        expiresIn: 900,
        user: { id: USER_ID },
      });
      expect(JSON.stringify(session.body)).not.toContain('argon2');
    });
  });

  describe('login', () => {
    it('spends a dummy verification on an unknown email and answers INVALID_CREDENTIALS', async () => {
      const { service, users, hasher, prisma } = setup();
      users.findCredentialsByEmail.mockResolvedValue(null);

      const error = await rejection(
        service.login({ email: 'x@example.com', password: 'p' }, CLIENT),
      );
      expect(error.code).toBe('INVALID_CREDENTIALS');
      expect(hasher.verifyDummy).toHaveBeenCalledWith('p');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('answers INVALID_CREDENTIALS for a wrong password, even on a locked account', async () => {
      const { service, users, hasher } = setup();
      users.findCredentialsByEmail.mockResolvedValue(account({ status: UserStatus.LOCKED }));
      hasher.verify.mockResolvedValue(false);

      const error = await rejection(
        service.login({ email: 'an@example.com', password: 'p' }, CLIENT),
      );
      expect(error.code).toBe('INVALID_CREDENTIALS');
    });

    it('answers ACCOUNT_LOCKED after the right password of a locked account', async () => {
      const { service, users, prisma } = setup();
      users.findCredentialsByEmail.mockResolvedValue(account({ status: UserStatus.LOCKED }));

      const error = await rejection(
        service.login({ email: 'an@example.com', password: 'p' }, CLIENT),
      );
      expect([error.getStatus(), error.code]).toEqual([403, 'ACCOUNT_LOCKED']);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('re-checks the account under the row lock before issuing a session', async () => {
      const { service, users, refreshTokens } = setup();
      users.findCredentialsByEmail.mockResolvedValue(account());
      users.lockForSession.mockResolvedValue({ ...account(), status: UserStatus.LOCKED });

      const error = await rejection(
        service.login({ email: 'an@example.com', password: 'p' }, CLIENT),
      );
      expect(error.code).toBe('ACCOUNT_LOCKED');
      expect(refreshTokens.issue).not.toHaveBeenCalled();
    });

    it('refuses a login if the password changed after verification', async () => {
      const { service, users, accessTokens, refreshTokens } = setup();
      users.findCredentialsByEmail.mockResolvedValue(account({ tokenVersion: 6 }));
      users.lockForSession.mockResolvedValue(account({ tokenVersion: 7 }));

      const error = await rejection(
        service.login({ email: 'an@example.com', password: 'p' }, CLIENT),
      );
      expect([error.getStatus(), error.code]).toEqual([401, 'INVALID_CREDENTIALS']);
      expect(refreshTokens.issue).not.toHaveBeenCalled();
      expect(accessTokens.sign).not.toHaveBeenCalled();
    });

    it('signs the access token for the verified version when it is still current', async () => {
      const { service, users, accessTokens } = setup();
      users.findCredentialsByEmail.mockResolvedValue(account({ tokenVersion: 7 }));
      users.lockForSession.mockResolvedValue(account({ tokenVersion: 7 }));

      await service.login({ email: 'an@example.com', password: 'p' }, CLIENT);
      expect(accessTokens.sign).toHaveBeenCalledWith({ sub: USER_ID, ver: 7 });
    });

    it('upgrades an outdated hash, and a failed upgrade does not fail the login', async () => {
      const { service, users, hasher } = setup();
      users.findCredentialsByEmail.mockResolvedValue(account());
      users.lockForSession.mockResolvedValue(account());
      hasher.needsRehash.mockReturnValue(true);
      users.replacePasswordHashIfUnchanged.mockRejectedValue(new Error('database hiccup'));

      await expect(
        service.login({ email: 'an@example.com', password: 'p' }, CLIENT),
      ).resolves.toBeDefined();
      expect(users.replacePasswordHashIfUnchanged).toHaveBeenCalledWith(
        USER_ID,
        '$argon2id$stored',
        '$argon2id$new',
      );
      expect(warn).toHaveBeenCalled();
    });
  });

  describe('refresh', () => {
    it.each([undefined, '', 'short', 'x'.repeat(43) + '!'])(
      'refuses a missing or malformed cookie (%j) without opening a transaction',
      async (cookie) => {
        const { service, prisma } = setup();
        const error = await rejection(service.refresh(cookie, CLIENT));
        expect([error.getStatus(), error.code]).toEqual([401, 'UNAUTHORIZED']);
        expect(prisma.$transaction).not.toHaveBeenCalled();
      },
    );

    it('rotates a valid token: new token in the same family, old one points to it', async () => {
      const { service, users, refreshTokens } = setup();
      users.lockForSession.mockResolvedValue(account());

      await service.refresh(generateRefreshToken(), CLIENT);
      expect(refreshTokens.issue).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ familyId: 'family-1' }),
      );
      expect(refreshTokens.markRotated).toHaveBeenCalledWith(
        expect.anything(),
        'token-1',
        'token-2',
        NOW,
      );
      // A valid token needs no family lookup.
      expect(refreshTokens.isFamilyActive).not.toHaveBeenCalled();
    });

    it('locks the user row before the token row', async () => {
      const { service, users, refreshTokens } = setup();
      const order: string[] = [];
      users.lockForSession.mockImplementation(() => {
        order.push('user');
        return Promise.resolve(account());
      });
      refreshTokens.lockByHash.mockImplementation(() => {
        order.push('token');
        return Promise.resolve(lockedToken());
      });

      await service.refresh(generateRefreshToken(), CLIENT);
      expect(order).toEqual(['user', 'token']);
    });

    it('commits the family revocation and only then reports REFRESH_TOKEN_REUSED', async () => {
      const { service, users, refreshTokens, transactions } = setup();
      users.lockForSession.mockResolvedValue(account());
      refreshTokens.lockByHash.mockResolvedValue(
        lockedToken({
          revokedAt: new Date(NOW.getTime() - 60_000),
          revokedReason: TokenRevokeReason.ROTATED,
        }),
      );
      const token = generateRefreshToken();

      const error = await rejection(service.refresh(token, CLIENT));
      expect([error.getStatus(), error.code]).toEqual([401, 'REFRESH_TOKEN_REUSED']);
      expect(refreshTokens.revokeFamily).toHaveBeenCalledWith(
        expect.anything(),
        'family-1',
        TokenRevokeReason.REUSE_DETECTED,
        NOW,
      );
      expect(transactions.committed).toBe(1);
      // The security log names the user and the family, never the token.
      expect(warn).toHaveBeenCalledWith(
        { userId: USER_ID, familyId: 'family-1', revokedTokens: 2 },
        expect.any(String),
      );
      expect(JSON.stringify(warn.mock.calls)).not.toContain(token);
    });

    it('reports ACCOUNT_LOCKED for a locked account instead of a reuse', async () => {
      const { service, users, refreshTokens } = setup();
      users.lockForSession.mockResolvedValue({ ...account(), status: UserStatus.LOCKED });
      refreshTokens.lockByHash.mockResolvedValue(
        lockedToken({ revokedAt: NOW, revokedReason: TokenRevokeReason.ACCOUNT_LOCKED }),
      );

      const error = await rejection(service.refresh(generateRefreshToken(), CLIENT));
      expect([error.getStatus(), error.code]).toEqual([403, 'ACCOUNT_LOCKED']);
      expect(refreshTokens.revokeFamily).not.toHaveBeenCalled();
    });

    it('refuses an unknown token', async () => {
      const { service, refreshTokens, users } = setup();
      refreshTokens.findOwnerId.mockResolvedValue(undefined);

      const error = await rejection(service.refresh(generateRefreshToken(), CLIENT));
      expect(error.message).toBe('Refresh token is missing or invalid');
      expect(users.lockForSession).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    it('does nothing for a malformed cookie', async () => {
      const { service, prisma } = setup();
      await service.logout('nope');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('revokes the family of the token with reason LOGOUT', async () => {
      const { service, users, refreshTokens } = setup();
      users.lockForSession.mockResolvedValue(account());
      await service.logout(generateRefreshToken());
      expect(refreshTokens.revokeFamily).toHaveBeenCalledWith(
        expect.anything(),
        'family-1',
        TokenRevokeReason.LOGOUT,
        NOW,
      );
    });
  });

  describe('changePassword', () => {
    it('answers 422 for a wrong current password, before hashing anything', async () => {
      const { service, users, hasher } = setup();
      users.findPasswordHash.mockResolvedValue('$argon2id$stored');
      hasher.verify.mockResolvedValue(false);

      const error = await rejection(
        service.changePassword(
          USER_ID,
          { currentPassword: 'wrong', newPassword: 'Moi-mat-khau-2' },
          CLIENT,
        ),
      );
      expect([error.getStatus(), error.code]).toEqual([422, 'CURRENT_PASSWORD_INCORRECT']);
      expect(hasher.hash).not.toHaveBeenCalled();
    });

    it('refuses a new password equal to the current one', async () => {
      const { service, users } = setup();
      users.findPasswordHash.mockResolvedValue('$argon2id$stored');

      const error = await rejection(
        service.changePassword(
          USER_ID,
          { currentPassword: 'Same-pass-1', newPassword: 'Same-pass-1' },
          CLIENT,
        ),
      );
      expect([error.getStatus(), error.code]).toEqual([400, 'VALIDATION_ERROR']);
      expect(error.details).toEqual([
        { field: 'newPassword', messages: ['newPassword must differ from the current password'] },
      ]);
    });

    it('stores the new hash, revokes every session and opens a new one for this device', async () => {
      const { service, users, refreshTokens, accessTokens } = setup();
      users.findPasswordHash.mockResolvedValue('$argon2id$stored');
      users.changePassword.mockResolvedValue({ ...account(), tokenVersion: 1 });

      const session = await service.changePassword(
        USER_ID,
        { currentPassword: 'Old-pass-1', newPassword: 'Moi-mat-khau-2' },
        CLIENT,
      );
      expect(users.changePassword).toHaveBeenCalledWith(
        expect.anything(),
        USER_ID,
        '$argon2id$stored',
        '$argon2id$new',
      );
      expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith(
        expect.anything(),
        USER_ID,
        TokenRevokeReason.PASSWORD_CHANGED,
        NOW,
      );
      expect(accessTokens.sign).toHaveBeenCalledWith({ sub: USER_ID, ver: 1 });
      expect(session.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });
  });
});
