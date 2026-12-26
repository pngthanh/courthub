import request from 'supertest';
import { ErrorCode } from '../src/common/errors/error-code';
import { BookingStatus, Role } from '../src/generated/prisma/enums';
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
  createCourt,
  resetSettings,
  vietnamDate,
} from './support/facility-fixtures';
import { waitForLockWaiters } from './support/locks';
import { loggedDuring } from './support/logged';

/**
 * Maintenance windows (M5): validation, the time policy, overlaps with other windows and with
 * bookings, cancelling, filters in Vietnam time, and concurrency through the court lock.
 */

let t: AuthTestApp;
let admin: TestUser;
let adminToken: string;
let staffToken: string;
let customerToken: string;

interface Maintenance {
  id: string;
  court: { id: string; code: string; name: string };
  startAt: string;
  endAt: string;
  reason: string;
  state: string;
  createdBy: { id: string; fullName: string };
  cancelledAt: string | null;
}

beforeAll(async () => {
  t = await createAuthTestApp();
  admin = await createUser(t.prisma, { role: Role.ADMIN });
  adminToken = (await login(t, admin)).accessToken;
  staffToken = (await login(t, await createUser(t.prisma, { role: Role.STAFF }))).accessToken;
  customerToken = (await login(t, await createUser(t.prisma))).accessToken;
  await resetSettings(t.prisma);
});

afterAll(async () => {
  await t.close();
});

function api(method: 'get' | 'post', path: string, token: string | null = adminToken) {
  const call = request(t.app.getHttpServer())[method](`/api/v1${path}`);
  return token === null ? call : call.set('Authorization', `Bearer ${token}`);
}

function body(response: request.Response): unknown {
  return response.body;
}

function code(response: request.Response): unknown {
  return (body(response) as { code?: unknown }).code;
}

/** [start, end) on the Vietnam date `days` from today, as ISO strings. */
function window(days: number, start: number, end: number, endDays = days) {
  return {
    startAt: atVietnam(vietnamDate(days), start).toISOString(),
    endAt: atVietnam(vietnamDate(endDays), end).toISOString(),
  };
}

function schedule(courtId: string, range: { startAt: string; endAt: string }, token = adminToken) {
  return api('post', '/admin/maintenances', token).send({
    courtId,
    ...range,
    reason: 'Bảo trì thử',
  });
}

describe('permissions', () => {
  it('lets staff read windows with the reason, customers nothing, admins write', async () => {
    const court = await createCourt(t.prisma);
    const created = body(await schedule(court.id, window(3, 600, 720)).expect(201)) as Maintenance;
    for (const path of ['/admin/maintenances', `/admin/maintenances/${created.id}`]) {
      await api('get', path, null).expect(401);
      expect(code(await api('get', path, customerToken).expect(403))).toBe(ErrorCode.Forbidden);
      const read = await api('get', path, staffToken).expect(200);
      expect(JSON.stringify(body(read))).toContain('Bảo trì thử');
    }
    await schedule(court.id, window(3, 720, 780), staffToken).expect(403);
    await schedule(court.id, window(3, 720, 780), customerToken).expect(403);
    await api('post', `/admin/maintenances/${created.id}/cancel`, staffToken).expect(403);
  });
});

describe('scheduling', () => {
  it('takes the author from the session and starts SCHEDULED', async () => {
    const court = await createCourt(t.prisma);
    const created = body(await schedule(court.id, window(3, 600, 720)).expect(201)) as Maintenance;
    expect(created).toMatchObject({
      court: { id: court.id },
      reason: 'Bảo trì thử',
      state: 'SCHEDULED',
      createdBy: { id: admin.id },
      cancelledAt: null,
    });
    const other = await createUser(t.prisma, { role: Role.ADMIN });
    const response = await api('post', '/admin/maintenances')
      .send({ courtId: court.id, ...window(3, 720, 780), reason: 'X', createdById: other.id })
      .expect(400);
    expect(body(response)).toMatchObject({ details: [{ field: 'createdById' }] });
  });

  it('accepts a window across midnight', async () => {
    const court = await createCourt(t.prisma);
    await schedule(court.id, window(3, 1320, 120, 4)).expect(201);
  });

  it.each([
    [
      'off the half hour',
      { startAt: '2030-01-10T01:15:00Z', endAt: '2030-01-10T02:00:00Z' },
      'startAt',
    ],
    [
      'end before start',
      { startAt: '2030-01-10T02:00:00Z', endAt: '2030-01-10T01:00:00Z' },
      'endAt',
    ],
    [
      'longer than 31 days',
      { startAt: '2030-01-01T00:00:00Z', endAt: '2030-02-01T00:30:00Z' },
      'endAt',
    ],
    ['no offset', { startAt: '2030-01-10T01:00:00', endAt: '2030-01-10T02:00:00Z' }, 'startAt'],
  ])('refuses a window %s (400)', async (_label, range, field) => {
    const court = await createCourt(t.prisma);
    const response = await schedule(court.id, range).expect(400);
    expect(body(response)).toMatchObject({ code: ErrorCode.ValidationError, details: [{ field }] });
  });

  it('refuses a window that ends more than a year ahead', async () => {
    const court = await createCourt(t.prisma);
    const response = await schedule(court.id, window(380, 600, 660)).expect(400);
    expect(body(response)).toMatchObject({ details: [{ field: 'endAt' }] });
  });

  it('refuses a start before the current half hour, accepts the current one', async () => {
    const court = await createCourt(t.prisma);
    const slot = Math.floor(Date.now() / 1_800_000) * 1_800_000;
    const past = await schedule(court.id, {
      startAt: new Date(slot - 1_800_000).toISOString(),
      endAt: new Date(slot + 1_800_000).toISOString(),
    }).expect(422);
    expect(body(past)).toMatchObject({
      code: ErrorCode.MaintenanceInPast,
      details: { earliestStartAt: expect.any(String) as unknown },
    });
    const now = body(
      await schedule(court.id, {
        startAt: new Date(slot).toISOString(),
        endAt: new Date(slot + 3_600_000).toISOString(),
      }).expect(201),
    ) as Maintenance;
    expect(now.state).toBe('IN_PROGRESS');
  });

  it('answers 404 for an unknown court and accepts an INACTIVE court', async () => {
    expect(
      code(await schedule('6b3a2f1e-9d4c-4e8b-a1f2-3c4d5e6f7a8b', window(3, 600, 660)).expect(404)),
    ).toBe(ErrorCode.NotFound);
    const court = await createCourt(t.prisma);
    await t.prisma.court.update({ where: { id: court.id }, data: { status: 'INACTIVE' } });
    await schedule(court.id, window(3, 600, 660)).expect(201);
  });
});

describe('overlaps', () => {
  it.each([
    ['identical', 600, 720],
    ['partial at the start', 540, 630],
    ['partial at the end', 690, 780],
    ['containing', 540, 780],
    ['inside', 630, 660],
  ])('refuses a window %s to another of the same court', async (_label, start, end) => {
    const court = await createCourt(t.prisma);
    const first = body(await schedule(court.id, window(5, 600, 720)).expect(201)) as Maintenance;
    const response = await schedule(court.id, window(5, start, end)).expect(409);
    expect(body(response)).toMatchObject({
      code: ErrorCode.MaintenanceOverlap,
      details: { maintenances: [{ id: first.id }] },
    });
  });

  it('accepts adjacent windows, the same time on another court, and over a cancelled window', async () => {
    const court = await createCourt(t.prisma);
    const other = await createCourt(t.prisma);
    const first = body(await schedule(court.id, window(5, 600, 720)).expect(201)) as Maintenance;
    await schedule(court.id, window(5, 720, 780)).expect(201);
    await schedule(court.id, window(5, 540, 600)).expect(201);
    await schedule(other.id, window(5, 600, 720)).expect(201);
    await api('post', `/admin/maintenances/${first.id}/cancel`).expect(200);
    await schedule(court.id, window(5, 600, 720)).expect(201);
  });

  it('refuses a window over a booking that holds the court, not over freed or adjacent ones', async () => {
    const court = await createCourt(t.prisma);
    const date = vietnamDate(6);
    const held = await createBooking(t.prisma, {
      courtId: court.id,
      createdById: admin.id,
      startAt: atVietnam(date, 600),
      endAt: atVietnam(date, 660),
      status: BookingStatus.CONFIRMED,
    });
    const customer = await createUser(t.prisma);
    await createBooking(t.prisma, {
      courtId: court.id,
      createdById: admin.id,
      customerId: customer.id,
      startAt: atVietnam(date, 720),
      endAt: atVietnam(date, 780),
      status: BookingStatus.PENDING_DEPOSIT,
      holdExpiresAt: new Date(Date.now() - 60_000),
    });
    await createBooking(t.prisma, {
      courtId: court.id,
      createdById: admin.id,
      startAt: atVietnam(date, 780),
      endAt: atVietnam(date, 840),
      status: BookingStatus.CANCELLED,
    });

    const response = await schedule(court.id, window(6, 630, 690)).expect(409);
    expect(body(response)).toMatchObject({
      code: ErrorCode.MaintenanceBookingConflict,
      details: { total: 1, bookings: [{ id: held.id, code: held.code }] },
    });
    // Adjacent to the booking, over an expired hold and over a cancelled booking: allowed.
    await schedule(court.id, window(6, 660, 840)).expect(201);
  });

  it('keeps windows apart in the database too (court_maintenances_no_overlap)', async () => {
    const court = await createCourt(t.prisma);
    await schedule(court.id, window(7, 600, 720)).expect(201);
    const db = await t.connect();
    try {
      await expect(
        db.query(
          `INSERT INTO court_maintenances (court_id, start_at, end_at, reason, created_by)
           VALUES ($1, $2, $3, 'psql', $4)`,
          [court.id, window(7, 660, 690).startAt, window(7, 660, 690).endAt, admin.id],
        ),
      ).rejects.toMatchObject({ code: '23P01', constraint: 'court_maintenances_no_overlap' });
    } finally {
      await db.end();
    }
  });
});

describe('cancelling', () => {
  it('cancels a scheduled window once; a second cancel changes nothing', async () => {
    const court = await createCourt(t.prisma);
    const created = body(await schedule(court.id, window(3, 600, 720)).expect(201)) as Maintenance;
    const first = body(
      await api('post', `/admin/maintenances/${created.id}/cancel`).expect(200),
    ) as Maintenance;
    expect(first).toMatchObject({ state: 'CANCELLED', cancelledAt: expect.any(String) as unknown });
    const second = body(
      await api('post', `/admin/maintenances/${created.id}/cancel`).expect(200),
    ) as Maintenance;
    expect(second.cancelledAt).toBe(first.cancelledAt);
    expect(await t.prisma.courtMaintenance.count({ where: { id: created.id } })).toBe(1);
  });

  it('logs the cancellation once, not a repeated cancel', async () => {
    const court = await createCourt(t.prisma);
    const created = body(await schedule(court.id, window(3, 600, 720)).expect(201)) as Maintenance;
    const cancel = () => api('post', `/admin/maintenances/${created.id}/cancel`).expect(200);
    expect(await loggedDuring(cancel)).toEqual(['Maintenance cancelled']);
    expect(await loggedDuring(cancel)).toEqual([]);
  });

  it('cancels a window in progress and refuses one that ended', async () => {
    const court = await createCourt(t.prisma);
    const slot = Math.floor(Date.now() / 1_800_000) * 1_800_000;
    const running = body(
      await schedule(court.id, {
        startAt: new Date(slot).toISOString(),
        endAt: new Date(slot + 3_600_000).toISOString(),
      }).expect(201),
    ) as Maintenance;
    expect(
      (
        body(
          await api('post', `/admin/maintenances/${running.id}/cancel`).expect(200),
        ) as Maintenance
      ).state,
    ).toBe('CANCELLED');
    const ended = await t.prisma.courtMaintenance.create({
      data: {
        courtId: court.id,
        startAt: new Date(slot - 7_200_000),
        endAt: new Date(slot - 3_600_000),
        reason: 'Đã xong',
        createdById: admin.id,
      },
    });
    const response = await api('post', `/admin/maintenances/${ended.id}/cancel`).expect(409);
    expect(code(response)).toBe(ErrorCode.MaintenanceEnded);
    expect(
      (await t.prisma.courtMaintenance.findUniqueOrThrow({ where: { id: ended.id } })).cancelledAt,
    ).toBeNull();
  });

  it('answers 404 for an unknown or malformed id', async () => {
    await api('post', '/admin/maintenances/6b3a2f1e-9d4c-4e8b-a1f2-3c4d5e6f7a8b/cancel').expect(
      404,
    );
    await api('post', '/admin/maintenances/abc/cancel').expect(404);
  });

  it('two cancels at the same moment both answer 200 with one cancellation time', async () => {
    const court = await createCourt(t.prisma);
    const created = body(await schedule(court.id, window(3, 900, 960)).expect(201)) as Maintenance;
    const blocker = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM courts WHERE id = $1 FOR UPDATE', [court.id]);
      const first = api('post', `/admin/maintenances/${created.id}/cancel`).then((r) => r);
      await waitForLockWaiters(blocker, 1);
      const second = api('post', `/admin/maintenances/${created.id}/cancel`).then((r) => r);
      await waitForLockWaiters(blocker, 2);
      await blocker.query('COMMIT');
      const [a, b] = await Promise.all([first, second]);
      expect([a.status, b.status]).toEqual([200, 200]);
      expect((body(a) as Maintenance).cancelledAt).toBe((body(b) as Maintenance).cancelledAt);
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      await blocker.end();
    }
  });
});

describe('listing and filters', () => {
  it('filters by court, Vietnam date and state, newest first', async () => {
    const court = await createCourt(t.prisma);
    // 23:00 on day 10 to 01:00 on day 11 (Vietnam time): belongs to both dates.
    const night = body(
      await schedule(court.id, window(10, 1380, 60, 11)).expect(201),
    ) as Maintenance;
    // Ends exactly at midnight: belongs to day 10 only.
    const evening = body(
      await schedule(court.id, window(10, 1200, 1380)).expect(201),
    ) as Maintenance;
    const later = body(await schedule(court.id, window(12, 600, 660)).expect(201)) as Maintenance;
    await api('post', `/admin/maintenances/${later.id}/cancel`).expect(200);

    const list = async (query: string) =>
      (
        body(
          await api('get', `/admin/maintenances?courtId=${court.id}&${query}`, staffToken).expect(
            200,
          ),
        ) as { items: Maintenance[] }
      ).items.map((item) => item.id);

    expect(await list('')).toEqual([later.id, night.id, evening.id]);
    expect(await list(`date=${vietnamDate(10)}`)).toEqual([night.id, evening.id]);
    expect(await list(`date=${vietnamDate(11)}`)).toEqual([night.id]);
    expect(await list(`date=${vietnamDate(9)}`)).toEqual([]);
    expect(await list('state=CANCELLED')).toEqual([later.id]);
    expect(await list('state=SCHEDULED')).toEqual([night.id, evening.id]);
    expect(await list('state=IN_PROGRESS')).toEqual([]);

    expect(code(await api('get', '/admin/maintenances?date=2027-02-29').expect(400))).toBe(
      ErrorCode.ValidationError,
    );
    expect(code(await api('get', '/admin/maintenances?state=DONE').expect(400))).toBe(
      ErrorCode.ValidationError,
    );
  });
});

describe('concurrency through the court lock', () => {
  it('two overlapping windows scheduled at the same moment: one 201, one 409', async () => {
    const court = await createCourt(t.prisma);
    const blocker = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM courts WHERE id = $1 FOR UPDATE', [court.id]);
      const first = schedule(court.id, window(8, 600, 720)).then((r) => r);
      await waitForLockWaiters(blocker, 1);
      const second = schedule(court.id, window(8, 660, 780)).then((r) => r);
      await waitForLockWaiters(blocker, 2);
      await blocker.query('COMMIT');
      const statuses = (await Promise.all([first, second]))
        .map((response) => response.status)
        .sort();
      expect(statuses).toEqual([201, 409]);
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      await blocker.end();
    }
    expect(
      await t.prisma.courtMaintenance.count({ where: { courtId: court.id, cancelledAt: null } }),
    ).toBe(1);
  });

  it('a window waits for a booking being written and then refuses it', async () => {
    const court = await createCourt(t.prisma);
    const range = window(9, 600, 660);
    const db = await t.connect();
    try {
      const writer = await ContractBookingWriter.begin(db);
      await writer.lockCourt(court.id);
      expect(
        await writer.checkAndInsert({
          courtId: court.id,
          createdById: admin.id,
          startAt: new Date(range.startAt),
          endAt: new Date(range.endAt),
        }),
      ).toBe('created');
      const pending = schedule(court.id, window(9, 540, 720)).then((r) => r);
      await waitForLockWaiters(db, 1);
      await writer.commit();
      const response = await pending;
      expect(response.status).toBe(409);
      expect(code(response)).toBe(ErrorCode.MaintenanceBookingConflict);
    } finally {
      await db.query('ROLLBACK').catch(() => undefined);
      await db.end();
    }
  });

  it('a booking that waits for a window sees it and books nothing', async () => {
    const court = await createCourt(t.prisma);
    const range = window(9, 900, 960);
    const blocker = await t.connect();
    const db = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM courts WHERE id = $1 FOR UPDATE', [court.id]);
      const pending = schedule(court.id, range).then((r) => r);
      await waitForLockWaiters(blocker, 1);
      const writer = await ContractBookingWriter.begin(db);
      const locked = writer.lockCourt(court.id);
      await waitForLockWaiters(blocker, 2);
      await blocker.query('COMMIT');
      expect((await pending).status).toBe(201);
      await locked;
      expect(
        await writer.checkAndInsert({
          courtId: court.id,
          createdById: admin.id,
          startAt: new Date(range.startAt),
          endAt: new Date(range.endAt),
        }),
      ).toBe('maintenance');
      await writer.rollback();
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      await db.query('ROLLBACK').catch(() => undefined);
      await blocker.end();
      await db.end();
    }
    expect(await t.prisma.booking.count({ where: { courtId: court.id } })).toBe(0);
  });
});

describe('Swagger documentation', () => {
  it.each([
    ['/api/v1/admin/maintenances', 'get', ['200', '400', '401', '403']],
    [
      '/api/v1/admin/maintenances',
      'post',
      ['201', '400', '401', '403', '404', '409', '422', '503'],
    ],
    ['/api/v1/admin/maintenances/{id}', 'get', ['200', '401', '403', '404']],
    ['/api/v1/admin/maintenances/{id}/cancel', 'post', ['200', '401', '403', '404', '409', '503']],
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
