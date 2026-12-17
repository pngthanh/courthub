import { argon2id, hash } from 'argon2';
import request from 'supertest';
import { ErrorCode } from '../src/common/errors/error-code';
import { Role, TokenRevokeReason, UserStatus } from '../src/generated/prisma/enums';
import { hashRefreshToken } from '../src/modules/auth/refresh-token';
import {
  type AuthTestApp,
  authPost,
  clientIp,
  cookieHeader,
  createAuthTestApp,
  createUser,
  login,
  refresh,
  refreshCookieOf,
  signedInFrom,
  TEST_PASSWORD,
  uniqueAccount,
} from './support/auth-test-app';

/**
 * Authentication end to end: real HTTP, real PostgreSQL (a migrated run schema), real guards.
 * Test ids (T-AUTH-xx) refer to the test catalogue of the project design.
 */

let t: AuthTestApp;

beforeAll(async () => {
  t = await createAuthTestApp();
});

afterAll(async () => {
  await t.close();
});

function api() {
  return request(t.app.getHttpServer());
}

function errorCode(response: request.Response): unknown {
  return (response.body as { code?: unknown }).code;
}

async function tokenRow(token: string) {
  return t.prisma.refreshToken.findUniqueOrThrow({
    where: { tokenHash: hashRefreshToken(token) },
  });
}

/** Pretends a token was rotated `seconds` ago (the decision time is the database clock). */
async function rotatedSecondsAgo(token: string, seconds: number): Promise<void> {
  await t.prisma.$executeRaw`
    UPDATE refresh_tokens
    SET revoked_at = clock_timestamp() - make_interval(secs => ${seconds})
    WHERE token_hash = ${hashRefreshToken(token)}`;
}

function newRegistration(overrides: Record<string, unknown> = {}) {
  return {
    ...uniqueAccount('reg'),
    fullName: 'Nguyễn Văn An',
    password: TEST_PASSWORD,
    ...overrides,
  };
}

describe('POST /auth/register (T-AUTH-01)', () => {
  it('creates an active CUSTOMER, signs it in and stores only an Argon2id hash', async () => {
    const input = newRegistration({
      email: `  New.Customer.${Date.now()}@Example.COM `,
      fullName: '  Trần   Thị  Bé ',
    });
    const response = await authPost(t, 'register').send(input).expect(201);

    const body = response.body as Record<string, unknown> & { user: Record<string, unknown> };
    expect(body).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
    expect(body.user).toEqual({
      id: expect.any(String) as string,
      email: input.email.trim().toLowerCase(),
      fullName: 'Trần Thị Bé',
      phone: input.phone,
      role: Role.CUSTOMER,
      createdAt: expect.any(String) as string,
    });
    expect(refreshCookieOf(response)).toBeDefined();

    const stored = await t.prisma.user.findUniqueOrThrow({ where: { id: body.user.id as string } });
    expect(stored.status).toBe(UserStatus.ACTIVE);
    expect(stored.passwordHash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=4\$/);
    expect(stored.passwordHash).not.toContain(TEST_PASSWORD);
    expect(response.text).not.toMatch(/argon2|passwordHash|tokenVersion/);

    // The new session works right away.
    await api()
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${body.accessToken as string}`)
      .expect(200);
  });

  it('rejects a role (or any unknown field) with 400: nobody can register as staff or admin', async () => {
    for (const extra of [
      { role: Role.ADMIN },
      { status: UserStatus.ACTIVE },
      { tokenVersion: 5 },
    ]) {
      const input = newRegistration(extra);
      const response = await authPost(t, 'register').send(input).expect(400);
      expect(errorCode(response)).toBe(ErrorCode.ValidationError);
      expect(await t.prisma.user.count({ where: { email: input.email } })).toBe(0);
    }
  });

  it('answers 409 EMAIL_TAKEN (also with different letter case) and lists every taken field', async () => {
    const existing = await createUser(t.prisma);
    const response = await authPost(t, 'register')
      .send(newRegistration({ email: existing.email.toUpperCase(), phone: existing.phone }))
      .expect(409);
    expect(response.body).toMatchObject({
      code: ErrorCode.EmailTaken,
      details: { fields: ['email', 'phone'] },
    });
  });

  it('answers 409 PHONE_TAKEN when only the phone number is used', async () => {
    const existing = await createUser(t.prisma);
    const response = await authPost(t, 'register')
      .send(newRegistration({ phone: existing.phone }))
      .expect(409);
    expect(response.body).toMatchObject({
      code: ErrorCode.PhoneTaken,
      details: { fields: ['phone'] },
    });
  });

  it('creates one account when the same email is registered twice at the same moment', async () => {
    const input = newRegistration();
    const responses = await Promise.all([
      authPost(t, 'register').send(input),
      authPost(t, 'register').send({ ...input, phone: uniqueAccount().phone }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(responses.map(errorCode)).toContain(ErrorCode.EmailTaken);
    expect(await t.prisma.user.count({ where: { email: input.email } })).toBe(1);
  });

  it.each([
    ['a weak password', { password: 'onlyletters' }, 'password'],
    ['a short password', { password: 'Ab1' }, 'password'],
    ['an invalid phone number', { phone: '12345' }, 'phone'],
    ['an invalid email', { email: 'not-an-email' }, 'email'],
    ['a blank name', { fullName: '   ' }, 'fullName'],
  ])('rejects %s with VALIDATION_ERROR naming the field', async (_label, override, field) => {
    const response = await authPost(t, 'register').send(newRegistration(override)).expect(400);
    expect(errorCode(response)).toBe(ErrorCode.ValidationError);
    expect((response.body as { details: { field: string }[] }).details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
  });
});

describe('POST /auth/login (T-AUTH-02)', () => {
  it('returns a session and sets the refresh cookie with the agreed attributes', async () => {
    const user = await createUser(t.prisma);
    const response = await authPost(t, 'login')
      .send({ email: user.email, password: user.password })
      .expect(200);

    expect(response.body).toEqual({
      accessToken: expect.stringMatching(/^[\w-]+\.[\w-]+\.[\w-]+$/) as string,
      tokenType: 'Bearer',
      expiresIn: 900,
      user: {
        id: user.id,
        email: user.email,
        fullName: 'Test CUSTOMER',
        phone: user.phone,
        role: Role.CUSTOMER,
        createdAt: expect.any(String) as string,
      },
    });
    expect(response.text).not.toMatch(/argon2|passwordHash|tokenVersion|status/);
    expect(response.headers['cache-control']).toBe('no-store');

    const cookie = refreshCookieOf(response);
    expect(cookie?.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(cookie?.attributes).toMatchObject({
      httponly: '',
      samesite: 'Strict',
      path: '/api/v1/auth',
      'max-age': '604800',
    });
    // Secure is production-only; e2e tests run with NODE_ENV other than production.
    expect(cookie?.attributes).not.toHaveProperty('secure');

    // Only the hash is stored.
    const row = await tokenRow(cookie?.value ?? '');
    expect(row).toMatchObject({ userId: user.id, revokedAt: null, replacedById: null });
    expect(row.tokenHash).not.toBe(cookie?.value);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(7 * 24 * 3600 * 1000);
  });

  it('gives the same 401 for a wrong password and an unknown email', async () => {
    const user = await createUser(t.prisma);
    const wrongPassword = await authPost(t, 'login')
      .send({ email: user.email, password: 'Wrong-pass-1' })
      .expect(401);
    const unknownEmail = await authPost(t, 'login')
      .send({ email: 'nobody@example.com', password: 'Wrong-pass-1' })
      .expect(401);

    for (const response of [wrongPassword, unknownEmail]) {
      expect(response.body).toMatchObject({
        code: ErrorCode.InvalidCredentials,
        message: 'Email or password is incorrect',
      });
      expect(refreshCookieOf(response)).toBeUndefined();
    }
  });

  it('accepts the email in any letter case and with surrounding spaces', async () => {
    const user = await createUser(t.prisma);
    await authPost(t, 'login')
      .send({ email: `  ${user.email.toUpperCase()} `, password: user.password })
      .expect(200);
  });

  it('signs in accounts hashed the way the seed of M2 hashed the demo accounts, without rehash', async () => {
    const legacyHash = await hash('Demo-1234-abcdef', { type: argon2id });
    const user = await createUser(t.prisma, {
      password: 'Demo-1234-abcdef',
      passwordHash: legacyHash,
    });
    await login(t, user);
    const stored = await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.passwordHash).toBe(legacyHash);
  });

  it('upgrades a hash made with weaker parameters at the next successful login', async () => {
    const weakHash = await hash('Old-params-1', {
      type: argon2id,
      timeCost: 2,
      memoryCost: 19_456,
      parallelism: 1,
    });
    const user = await createUser(t.prisma, { password: 'Old-params-1', passwordHash: weakHash });
    await login(t, user);

    const stored = await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.passwordHash).not.toBe(weakHash);
    expect(stored.passwordHash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=4\$/);
    await login(t, user);
  });

  it('reports ACCOUNT_LOCKED only after the right password', async () => {
    const user = await createUser(t.prisma, { status: UserStatus.LOCKED });
    const wrong = await authPost(t, 'login')
      .send({ email: user.email, password: 'Wrong-pass-1' })
      .expect(401);
    expect(errorCode(wrong)).toBe(ErrorCode.InvalidCredentials);

    const right = await authPost(t, 'login')
      .send({ email: user.email, password: user.password })
      .expect(403);
    expect(errorCode(right)).toBe(ErrorCode.AccountLocked);
    expect(refreshCookieOf(right)).toBeUndefined();
  });
});

describe('POST /auth/refresh (T-AUTH-03, T-AUTH-04)', () => {
  it('rotates: new tokens, the old one is marked ROTATED and points to its replacement', async () => {
    const user = await createUser(t.prisma);
    const first = await login(t, user);
    const second = await refresh(t, first.refreshToken);

    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(second.userId).toBe(user.id);
    const [oldRow, newRow] = await Promise.all([
      tokenRow(first.refreshToken),
      tokenRow(second.refreshToken),
    ]);
    expect(oldRow).toMatchObject({
      revokedReason: TokenRevokeReason.ROTATED,
      replacedById: newRow.id,
    });
    expect(newRow).toMatchObject({ familyId: oldRow.familyId, revokedAt: null });

    await api().get('/api/v1/me').set('Authorization', `Bearer ${second.accessToken}`).expect(200);
  });

  it('within the 20 s grace, the rotated token gets a sibling instead of ending the session', async () => {
    const user = await createUser(t.prisma);
    const first = await login(t, user);
    const second = await refresh(t, first.refreshToken);
    await rotatedSecondsAgo(first.refreshToken, 15);

    const sibling = await refresh(t, first.refreshToken);
    const rows = await t.prisma.refreshToken.findMany({
      where: { familyId: (await tokenRow(first.refreshToken)).familyId },
    });
    expect(rows).toHaveLength(3);
    // Both later tokens stay valid.
    await refresh(t, second.refreshToken);
    await refresh(t, sibling.refreshToken);
  });

  it('after the grace, reusing a rotated token revokes the whole chain (REFRESH_TOKEN_REUSED)', async () => {
    const user = await createUser(t.prisma);
    const first = await login(t, user);
    const second = await refresh(t, first.refreshToken);
    await rotatedSecondsAgo(first.refreshToken, 21);

    const reuse = await authPost(t, 'refresh')
      .set('Cookie', cookieHeader(first.refreshToken))
      .expect(401);
    expect(reuse.body).toMatchObject({
      code: ErrorCode.RefreshTokenReused,
      message: 'Refresh token was already used; this session has been revoked',
    });
    // The dead cookie is deleted.
    expect(refreshCookieOf(reuse)).toMatchObject({
      value: '',
      attributes: { path: '/api/v1/auth' },
    });

    // The revocation was committed, and the newest token of the chain is dead too.
    expect(await tokenRow(second.refreshToken)).toMatchObject({
      revokedReason: TokenRevokeReason.REUSE_DETECTED,
    });
    const stolen = await authPost(t, 'refresh')
      .set('Cookie', cookieHeader(second.refreshToken))
      .expect(401);
    expect(errorCode(stolen)).toBe(ErrorCode.RefreshTokenReused);
  });

  it('leaves other sessions of the same user alone when one chain is revoked', async () => {
    const user = await createUser(t.prisma);
    const phone = await login(t, user);
    const laptop = await login(t, user);
    await refresh(t, phone.refreshToken);
    await rotatedSecondsAgo(phone.refreshToken, 60);
    await authPost(t, 'refresh').set('Cookie', cookieHeader(phone.refreshToken)).expect(401);

    await refresh(t, laptop.refreshToken);
  });

  it('T-AUTH-04: concurrent refreshes with the same token all succeed and keep one family', async () => {
    const user = await createUser(t.prisma);
    const session = await login(t, user);
    const ip = clientIp();

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        authPost(t, 'refresh', ip).set('Cookie', cookieHeader(session.refreshToken)),
      ),
    );
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200, 200]);

    const issued = responses.map((response) => signedInFrom(response).refreshToken);
    expect(new Set(issued).size).toBe(5);
    const family = (await tokenRow(session.refreshToken)).familyId;
    expect(
      await t.prisma.refreshToken.count({ where: { familyId: family, revokedAt: null } }),
    ).toBe(5);
    expect(
      await t.prisma.refreshToken.count({
        where: { familyId: family, revokedReason: TokenRevokeReason.REUSE_DETECTED },
      }),
    ).toBe(0);
  });

  it('rejects a missing, malformed, unknown or expired token with 401 and deletes the cookie', async () => {
    const user = await createUser(t.prisma);
    const expired = await login(t, user);
    await t.prisma.refreshToken.update({
      where: { tokenHash: hashRefreshToken(expired.refreshToken) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const cases: [string | undefined, string][] = [
      [undefined, 'Refresh token is missing or invalid'],
      ['not-a-token', 'Refresh token is missing or invalid'],
      ['A'.repeat(43), 'Refresh token is missing or invalid'],
      [expired.refreshToken, 'Refresh token has expired'],
    ];
    for (const [token, message] of cases) {
      const call = authPost(t, 'refresh');
      const response = await (
        token === undefined ? call : call.set('Cookie', cookieHeader(token))
      ).expect(401);
      expect(response.body).toMatchObject({ code: ErrorCode.Unauthorized, message });
      expect(refreshCookieOf(response)?.value).toBe('');
    }
  });

  it('issues the new access token for the current role', async () => {
    const user = await createUser(t.prisma, { role: Role.STAFF });
    const session = await login(t, user);
    await t.prisma.user.update({
      where: { id: user.id },
      data: { role: Role.ADMIN, tokenVersion: { increment: 1 } },
    });
    const response = await authPost(t, 'refresh')
      .set('Cookie', cookieHeader(session.refreshToken))
      .expect(200);
    expect(response.body).toMatchObject({ user: { role: Role.ADMIN } });
  });
});

describe('POST /auth/logout (T-AUTH-03)', () => {
  it('revokes this session only, deletes the cookie, and the old token cannot be used again', async () => {
    const user = await createUser(t.prisma);
    const browser = await login(t, user);
    const otherDevice = await login(t, user);

    const response = await authPost(t, 'logout')
      .set('Cookie', cookieHeader(browser.refreshToken))
      .expect(204);
    expect(response.text).toBe('');
    expect(refreshCookieOf(response)).toMatchObject({
      value: '',
      attributes: { path: '/api/v1/auth' },
    });
    expect(await tokenRow(browser.refreshToken)).toMatchObject({
      revokedReason: TokenRevokeReason.LOGOUT,
    });

    const reuse = await authPost(t, 'refresh')
      .set('Cookie', cookieHeader(browser.refreshToken))
      .expect(401);
    expect(errorCode(reuse)).toBe(ErrorCode.RefreshTokenReused);
    await refresh(t, otherDevice.refreshToken);
  });

  it('also revokes grace siblings issued from the same sign-in', async () => {
    const user = await createUser(t.prisma);
    const first = await login(t, user);
    const second = await refresh(t, first.refreshToken);
    const sibling = await refresh(t, first.refreshToken);

    await authPost(t, 'logout').set('Cookie', cookieHeader(second.refreshToken)).expect(204);
    await authPost(t, 'refresh').set('Cookie', cookieHeader(sibling.refreshToken)).expect(401);
  });

  it('answers 204 without a cookie or with an unknown token', async () => {
    await authPost(t, 'logout').expect(204);
    await authPost(t, 'logout')
      .set('Cookie', cookieHeader('B'.repeat(43)))
      .expect(204);
  });
});

describe('session events (T-AUTH-05, T-AUTH-06)', () => {
  /** What locking an account does (FR-05). The admin endpoint for it comes with M4. */
  async function lockAccount(userId: string): Promise<void> {
    await t.prisma.$transaction([
      t.prisma.user.update({
        where: { id: userId },
        data: { status: UserStatus.LOCKED, tokenVersion: { increment: 1 } },
      }),
      t.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: TokenRevokeReason.ACCOUNT_LOCKED },
      }),
    ]);
  }

  it('T-AUTH-05: after a lock the old access token and the refresh token are refused at once', async () => {
    const user = await createUser(t.prisma);
    const session = await login(t, user);
    await lockAccount(user.id);

    const me = await api()
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .expect(403);
    expect(errorCode(me)).toBe(ErrorCode.AccountLocked);

    const renewed = await authPost(t, 'refresh')
      .set('Cookie', cookieHeader(session.refreshToken))
      .expect(403);
    expect(errorCode(renewed)).toBe(ErrorCode.AccountLocked);
    expect(refreshCookieOf(renewed)?.value).toBe('');
  });

  it('T-AUTH-06: after a role change the old access token gets TOKEN_REVOKED; refresh gives the new role', async () => {
    const user = await createUser(t.prisma, { role: Role.STAFF });
    const session = await login(t, user);
    await t.prisma.user.update({
      where: { id: user.id },
      data: { role: Role.CUSTOMER, tokenVersion: { increment: 1 } },
    });

    const stale = await api()
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .expect(401);
    expect(stale.body).toMatchObject({ code: ErrorCode.TokenRevoked });
    expect(stale.headers['www-authenticate']).toContain('error="invalid_token"');

    const renewed = await refresh(t, session.refreshToken);
    const me = await api()
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${renewed.accessToken}`)
      .expect(200);
    expect(me.body).toMatchObject({ role: Role.CUSTOMER });
  });
});

describe('Origin check on /auth/* (T-AUTH-07)', () => {
  const paths = ['register', 'login', 'refresh', 'logout'] as const;

  it.each(paths)('POST /auth/%s without Origin answers 403 ORIGIN_NOT_ALLOWED', async (path) => {
    const response = await api()
      .post(`/api/v1/auth/${path}`)
      .set('X-Forwarded-For', clientIp())
      .send({})
      .expect(403);
    expect(response.body).toMatchObject({
      code: ErrorCode.OriginNotAllowed,
      message: 'Origin header is missing or not allowed',
    });
  });

  it.each(['https://evil.example', 'http://localhost:3000.evil.example', 'null'])(
    'refuses Origin %s',
    async (origin) => {
      const response = await api()
        .post('/api/v1/auth/login')
        .set('Origin', origin)
        .set('X-Forwarded-For', clientIp())
        .send({ email: 'someone@example.com', password: 'x' })
        .expect(403);
      expect(errorCode(response)).toBe(ErrorCode.OriginNotAllowed);
    },
  );

  it('does not touch the session of a refresh request from another origin', async () => {
    const user = await createUser(t.prisma);
    const session = await login(t, user);
    const response = await api()
      .post('/api/v1/auth/refresh')
      .set('Origin', 'https://evil.example')
      .set('Cookie', cookieHeader(session.refreshToken))
      .expect(403);
    expect(refreshCookieOf(response)).toBeUndefined();
    await refresh(t, session.refreshToken);
  });
});

describe('rate limits (T-AUTH-08)', () => {
  it('answers the 6th login of a minute from one IP with 429 and Retry-After', async () => {
    const ip = clientIp();
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await authPost(t, 'login', ip)
        .send({ email: 'guess@example.com', password: 'Guess-123' })
        .expect(401);
    }
    const blocked = await authPost(t, 'login', ip)
      .send({ email: 'guess@example.com', password: 'Guess-123' })
      .expect(429);
    expect(blocked.body).toMatchObject({
      statusCode: 429,
      code: ErrorCode.RateLimited,
      message: 'Too many requests, please try again later',
    });
    expect((blocked.body as { requestId: unknown }).requestId).toBe(
      blocked.headers['x-request-id'],
    );
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    // Another IP is not affected.
    await authPost(t, 'login')
      .send({ email: 'guess@example.com', password: 'Guess-123' })
      .expect(401);
  });

  it('limits registration to 3 per minute per IP', async () => {
    const ip = clientIp();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await authPost(t, 'register', ip).send(newRegistration()).expect(201);
    }
    await authPost(t, 'register', ip).send(newRegistration()).expect(429);
  });

  it('ignores X-Forwarded-For from a proxy that is not trusted', async () => {
    // Supertest connects from 127.0.0.1, which TRUST_PROXY=loopback trusts; the left-most
    // untrusted address is used, so a forged extra hop does not reset the counter.
    const ip = clientIp();
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await authPost(t, 'login', `10.66.0.${attempt}, ${ip}`)
        .send({ email: 'guess@example.com', password: 'Guess-123' })
        .expect(401);
    }
    await authPost(t, 'login', `10.66.0.9, ${ip}`)
      .send({ email: 'guess@example.com', password: 'Guess-123' })
      .expect(429);
  });
});

describe('PATCH /me/password (T-AUTH-09)', () => {
  function changePassword(accessToken: string, body: object) {
    return api()
      .patch('/api/v1/me/password')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('X-Forwarded-For', clientIp())
      .send(body);
  }

  it('rejects a wrong current password with 422 and changes nothing', async () => {
    const user = await createUser(t.prisma);
    const session = await login(t, user);
    const response = await changePassword(session.accessToken, {
      currentPassword: 'Wrong-pass-1',
      newPassword: 'Moi-mat-khau-2',
    }).expect(422);
    expect(errorCode(response)).toBe(ErrorCode.CurrentPasswordIncorrect);
    await refresh(t, session.refreshToken);
    await login(t, user);
  });

  it('rejects a new password equal to the current one or too weak', async () => {
    const user = await createUser(t.prisma);
    const session = await login(t, user);
    for (const newPassword of [user.password, 'short1', 'no-digits-here']) {
      const response = await changePassword(session.accessToken, {
        currentPassword: user.password,
        newPassword,
      }).expect(400);
      expect(errorCode(response)).toBe(ErrorCode.ValidationError);
    }
  });

  it('signs out every other device, invalidates old access tokens and keeps this device signed in', async () => {
    const user = await createUser(t.prisma);
    const thisDevice = await login(t, user);
    const otherDevice = await login(t, user);

    const response = await changePassword(thisDevice.accessToken, {
      currentPassword: user.password,
      newPassword: 'Moi-mat-khau-2',
    }).expect(200);
    const renewed = signedInFrom(response);
    expect(response.headers['cache-control']).toBe('no-store');

    // Old access tokens (both devices) are refused; the new one works.
    for (const token of [thisDevice.accessToken, otherDevice.accessToken]) {
      const stale = await api()
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
      expect(errorCode(stale)).toBe(ErrorCode.TokenRevoked);
    }
    await api().get('/api/v1/me').set('Authorization', `Bearer ${renewed.accessToken}`).expect(200);

    // Every earlier refresh token is revoked; the new one rotates normally.
    expect(await tokenRow(otherDevice.refreshToken)).toMatchObject({
      revokedReason: TokenRevokeReason.PASSWORD_CHANGED,
    });
    await authPost(t, 'refresh').set('Cookie', cookieHeader(otherDevice.refreshToken)).expect(401);
    await refresh(t, renewed.refreshToken);

    // Only the new password signs in.
    await authPost(t, 'login').send({ email: user.email, password: user.password }).expect(401);
    await login(t, { email: user.email, password: 'Moi-mat-khau-2' });
  });

  it('does not deadlock or lose the revocation when refreshes run at the same time', async () => {
    const user = await createUser(t.prisma);
    const session = await login(t, user);
    const other = await login(t, user);

    const [change, ...refreshes] = await Promise.all([
      changePassword(session.accessToken, {
        currentPassword: user.password,
        newPassword: 'Moi-mat-khau-3',
      }),
      ...Array.from({ length: 4 }, () =>
        authPost(t, 'refresh').set('Cookie', cookieHeader(other.refreshToken)),
      ),
    ]);
    expect(change.status).toBe(200);
    for (const response of refreshes) {
      expect([200, 401]).toContain(response.status);
    }

    // Whatever order the database chose, only the session of the password change is alive.
    const active = await t.prisma.refreshToken.findMany({
      where: { userId: user.id, revokedAt: null },
    });
    expect(active.map((row) => row.tokenHash)).toEqual([
      hashRefreshToken(signedInFrom(change).refreshToken),
    ]);
  });

  it('needs an access token', async () => {
    await api()
      .patch('/api/v1/me/password')
      .send({ currentPassword: 'x', newPassword: 'Moi-mat-khau-2' })
      .expect(401);
  });
});

describe('security headers', () => {
  it('sends helmet headers and no HSTS outside production', async () => {
    const response = await api().get('/api/v1/health').expect(200);
    expect(response.headers).toMatchObject({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'SAMEORIGIN',
      'referrer-policy': 'no-referrer',
    });
    expect(response.headers['content-security-policy']).toContain("default-src 'self'");
    expect(response.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });
});
