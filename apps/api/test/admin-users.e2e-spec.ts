import request from 'supertest';
import { ErrorCode } from '../src/common/errors/error-code';
import { Role, TokenRevokeReason, UserStatus } from '../src/generated/prisma/enums';
import {
  type AuthTestApp,
  authPost,
  cookieHeader,
  createAuthTestApp,
  createUser,
  login,
  type SignedIn,
  type TestUser,
  uniqueAccount,
} from './support/auth-test-app';
import { waitForLockWaiters } from './support/locks';

/**
 * User management (API-42 to API-45) and the customer lookup (API-23) on the real application
 * and a migrated PostgreSQL schema: permissions, session effects of role and status changes,
 * the "at least one active Admin" rule under concurrency (T-AUTHZ-03).
 */

let t: AuthTestApp;
let admin: TestUser;
let adminSession: SignedIn;

beforeAll(async () => {
  t = await createAuthTestApp();
  admin = await createUser(t.prisma, { role: Role.ADMIN });
  adminSession = await login(t, admin);
});

afterAll(async () => {
  await t.close();
});

function api(method: 'get' | 'post' | 'patch', path: string, accessToken?: string) {
  const call = request(t.app.getHttpServer())[method](`/api/v1${path}`);
  return accessToken === undefined ? call : call.set('Authorization', `Bearer ${accessToken}`);
}

function body(response: request.Response): unknown {
  return response.body;
}

function code(response: request.Response): unknown {
  return (body(response) as { code?: unknown }).code;
}

async function stateOf(id: string) {
  return t.prisma.user.findUniqueOrThrow({
    where: { id },
    select: { role: true, status: true, tokenVersion: true },
  });
}

/** Makes `ids` the only active Admins: every other active Admin becomes STAFF. */
async function onlyActiveAdmins(...ids: string[]): Promise<void> {
  await t.prisma.user.updateMany({
    where: { role: Role.ADMIN, status: UserStatus.ACTIVE, id: { notIn: ids } },
    data: { role: Role.STAFF, tokenVersion: { increment: 1 } },
  });
}

async function activeAdminCount(): Promise<number> {
  return t.prisma.user.count({ where: { role: Role.ADMIN, status: UserStatus.ACTIVE } });
}

describe('permissions (T-AUTHZ-01 on the real endpoints)', () => {
  const sampleId = '6b3a2f1e-9d4c-4e8b-a1f2-3c4d5e6f7a8b';
  // Every row has three entries: with only two, Jest would pass its `done` callback instead.
  const endpoints: ['get' | 'post' | 'patch', string, object][] = [
    ['get', '/admin/users', {}],
    ['get', `/admin/users/${sampleId}`, {}],
    ['post', '/admin/users', {}],
    ['patch', `/admin/users/${sampleId}/role`, { role: Role.STAFF }],
    ['patch', `/admin/users/${sampleId}/status`, { status: UserStatus.LOCKED }],
  ];
  const tokens: Partial<Record<Role, string>> = {};

  beforeAll(async () => {
    for (const role of [Role.CUSTOMER, Role.STAFF]) {
      tokens[role] = (await login(t, await createUser(t.prisma, { role }))).accessToken;
    }
  });

  it.each(endpoints)(
    '%s %s: 401 without a token, 403 for customers and staff',
    async (method, path, payload) => {
      const anonymous = await api(method, path).send(payload).expect(401);
      expect(code(anonymous)).toBe(ErrorCode.Unauthorized);
      for (const role of [Role.CUSTOMER, Role.STAFF]) {
        const denied = await api(method, path, tokens[role]).send(payload).expect(403);
        expect(code(denied)).toBe(ErrorCode.Forbidden);
      }
    },
  );

  it('lets staff and admins look customers up, not customers', async () => {
    const path = '/admin/customers?phone=0900000000';
    await api('get', path).expect(401);
    await api('get', path, tokens[Role.CUSTOMER]).expect(403);
    await api('get', path, tokens[Role.STAFF]).expect(200);
    await api('get', path, adminSession.accessToken).expect(200);
  });

  it('answers 404 for an unknown or malformed id, without a database error', async () => {
    for (const id of [sampleId, 'abc', '1 OR 1=1']) {
      const response = await api(
        'get',
        `/admin/users/${encodeURIComponent(id)}`,
        adminSession.accessToken,
      ).expect(404);
      expect(body(response)).toMatchObject({ code: ErrorCode.NotFound, message: 'User not found' });
      await api('patch', `/admin/users/${encodeURIComponent(id)}/role`, adminSession.accessToken)
        .send({ role: Role.STAFF })
        .expect(404);
    }
  });
});

describe('list and details (API-42)', () => {
  interface Page {
    items: Record<string, unknown>[];
    pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
  }

  it('returns accounts without any secret or internal field', async () => {
    const response = await api('get', '/admin/users?pageSize=100', adminSession.accessToken).expect(
      200,
    );
    expect(response.headers['cache-control']).toBe('no-store');
    const page = response.body as Page;
    expect(page.items.length).toBeGreaterThan(0);
    for (const item of page.items) {
      expect(Object.keys(item).sort()).toEqual(
        ['createdAt', 'email', 'fullName', 'id', 'phone', 'role', 'status', 'updatedAt'].sort(),
      );
    }
    const details = await api('get', `/admin/users/${admin.id}`, adminSession.accessToken).expect(
      200,
    );
    expect(body(details)).toMatchObject({
      id: admin.id,
      email: admin.email,
      role: Role.ADMIN,
      status: UserStatus.ACTIVE,
    });
    expect(JSON.stringify(details.body)).not.toMatch(/password|tokenVersion|argon/i);
  });

  it('filters by role and status and searches email, name and phone', async () => {
    const locked = await createUser(t.prisma, { role: Role.STAFF, status: UserStatus.LOCKED });
    await t.prisma.user.update({ where: { id: locked.id }, data: { fullName: 'Trần Thị Khóa' } });

    const byFilters = (
      await api(
        'get',
        '/admin/users?role=STAFF&status=LOCKED&pageSize=100',
        adminSession.accessToken,
      ).expect(200)
    ).body as Page;
    expect(byFilters.items.map((item) => item.id)).toContain(locked.id);
    expect(
      byFilters.items.every(
        (item) => item.role === Role.STAFF && item.status === UserStatus.LOCKED,
      ),
    ).toBe(true);

    for (const q of [locked.email.slice(0, 12).toUpperCase(), 'thị khóa', locked.phone.slice(3)]) {
      const found = (
        await api(
          'get',
          `/admin/users?q=${encodeURIComponent(q)}`,
          adminSession.accessToken,
        ).expect(200)
      ).body as Page;
      expect({ q, ids: found.items.map((item) => item.id) }).toEqual({
        q,
        ids: expect.arrayContaining([locked.id]) as unknown,
      });
    }
  });

  it('treats % and _ in the search text as plain characters', async () => {
    const account = uniqueAccount('x');
    const withUnderscore = await t.prisma.user.create({
      data: {
        email: `under_score.${account.email}`,
        phone: account.phone,
        fullName: 'Tên Gạch Dưới',
        passwordHash: 'not-used',
      },
      select: { id: true },
    });
    const underscore = (
      await api('get', '/admin/users?q=_&pageSize=100', adminSession.accessToken).expect(200)
    ).body as Page;
    expect(underscore.items.map((item) => item.id)).toEqual([withUnderscore.id]);
    const percent = (
      await api('get', '/admin/users?q=%25&pageSize=100', adminSession.accessToken).expect(200)
    ).body as Page;
    expect(percent.items).toEqual([]);
    expect(percent.pagination).toEqual({ page: 1, pageSize: 100, totalItems: 0, totalPages: 0 });
  });

  it('pages in a stable order, ties on the creation time broken by id', async () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      const account = uniqueAccount('page');
      const user = await t.prisma.user.create({
        data: { ...account, fullName: 'Cùng Thời Điểm', passwordHash: 'not-used', createdAt },
        select: { id: true },
      });
      ids.push(user.id);
    }
    const seen: string[] = [];
    for (let page = 1; page <= 3; page += 1) {
      const result = (
        await api(
          'get',
          `/admin/users?q=${encodeURIComponent('Cùng Thời')}&pageSize=2&page=${page}`,
          adminSession.accessToken,
        ).expect(200)
      ).body as Page;
      expect(result.pagination).toEqual({ page, pageSize: 2, totalItems: 5, totalPages: 3 });
      seen.push(...result.items.map((item) => item.id as string));
    }
    expect(seen).toEqual([...ids].sort().reverse());
    const beyond = (
      await api(
        'get',
        `/admin/users?q=${encodeURIComponent('Cùng Thời')}&pageSize=2&page=4`,
        adminSession.accessToken,
      ).expect(200)
    ).body as Page;
    expect(beyond.items).toEqual([]);
  });

  it('rejects unknown filters and values', async () => {
    for (const query of [
      'role=OWNER',
      'status=DELETED',
      'page=0',
      'pageSize=101',
      'sort=email',
      'q=a%00b',
    ]) {
      const response = await api('get', `/admin/users?${query}`, adminSession.accessToken).expect(
        400,
      );
      expect(code(response)).toBe(ErrorCode.ValidationError);
    }
  });
});

describe('creating staff accounts (API-43)', () => {
  it('creates a STAFF account that can sign in with the first password', async () => {
    const account = uniqueAccount('staff');
    const response = await api('post', '/admin/users', adminSession.accessToken)
      .send({
        ...account,
        email: account.email.toUpperCase(),
        fullName: '  Lê   Thị Nhân ',
        password: 'NhanVien2027',
      })
      .expect(201);
    expect(body(response)).toMatchObject({
      email: account.email,
      phone: account.phone,
      fullName: 'Lê Thị Nhân',
      role: Role.STAFF,
      status: UserStatus.ACTIVE,
    });
    const session = await authPost(t, 'login')
      .send({ email: account.email, password: 'NhanVien2027' })
      .expect(200);
    expect((session.body as { user: { role: Role } }).user.role).toBe(Role.STAFF);
  });

  it('never creates another role and rejects unknown fields', async () => {
    const response = await api('post', '/admin/users', adminSession.accessToken)
      .send({
        ...uniqueAccount('staff'),
        fullName: 'Thử Quyền',
        password: 'NhanVien2027',
        role: Role.ADMIN,
      })
      .expect(400);
    expect(body(response)).toMatchObject({
      code: ErrorCode.ValidationError,
      details: [{ field: 'role' }],
    });
  });

  it('answers 409 with every taken field', async () => {
    const existing = await createUser(t.prisma);
    const response = await api('post', '/admin/users', adminSession.accessToken)
      .send({
        email: existing.email,
        phone: existing.phone,
        fullName: 'Trùng Lặp',
        password: 'NhanVien2027',
      })
      .expect(409);
    expect(body(response)).toMatchObject({
      code: ErrorCode.EmailTaken,
      details: { fields: ['email', 'phone'] },
    });
  });

  it('is refused for an Admin demoted after signing in', async () => {
    const other = await createUser(t.prisma, { role: Role.ADMIN });
    const session = await login(t, other);
    await t.prisma.user.update({
      where: { id: other.id },
      data: { role: Role.STAFF, tokenVersion: { increment: 1 } },
    });
    await api('post', '/admin/users', session.accessToken)
      .send({ ...uniqueAccount('staff'), fullName: 'Không Được', password: 'NhanVien2027' })
      .expect(401);
  });
});

describe('changing a role (API-44)', () => {
  it('ends access tokens with the old role and lets the next refresh carry the new one', async () => {
    const customer = await createUser(t.prisma);
    const session = await login(t, customer);
    const before = await stateOf(customer.id);

    const response = await api(
      'patch',
      `/admin/users/${customer.id}/role`,
      adminSession.accessToken,
    )
      .send({ role: Role.STAFF })
      .expect(200);
    expect(body(response)).toMatchObject({ id: customer.id, role: Role.STAFF });
    expect(await stateOf(customer.id)).toEqual({
      ...before,
      role: Role.STAFF,
      tokenVersion: before.tokenVersion + 1,
    });

    const stale = await api('get', '/me', session.accessToken).expect(401);
    expect(code(stale)).toBe(ErrorCode.TokenRevoked);

    const refreshed = await authPost(t, 'refresh')
      .set('Cookie', cookieHeader(session.refreshToken))
      .expect(200);
    const renewed = refreshed.body as { accessToken: string; user: { role: Role } };
    expect(renewed.user.role).toBe(Role.STAFF);
    await api('get', '/admin/customers?phone=0900000000', renewed.accessToken).expect(200);
  });

  it('changes nothing when the role is already the requested one', async () => {
    const staff = await createUser(t.prisma, { role: Role.STAFF });
    const session = await login(t, staff);
    const before = await stateOf(staff.id);
    await api('patch', `/admin/users/${staff.id}/role`, adminSession.accessToken)
      .send({ role: Role.STAFF })
      .expect(200);
    expect(await stateOf(staff.id)).toEqual(before);
    await api('get', '/me', session.accessToken).expect(200);
  });

  it('refuses a change of the Admin\u2019s own role, even to the same value', async () => {
    for (const role of [Role.STAFF, Role.ADMIN]) {
      const response = await api('patch', `/admin/users/${admin.id}/role`, adminSession.accessToken)
        .send({ role })
        .expect(422);
      expect(code(response)).toBe(ErrorCode.SelfActionNotAllowed);
    }
    expect((await stateOf(admin.id)).role).toBe(Role.ADMIN);
  });
});

describe('locking and unlocking (API-45)', () => {
  it('ends every session at once and does not bring them back after unlocking', async () => {
    const staff = await createUser(t.prisma, { role: Role.STAFF });
    const first = await login(t, staff);
    const second = await login(t, staff);
    const before = await stateOf(staff.id);

    await api('patch', `/admin/users/${staff.id}/status`, adminSession.accessToken)
      .send({ status: UserStatus.LOCKED })
      .expect(200);
    expect(await stateOf(staff.id)).toEqual({
      ...before,
      status: UserStatus.LOCKED,
      tokenVersion: before.tokenVersion + 1,
    });
    const tokens = await t.prisma.refreshToken.findMany({ where: { userId: staff.id } });
    expect(tokens.length).toBe(2);
    expect(tokens.every((token) => token.revokedReason === TokenRevokeReason.ACCOUNT_LOCKED)).toBe(
      true,
    );

    expect(code(await api('get', '/me', first.accessToken).expect(403))).toBe(
      ErrorCode.AccountLocked,
    );
    await authPost(t, 'refresh').set('Cookie', cookieHeader(second.refreshToken)).expect(403);
    expect(
      code(
        await authPost(t, 'login')
          .send({ email: staff.email, password: staff.password })
          .expect(403),
      ),
    ).toBe(ErrorCode.AccountLocked);

    // Locking again changes nothing.
    await api('patch', `/admin/users/${staff.id}/status`, adminSession.accessToken)
      .send({ status: UserStatus.LOCKED })
      .expect(200);
    expect((await stateOf(staff.id)).tokenVersion).toBe(before.tokenVersion + 1);

    await api('patch', `/admin/users/${staff.id}/status`, adminSession.accessToken)
      .send({ status: UserStatus.ACTIVE })
      .expect(200);
    expect(await stateOf(staff.id)).toEqual({ ...before, tokenVersion: before.tokenVersion + 1 });
    await api('get', '/me', first.accessToken).expect(401);
    await authPost(t, 'refresh').set('Cookie', cookieHeader(first.refreshToken)).expect(401);
    const again = await login(t, staff);
    await api('get', '/me', again.accessToken).expect(200);
  });

  it('keeps the bookings and other data of the account (BR-31)', async () => {
    const customer = await createUser(t.prisma);
    await api('patch', `/admin/users/${customer.id}/status`, adminSession.accessToken)
      .send({ status: UserStatus.LOCKED })
      .expect(200);
    const row = await t.prisma.user.findUniqueOrThrow({
      where: { id: customer.id },
      select: { email: true, phone: true },
    });
    expect(row).toEqual({ email: customer.email, phone: customer.phone });
  });

  it('refuses locking the Admin\u2019s own account', async () => {
    const response = await api('patch', `/admin/users/${admin.id}/status`, adminSession.accessToken)
      .send({ status: UserStatus.LOCKED })
      .expect(422);
    expect(code(response)).toBe(ErrorCode.SelfActionNotAllowed);
    expect((await stateOf(admin.id)).status).toBe(UserStatus.ACTIVE);
  });

  it('leaves no usable refresh token when a refresh races the lock', async () => {
    const staff = await createUser(t.prisma, { role: Role.STAFF });
    const session = await login(t, staff);
    const [, raced] = await Promise.all([
      api('patch', `/admin/users/${staff.id}/status`, adminSession.accessToken)
        .send({ status: UserStatus.LOCKED })
        .expect(200),
      authPost(t, 'refresh').set('Cookie', cookieHeader(session.refreshToken)),
    ]);
    expect([200, 403]).toContain(raced.status);
    const usable = await t.prisma.refreshToken.count({
      where: { userId: staff.id, revokedAt: null },
    });
    expect(usable).toBe(0);
    if (raced.status === 200) {
      // Issued before the lock: the access token is refused from now on.
      const late = (raced.body as { accessToken: string }).accessToken;
      expect(code(await api('get', '/me', late).expect(403))).toBe(ErrorCode.AccountLocked);
    }
  });
});

describe('at least one active Admin (BR-31, T-AUTHZ-03)', () => {
  async function twoAdmins(): Promise<[SignedIn & TestUser, SignedIn & TestUser]> {
    const first = await createUser(t.prisma, { role: Role.ADMIN });
    const second = await createUser(t.prisma, { role: Role.ADMIN });
    const sessions = [
      { ...first, ...(await login(t, first)) },
      { ...second, ...(await login(t, second)) },
    ] as const;
    await onlyActiveAdmins(first.id, second.id);
    return [sessions[0], sessions[1]];
  }

  afterEach(async () => {
    // Give the suite its Admin back for the next test.
    await t.prisma.user.update({
      where: { id: admin.id },
      data: { role: Role.ADMIN, status: UserStatus.ACTIVE },
    });
    adminSession = await login(t, admin);
  });

  it.each([
    ['demote each other', { role: Role.STAFF }, { role: Role.CUSTOMER }],
    ['lock each other', { status: UserStatus.LOCKED }, { status: UserStatus.LOCKED }],
    ['demote and lock each other', { role: Role.STAFF }, { status: UserStatus.LOCKED }],
  ])(
    'two Admins who %s at the same time leave one Admin',
    async (_label, firstChange, secondChange) => {
      for (let round = 0; round < 3; round += 1) {
        const [a, b] = await twoAdmins();
        const path = (target: string, change: object) =>
          `/admin/users/${target}/${'role' in change ? 'role' : 'status'}`;
        const responses = await Promise.all([
          api('patch', path(b.id, firstChange), a.accessToken).send(firstChange),
          api('patch', path(a.id, secondChange), b.accessToken).send(secondChange),
        ]);
        const statuses = responses.map((response) => response.status).sort();
        // The loser is either refused under the lock (422 LAST_ADMIN), or, when the winner had
        // committed before it passed the guard, stopped by its revoked access token.
        expect({ round, statuses }).toEqual({
          round,
          statuses: expect.arrayContaining([200]) as unknown,
        });
        expect(statuses.filter((status) => status === 200)).toHaveLength(1);
        const loser = responses.find((response) => response.status !== 200);
        expect([ErrorCode.LastAdmin, ErrorCode.TokenRevoked, ErrorCode.AccountLocked]).toContain(
          code(loser as request.Response),
        );
        expect(await activeAdminCount()).toBe(1);
      }
    },
  );

  it('re-counts the Admins under the lock: LAST_ADMIN when the actor lost the role meanwhile', async () => {
    const [a, b] = await twoAdmins();
    const blocker = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query(
        `SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' ORDER BY id FOR UPDATE`,
      );
      const pending = api('patch', `/admin/users/${b.id}/role`, a.accessToken)
        .send({ role: Role.STAFF })
        .then((response) => response);
      await waitForLockWaiters(blocker, 1);
      // While A's request waits, A is demoted by another Admin's transaction.
      await blocker.query(
        `UPDATE users SET role = 'STAFF', token_version = token_version + 1 WHERE id = $1`,
        [a.id],
      );
      await blocker.query('COMMIT');
      const response = await pending;
      expect(response.status).toBe(422);
      expect(code(response)).toBe(ErrorCode.LastAdmin);
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      await blocker.end();
    }
    expect(await stateOf(b.id)).toMatchObject({ role: Role.ADMIN, status: UserStatus.ACTIVE });
    expect(await activeAdminCount()).toBe(1);
  });

  it('refuses an actor who stopped being an Admin while waiting (403)', async () => {
    const [a, b] = await twoAdmins();
    const third = await createUser(t.prisma, { role: Role.ADMIN });
    const blocker = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query(
        `SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' ORDER BY id FOR UPDATE`,
      );
      const pending = api('patch', `/admin/users/${third.id}/status`, a.accessToken)
        .send({ status: UserStatus.LOCKED })
        .then((response) => response);
      await waitForLockWaiters(blocker, 1);
      await blocker.query(
        `UPDATE users SET status = 'LOCKED', token_version = token_version + 1 WHERE id = $1`,
        [a.id],
      );
      await blocker.query('COMMIT');
      const response = await pending;
      expect(response.status).toBe(403);
      expect(body(response)).toMatchObject({
        code: ErrorCode.Forbidden,
        message: 'You are no longer an active Admin',
      });
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      await blocker.end();
    }
    expect((await stateOf(third.id)).status).toBe(UserStatus.ACTIVE);
    expect((await stateOf(b.id)).role).toBe(Role.ADMIN);
  });

  it('allows demoting an Admin while another active Admin remains', async () => {
    const [a, b] = await twoAdmins();
    await api('patch', `/admin/users/${b.id}/role`, a.accessToken)
      .send({ role: Role.STAFF })
      .expect(200);
    expect(await activeAdminCount()).toBe(1);
    await api('patch', `/admin/users/${b.id}/role`, a.accessToken)
      .send({ role: Role.ADMIN })
      .expect(200);
    expect(await activeAdminCount()).toBe(2);
  });
});

describe('customer lookup (API-23)', () => {
  let staffToken: string;

  beforeAll(async () => {
    staffToken = (await login(t, await createUser(t.prisma, { role: Role.STAFF }))).accessToken;
  });

  it('finds an active customer by the full number and returns only id, name and phone', async () => {
    const customer = await createUser(t.prisma);
    const response = await api(
      'get',
      `/admin/customers?phone=${customer.phone}`,
      staffToken,
    ).expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(body(response)).toEqual({
      items: [{ id: customer.id, fullName: 'Test CUSTOMER', phone: customer.phone }],
    });
  });

  it('finds nobody for staff, admins, locked customers or unknown numbers', async () => {
    const staff = await createUser(t.prisma, { role: Role.STAFF });
    const locked = await createUser(t.prisma, { status: UserStatus.LOCKED });
    for (const phone of [staff.phone, admin.phone, locked.phone, '0999999999']) {
      expect(
        body(await api('get', `/admin/customers?phone=${phone}`, staffToken).expect(200)),
      ).toEqual({ items: [] });
    }
  });

  it('only accepts a complete phone number', async () => {
    for (const phone of ['', '0912', '%25', '09123456789']) {
      const response = await api('get', `/admin/customers?phone=${phone}`, staffToken).expect(400);
      expect(body(response)).toMatchObject({
        code: ErrorCode.ValidationError,
        details: [{ field: 'phone' }],
      });
    }
  });
});

describe('Swagger documentation', () => {
  it.each([
    ['/api/v1/admin/users', 'get', ['200', '400', '401', '403']],
    ['/api/v1/admin/users', 'post', ['201', '400', '401', '403', '409', '503']],
    ['/api/v1/admin/users/{id}', 'get', ['200', '401', '403', '404']],
    ['/api/v1/admin/users/{id}/role', 'patch', ['200', '400', '401', '403', '404', '422', '503']],
    ['/api/v1/admin/users/{id}/status', 'patch', ['200', '400', '401', '403', '404', '422', '503']],
    ['/api/v1/admin/customers', 'get', ['200', '400', '401', '403']],
  ])('%s %s documents statuses %j', async (path, method, statuses) => {
    const document = (await request(t.app.getHttpServer()).get('/api/docs-json').expect(200))
      .body as { paths: Record<string, Record<string, { responses: object }>> };
    expect(Object.keys(document.paths[path]?.[method]?.responses ?? {}).sort()).toEqual(
      [...statuses].sort(),
    );
  });
});
