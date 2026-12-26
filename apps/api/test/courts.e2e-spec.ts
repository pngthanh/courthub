import request from 'supertest';
import { ErrorCode } from '../src/common/errors/error-code';
import { BookingStatus, CourtStatus, Role } from '../src/generated/prisma/enums';
import {
  type AuthTestApp,
  createAuthTestApp,
  createUser,
  login,
  type TestUser,
} from './support/auth-test-app';
import { ContractBookingWriter } from './support/booking-writer';
import {
  atVietnam,
  createBooking,
  resetPrices,
  resetSettings,
  vietnamDate,
} from './support/facility-fixtures';
import { waitForLockWaiters } from './support/locks';
import { loggedDuring } from './support/logged';

/**
 * Courts (M5) on the real application and a migrated PostgreSQL schema: permissions, validation,
 * stable order, edits with stale-form protection, deactivation against bookings, and the court
 * lock shared with the booking module (simulated by ContractBookingWriter).
 */

let t: AuthTestApp;
let admin: TestUser;
let adminToken: string;
let staffToken: string;
let customerToken: string;

interface Court {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: CourtStatus;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

beforeAll(async () => {
  t = await createAuthTestApp();
  admin = await createUser(t.prisma, { role: Role.ADMIN });
  adminToken = (await login(t, admin)).accessToken;
  staffToken = (await login(t, await createUser(t.prisma, { role: Role.STAFF }))).accessToken;
  customerToken = (await login(t, await createUser(t.prisma))).accessToken;
  await resetSettings(t.prisma);
  await resetPrices(t.prisma);
});

afterAll(async () => {
  await t.close();
});

function api(method: 'get' | 'post' | 'patch', path: string, token: string | null = adminToken) {
  const call = request(t.app.getHttpServer())[method](`/api/v1${path}`);
  return token === null ? call : call.set('Authorization', `Bearer ${token}`);
}

function body(response: request.Response): unknown {
  return response.body;
}

function code(response: request.Response): unknown {
  return (body(response) as { code?: unknown }).code;
}

let lastCode = 0;
function uniqueCode(prefix = 'K'): string {
  lastCode += 1;
  return `${prefix}${String(lastCode).padStart(3, '0')}`;
}

async function newCourt(
  overrides: Partial<{ code: string; name: string; sortOrder: number }> = {},
): Promise<Court> {
  const response = await api('post', '/admin/courts')
    .send({ code: uniqueCode(), name: 'Sân thử', sortOrder: 100, ...overrides })
    .expect(201);
  return body(response) as Court;
}

describe('permissions', () => {
  it('lets staff read courts and only admins change them', async () => {
    const court = await newCourt();
    for (const [method, path, payload] of [
      ['get', '/admin/courts', undefined],
      ['get', `/admin/courts/${court.id}`, undefined],
      ['post', '/admin/courts', { code: uniqueCode(), name: 'X', sortOrder: 1 }],
      ['patch', `/admin/courts/${court.id}`, { name: 'Đổi tên' }],
      ['patch', `/admin/courts/${court.id}/status`, { status: 'INACTIVE' }],
    ] as const) {
      expect(code(await api(method, path, null).send(payload).expect(401))).toBe(
        ErrorCode.Unauthorized,
      );
      expect(code(await api(method, path, customerToken).send(payload).expect(403))).toBe(
        ErrorCode.Forbidden,
      );
      if (method === 'get') {
        await api(method, path, staffToken).expect(200);
      } else {
        expect(code(await api(method, path, staffToken).send(payload).expect(403))).toBe(
          ErrorCode.Forbidden,
        );
      }
    }
    expect((await t.prisma.court.findUniqueOrThrow({ where: { id: court.id } })).name).toBe(
      'Sân thử',
    );
  });

  it('answers 404 for an unknown or malformed id', async () => {
    for (const id of ['6b3a2f1e-9d4c-4e8b-a1f2-3c4d5e6f7a8b', 'C01', "1' OR '1'='1"]) {
      const response = await api('get', `/admin/courts/${encodeURIComponent(id)}`).expect(404);
      expect(body(response)).toMatchObject({
        code: ErrorCode.NotFound,
        message: 'Court not found',
      });
    }
  });
});

describe('creating and listing', () => {
  it('creates an ACTIVE court with a normalised code and name', async () => {
    const code = uniqueCode('n');
    const response = await api('post', '/admin/courts')
      .send({
        code: ` ${code.toLowerCase()} `,
        name: '  Sân   mới ',
        description: '  ',
        sortOrder: 9,
      })
      .expect(201);
    expect(body(response)).toMatchObject({
      code: code.toUpperCase(),
      name: 'Sân mới',
      description: null,
      status: CourtStatus.ACTIVE,
      sortOrder: 9,
    });
  });

  it('refuses a code already used, whatever its case', async () => {
    const court = await newCourt();
    const response = await api('post', '/admin/courts')
      .send({ code: court.code.toLowerCase(), name: 'Trùng', sortOrder: 1 })
      .expect(409);
    expect(code(response)).toBe(ErrorCode.CourtCodeTaken);
  });

  it('refuses invalid and unknown fields', async () => {
    for (const payload of [
      { code: 'C 1', name: 'A', sortOrder: 1 },
      { code: 'C1', name: '', sortOrder: 1 },
      { code: 'C1', name: 'A', sortOrder: 40_000 },
      { code: 'C1', name: 'A', sortOrder: '' },
      { code: 'C1', name: 'A\u0000', sortOrder: 1 },
      { code: 'C1', name: 'A', description: '\u0000', sortOrder: 1 },
      { code: 'C1', name: 'A', sortOrder: 1, status: 'INACTIVE' },
    ]) {
      expect(code(await api('post', '/admin/courts').send(payload).expect(400))).toBe(
        ErrorCode.ValidationError,
      );
    }
  });

  it('lists by sort order then code, with search and status filters', async () => {
    const prefix = `Z${Date.now() % 100_000}`.slice(0, 6);
    const b = await newCourt({ code: `${prefix}B`, sortOrder: 2 });
    const a = await newCourt({ code: `${prefix}A`, sortOrder: 2 });
    const first = await newCourt({ code: `${prefix}C`, sortOrder: 1 });
    await api('patch', `/admin/courts/${b.id}/status`).send({ status: 'INACTIVE' }).expect(200);

    const all = body(await api('get', `/admin/courts?q=${prefix}`).expect(200)) as {
      items: Court[];
    };
    expect(all.items.map((court) => court.code)).toEqual([first.code, a.code, b.code]);
    const inactive = body(
      await api('get', `/admin/courts?q=${prefix}&status=INACTIVE`, staffToken).expect(200),
    ) as {
      items: Court[];
    };
    expect(inactive.items.map((court) => court.id)).toEqual([b.id]);
    const page = body(
      await api('get', `/admin/courts?q=${prefix}&pageSize=2&page=2`).expect(200),
    ) as {
      items: Court[];
      pagination: object;
    };
    expect(page.items.map((court) => court.code)).toEqual([b.code]);
    expect(page.pagination).toEqual({ page: 2, pageSize: 2, totalItems: 3, totalPages: 2 });
  });

  it('treats % and _ in the search as plain characters', async () => {
    await newCourt({ code: uniqueCode('U'), name: 'Sân_gạch' });
    const underscore = body(await api('get', '/admin/courts?q=_&pageSize=100').expect(200)) as {
      items: Court[];
    };
    expect(
      underscore.items.every((court) => court.name.includes('_') || court.code.includes('_')),
    ).toBe(true);
    expect(underscore.items).toHaveLength(1);
  });
});

describe('text with a NUL character', () => {
  it('is refused with 400 before it reaches PostgreSQL', async () => {
    const list = await api('get', '/admin/courts?q=a%00b').expect(400);
    expect(body(list)).toMatchObject({
      code: ErrorCode.ValidationError,
      details: [{ field: 'q' }],
    });
    const court = await newCourt();
    const edit = await api('patch', `/admin/courts/${court.id}`)
      .send({ name: 'a\u0000b' })
      .expect(400);
    expect(body(edit)).toMatchObject({ details: [{ field: 'name' }] });
  });
});

describe('editing', () => {
  it('changes name, description and order, and clears the description with null', async () => {
    const court = await newCourt();
    const edited = body(
      await api('patch', `/admin/courts/${court.id}`)
        .send({
          name: 'Sân VIP',
          description: 'Sàn gỗ',
          sortOrder: 3,
          expectedUpdatedAt: court.updatedAt,
        })
        .expect(200),
    ) as Court;
    expect(edited).toMatchObject({
      name: 'Sân VIP',
      description: 'Sàn gỗ',
      sortOrder: 3,
      code: court.code,
    });
    expect(Date.parse(edited.updatedAt)).toBeGreaterThan(Date.parse(court.updatedAt));
    const cleared = body(
      await api('patch', `/admin/courts/${court.id}`).send({ description: null }).expect(200),
    ) as Court;
    expect(cleared.description).toBeNull();
  });

  it('never changes the code', async () => {
    const court = await newCourt();
    const response = await api('patch', `/admin/courts/${court.id}`)
      .send({ code: 'X99' })
      .expect(400);
    expect(body(response)).toMatchObject({ details: [{ field: 'code' }] });
  });

  it('refuses a stale form and writes nothing when nothing changes', async () => {
    const court = await newCourt();
    await api('patch', `/admin/courts/${court.id}`)
      .send({ name: 'Lần 1', expectedUpdatedAt: court.updatedAt })
      .expect(200);
    const stale = await api('patch', `/admin/courts/${court.id}`)
      .send({ name: 'Lần 2', expectedUpdatedAt: court.updatedAt })
      .expect(409);
    expect(code(stale)).toBe(ErrorCode.Conflict);
    const current = body(await api('get', `/admin/courts/${court.id}`).expect(200)) as Court;
    expect(current.name).toBe('Lần 1');
    const same = body(
      await api('patch', `/admin/courts/${court.id}`).send({ name: 'Lần 1' }).expect(200),
    ) as Court;
    expect(same.updatedAt).toBe(current.updatedAt);
  });
});

describe('deactivating and activating', () => {
  async function booking(
    courtId: string,
    days: number,
    start: number,
    end: number,
    status: BookingStatus,
    extra = {},
  ) {
    const date = vietnamDate(days);
    const customer =
      status === BookingStatus.PENDING_DEPOSIT ? await createUser(t.prisma) : undefined;
    return createBooking(t.prisma, {
      courtId,
      createdById: admin.id,
      customerId: customer?.id,
      startAt: atVietnam(date, start),
      endAt: atVietnam(date, end),
      status,
      ...extra,
    });
  }

  it('is refused while a booking holds the court later, with the list, and changes nothing', async () => {
    const court = await newCourt();
    const held = await booking(court.id, 2, 600, 660, BookingStatus.CONFIRMED);
    const response = await api('patch', `/admin/courts/${court.id}/status`)
      .send({ status: 'INACTIVE' })
      .expect(409);
    expect(body(response)).toMatchObject({
      code: ErrorCode.CourtHasBookings,
      details: { total: 1, bookings: [{ id: held.id, code: held.code, status: 'CONFIRMED' }] },
    });
    expect((await t.prisma.court.findUniqueOrThrow({ where: { id: court.id } })).status).toBe(
      CourtStatus.ACTIVE,
    );
    expect((await t.prisma.booking.findUniqueOrThrow({ where: { id: held.id } })).status).toBe(
      BookingStatus.CONFIRMED,
    );
  });

  it('counts a live hold and a checked-in booking, not cancelled, expired-hold or past bookings', async () => {
    const court = await newCourt();
    await booking(court.id, 2, 600, 660, BookingStatus.CANCELLED);
    await booking(court.id, 2, 720, 780, BookingStatus.PENDING_DEPOSIT, {
      holdExpiresAt: new Date(Date.now() - 60_000),
    });
    await booking(court.id, -2, 600, 660, BookingStatus.CONFIRMED);
    await api('patch', `/admin/courts/${court.id}/status`).send({ status: 'INACTIVE' }).expect(200);
    await api('patch', `/admin/courts/${court.id}/status`).send({ status: 'ACTIVE' }).expect(200);

    await booking(court.id, 3, 600, 660, BookingStatus.PENDING_DEPOSIT);
    expect(
      code(
        await api('patch', `/admin/courts/${court.id}/status`)
          .send({ status: 'INACTIVE' })
          .expect(409),
      ),
    ).toBe(ErrorCode.CourtHasBookings);
    const other = await newCourt();
    await booking(other.id, 3, 600, 660, BookingStatus.CHECKED_IN);
    await api('patch', `/admin/courts/${other.id}/status`).send({ status: 'INACTIVE' }).expect(409);
  });

  it('answers 200 without a write for the current status, and activates again', async () => {
    const court = await newCourt();
    const same = body(
      await api('patch', `/admin/courts/${court.id}/status`).send({ status: 'ACTIVE' }).expect(200),
    ) as Court;
    expect(same.updatedAt).toBe(court.updatedAt);
    await api('patch', `/admin/courts/${court.id}/status`).send({ status: 'INACTIVE' }).expect(200);
    const active = body(
      await api('patch', `/admin/courts/${court.id}/status`).send({ status: 'ACTIVE' }).expect(200),
    ) as Court;
    expect(active.status).toBe(CourtStatus.ACTIVE);
  });

  it('logs a status change only when the status changed', async () => {
    const court = await newCourt();
    const change = (status: CourtStatus) =>
      api('patch', `/admin/courts/${court.id}/status`).send({ status }).expect(200);
    expect(await loggedDuring(() => change(CourtStatus.ACTIVE))).toEqual([]);
    expect(await loggedDuring(() => change(CourtStatus.INACTIVE))).toEqual([
      'Court status changed',
    ]);
  });
});

describe('the court lock shared with bookings (M6 contract)', () => {
  const window = () => {
    const date = vietnamDate(4);
    return { startAt: atVietnam(date, 600), endAt: atVietnam(date, 660) };
  };

  it('a deactivation waits for a booking being written and then sees it', async () => {
    const court = await newCourt();
    const db = await t.connect();
    try {
      const writer = await ContractBookingWriter.begin(db);
      await writer.lockCourt(court.id);
      expect(
        await writer.checkAndInsert({ courtId: court.id, createdById: admin.id, ...window() }),
      ).toBe('created');
      const pending = api('patch', `/admin/courts/${court.id}/status`)
        .send({ status: 'INACTIVE' })
        .then((r) => r);
      await waitForLockWaiters(db, 1);
      await writer.commit();
      const response = await pending;
      expect(response.status).toBe(409);
      expect(code(response)).toBe(ErrorCode.CourtHasBookings);
    } finally {
      await db.query('ROLLBACK').catch(() => undefined);
      await db.end();
    }
    expect((await t.prisma.court.findUniqueOrThrow({ where: { id: court.id } })).status).toBe(
      CourtStatus.ACTIVE,
    );
  });

  it('a booking that waits for a deactivation sees the court INACTIVE and books nothing', async () => {
    const court = await newCourt();
    const blocker = await t.connect();
    const db = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM courts WHERE id = $1 FOR UPDATE', [court.id]);
      const pending = api('patch', `/admin/courts/${court.id}/status`)
        .send({ status: 'INACTIVE' })
        .then((r) => r);
      await waitForLockWaiters(blocker, 1);
      const writer = await ContractBookingWriter.begin(db);
      const writerLocked = writer.lockCourt(court.id);
      await waitForLockWaiters(blocker, 2);
      await blocker.query('COMMIT');
      expect((await pending).status).toBe(200);
      await writerLocked;
      expect(
        await writer.checkAndInsert({ courtId: court.id, createdById: admin.id, ...window() }),
      ).toBe('court-inactive');
      await writer.rollback();
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      await db.query('ROLLBACK').catch(() => undefined);
      await blocker.end();
      await db.end();
    }
    expect(await t.prisma.booking.count({ where: { courtId: court.id } })).toBe(0);
  });

  it('re-checks the actor under the lock: demoted while waiting means 403', async () => {
    const court = await newCourt();
    const other = await createUser(t.prisma, { role: Role.ADMIN });
    const otherToken = (await login(t, other)).accessToken;
    const blocker = await t.connect();
    try {
      // Hold the actor's own user row: the request waits for it before it locks the court.
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [other.id]);
      const pending = api('patch', `/admin/courts/${court.id}/status`, otherToken)
        .send({ status: 'INACTIVE' })
        .then((r) => r);
      await waitForLockWaiters(blocker, 1);
      await blocker.query(`UPDATE users SET role = 'STAFF' WHERE id = $1`, [other.id]);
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
    expect((await t.prisma.court.findUniqueOrThrow({ where: { id: court.id } })).status).toBe(
      CourtStatus.ACTIVE,
    );
  });
});

describe('Swagger documentation', () => {
  it.each([
    ['/api/v1/admin/courts', 'get', ['200', '400', '401', '403']],
    ['/api/v1/admin/courts', 'post', ['201', '400', '401', '403', '409', '503']],
    ['/api/v1/admin/courts/{id}', 'get', ['200', '401', '403', '404']],
    ['/api/v1/admin/courts/{id}', 'patch', ['200', '400', '401', '403', '404', '409', '503']],
    [
      '/api/v1/admin/courts/{id}/status',
      'patch',
      ['200', '400', '401', '403', '404', '409', '503'],
    ],
  ])('%s %s documents %j', async (path, method, statuses) => {
    const document = body(
      await request(t.app.getHttpServer()).get('/api/docs-json').expect(200),
    ) as {
      paths: Record<string, Record<string, { responses: object }>>;
    };
    expect(Object.keys(document.paths[path]?.[method]?.responses ?? {}).sort()).toEqual(
      [...statuses].sort(),
    );
  });
});
