import request from 'supertest';
import { ErrorCode } from '../src/common/errors/error-code';
import { BookingStatus, DayType, Role } from '../src/generated/prisma/enums';
import {
  type AuthTestApp,
  createAuthTestApp,
  createUser,
  login,
  type TestUser,
} from './support/auth-test-app';
import {
  atVietnam,
  createBooking,
  createCourt,
  DEMO_LIKE_SETTINGS,
  resetPrices,
  resetSettings,
  vietnamDate,
} from './support/facility-fixtures';
import { waitForLockWaiters } from './support/locks';

/**
 * Facility settings (API-46, API-47; FR-25, BR-33, BR-34; T-CFG-01, T-CFG-02) on the real
 * application and a migrated PostgreSQL schema. Bookings are inserted directly: the booking
 * module comes in M6, but the opening-hours check must already respect them.
 */

let t: AuthTestApp;
let admin: TestUser;
let adminToken: string;
let court: { id: string; name: string };

interface Settings {
  updatedAt: string;
  updatedBy: { id: string; fullName: string } | null;
  [field: string]: unknown;
}

interface Conflict {
  total: number;
  bookings: {
    id: string;
    code: string;
    courtName: string;
    startAt: string;
    endAt: string;
    status: string;
  }[];
}

beforeAll(async () => {
  t = await createAuthTestApp();
  admin = await createUser(t.prisma, { role: Role.ADMIN });
  adminToken = (await login(t, admin)).accessToken;
  court = await createCourt(t.prisma);
});

beforeEach(async () => {
  await t.prisma.booking.deleteMany();
  await resetPrices(t.prisma);
  await resetSettings(t.prisma, { openMinute: 0, closeMinute: 1440 });
});

afterAll(async () => {
  await t.close();
});

/** `null` sends no token. */
function api(method: 'get' | 'patch', token: string | null = adminToken) {
  const call = request(t.app.getHttpServer())[method]('/api/v1/admin/settings');
  return token === null ? call : call.set('Authorization', `Bearer ${token}`);
}

function body(response: request.Response): unknown {
  return response.body;
}

function code(response: request.Response): unknown {
  return (body(response) as { code?: unknown }).code;
}

async function current(): Promise<Settings> {
  return (await api('get').expect(200)).body as Settings;
}

/** A booking on `days` from today (Vietnam date), from `start` to `end` minutes of that day. */
function booking(
  days: number,
  start: number,
  end: number,
  status: BookingStatus = BookingStatus.CONFIRMED,
  extra: { holdExpiresAt?: Date; customerId?: string } = {},
) {
  const date = vietnamDate(days);
  return createBooking(t.prisma, {
    courtId: court.id,
    createdById: admin.id,
    startAt: atVietnam(date, start),
    endAt: atVietnam(date, end),
    status,
    ...extra,
  });
}

describe('permissions', () => {
  it('lets only Admins read and change the settings', async () => {
    const tokens = {
      [Role.CUSTOMER]: (await login(t, await createUser(t.prisma))).accessToken,
      [Role.STAFF]: (await login(t, await createUser(t.prisma, { role: Role.STAFF }))).accessToken,
    };
    for (const method of ['get', 'patch'] as const) {
      expect(code(await api(method, null).send({}).expect(401))).toBe(ErrorCode.Unauthorized);
      for (const token of Object.values(tokens)) {
        expect(code(await api(method, token).send({ holdMinutes: 15 }).expect(403))).toBe(
          ErrorCode.Forbidden,
        );
      }
    }
    expect(
      (await t.prisma.facilitySettings.findUniqueOrThrow({ where: { id: 1 } })).holdMinutes,
    ).toBe(10);
  });
});

describe('reading and saving (API-46, API-47)', () => {
  it('returns every setting, the time zone and who saved last', async () => {
    const response = await api('get').expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const { updatedAt, ...rest } = response.body as Settings;
    expect(rest).toEqual({
      ...DEMO_LIKE_SETTINGS,
      openMinute: 0,
      closeMinute: 1440,
      updatedBy: null,
    });
    expect(Number.isNaN(Date.parse(updatedAt))).toBe(false);
  });

  it('saves a partial change with the editor from the session and the database time', async () => {
    const before = await current();
    const response = await api('patch')
      .send({
        holdMinutes: 15,
        name: '  CourtHub   Cái Răng ',
        expectedUpdatedAt: before.updatedAt,
      })
      .expect(200);
    const saved = response.body as Settings;
    expect(saved).toMatchObject({
      holdMinutes: 15,
      name: 'CourtHub Cái Răng',
      depositPercent: 30,
      updatedBy: { id: admin.id, fullName: 'Test ADMIN' },
    });
    expect(Date.parse(saved.updatedAt)).toBeGreaterThan(Date.parse(before.updatedAt));
    const row = await t.prisma.facilitySettings.findUniqueOrThrow({ where: { id: 1 } });
    expect({ hold: row.holdMinutes, by: row.updatedById, at: row.updatedAt.toISOString() }).toEqual(
      { hold: 15, by: admin.id, at: saved.updatedAt },
    );
  });

  it('does not write when nothing changes', async () => {
    const before = await current();
    const response = await api('patch')
      .send({ holdMinutes: 10, phone: DEMO_LIKE_SETTINGS.phone })
      .expect(200);
    expect(response.body as Settings).toEqual(before);
  });

  it('checks relations on the settings as they will be (T-CFG-01)', async () => {
    await resetSettings(t.prisma, { minDurationMinutes: 60, maxDurationMinutes: 120 });
    const response = await api('patch').send({ minDurationMinutes: 150 }).expect(400);
    expect(body(response)).toMatchObject({
      code: ErrorCode.ValidationError,
      details: [
        {
          field: 'maxDurationMinutes',
          messages: ['maxDurationMinutes must not be less than minDurationMinutes'],
        },
      ],
    });
    await api('patch').send({ minDurationMinutes: 150, maxDurationMinutes: 180 }).expect(200);

    const short = await api('patch').send({ openMinute: 600, closeMinute: 630 }).expect(400);
    expect(body(short)).toMatchObject({ details: [{ field: 'closeMinute' }] });
    const reversed = await api('patch').send({ closeMinute: 120 }).expect(400);
    expect(body(reversed)).toMatchObject({
      details: [{ field: 'closeMinute', messages: ['closeMinute must be after openMinute'] }],
    });
  });

  it.each([
    [{ openMinute: 315 }, 'openMinute'],
    [{ closeMinute: 1470 }, 'closeMinute'],
    [{ depositPercent: 5 }, 'depositPercent'],
    [{ maxAdvanceDays: 61 }, 'maxAdvanceDays'],
    [{ holdMinutes: null }, 'holdMinutes'],
    [{ timezone: 'UTC' }, 'timezone'],
    [{ name: '   ' }, 'name'],
  ])('rejects %j (T-CFG-01)', async (change, field) => {
    const response = await api('patch').send(change).expect(400);
    expect(body(response)).toMatchObject({ code: ErrorCode.ValidationError, details: [{ field }] });
  });

  it('refuses a stale form instead of overwriting the newer save (409)', async () => {
    const loaded = await current();
    await api('patch').send({ holdMinutes: 20, expectedUpdatedAt: loaded.updatedAt }).expect(200);
    const response = await api('patch')
      .send({ holdMinutes: 25, expectedUpdatedAt: loaded.updatedAt })
      .expect(409);
    const saved = await current();
    expect(body(response)).toMatchObject({
      code: ErrorCode.Conflict,
      details: { updatedAt: saved.updatedAt },
    });
    expect(saved.holdMinutes).toBe(20);
  });

  it('serialises two saves of the same form: one wins, the other gets 409', async () => {
    const loaded = await current();
    const responses = await Promise.all([
      api('patch').send({ depositPercent: 40, expectedUpdatedAt: loaded.updatedAt }),
      api('patch').send({ depositPercent: 50, expectedUpdatedAt: loaded.updatedAt }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const winner = responses.find((response) => response.status === 200);
    expect((await current()).depositPercent).toBe(
      (body(winner as request.Response) as Settings).depositPercent,
    );
  });

  it('refuses an Admin who lost the role while waiting for the settings lock', async () => {
    const other = await createUser(t.prisma, { role: Role.ADMIN });
    const otherToken = (await login(t, other)).accessToken;
    const blocker = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT 1 FROM facility_settings WHERE id = 1 FOR UPDATE');
      const pending = api('patch', otherToken)
        .send({ holdMinutes: 12 })
        .then((response) => response);
      await waitForLockWaiters(blocker, 1);
      await blocker.query(
        `UPDATE users SET role = 'STAFF', token_version = token_version + 1 WHERE id = $1`,
        [other.id],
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
    expect((await current()).holdMinutes).toBe(10);
  });
});

describe('changing the opening hours (BR-34, T-CFG-02)', () => {
  it('lists the future bookings outside the new hours and changes nothing', async () => {
    const late = await booking(3, 1380, 1440);
    const early = await booking(4, 300, 360);
    await booking(3, 600, 720);
    const response = await api('patch').send({ openMinute: 330, closeMinute: 1410 }).expect(409);
    const details = response.body as { code: string; details: Conflict };
    expect(details.code).toBe(ErrorCode.OpeningHoursConflict);
    expect(details.details.total).toBe(2);
    expect(details.details.bookings.map((entry) => entry.id)).toEqual([late.id, early.id]);
    expect(details.details.bookings[0]).toEqual({
      id: late.id,
      code: late.code,
      courtName: court.name,
      startAt: atVietnam(vietnamDate(3), 1380).toISOString(),
      endAt: atVietnam(vietnamDate(3), 1440).toISOString(),
      status: BookingStatus.CONFIRMED,
    });
    expect(await current()).toMatchObject({ openMinute: 0, closeMinute: 1440 });
    expect(await t.prisma.booking.count({ where: { status: BookingStatus.CONFIRMED } })).toBe(3);
  });

  it('reads times in Vietnam time: 23:00-24:00 fits 24:00, 05:00 fits opening 05:00', async () => {
    // 23:00-24:00 local is 16:00-17:00 UTC of the same day; 05:00 local is 22:00 UTC the day before.
    await booking(2, 1380, 1440);
    await booking(2, 300, 360);
    await api('patch').send({ openMinute: 300, closeMinute: 1440 }).expect(200);
    const tooEarly = await api('patch').send({ openMinute: 330 }).expect(409);
    expect((tooEarly.body as { details: Conflict }).details.total).toBe(1);
    const tooLate = await api('patch').send({ closeMinute: 1410 }).expect(409);
    expect((tooLate.body as { details: Conflict }).details.total).toBe(1);
  });

  it('accepts hours that touch a booking: [start, end) ranges', async () => {
    await booking(2, 360, 420);
    await booking(2, 1320, 1380);
    await api('patch').send({ openMinute: 360, closeMinute: 1380 }).expect(200);
    expect(await current()).toMatchObject({ openMinute: 360, closeMinute: 1380 });
  });

  it('ignores cancelled bookings, expired holds and bookings that already ended', async () => {
    const customer = await createUser(t.prisma);
    await booking(2, 60, 120, BookingStatus.CANCELLED);
    await booking(2, 60, 120, BookingStatus.PENDING_DEPOSIT, {
      customerId: customer.id,
      holdExpiresAt: new Date(Date.now() - 60_000),
    });
    await booking(-2, 60, 120);
    await booking(-2, 1380, 1440, BookingStatus.COMPLETED);
    await api('patch').send({ openMinute: 300, closeMinute: 1380 }).expect(200);
  });

  it('counts unpaid holds that still keep the court, and checked-in bookings', async () => {
    const customer = await createUser(t.prisma);
    await booking(2, 60, 120, BookingStatus.PENDING_DEPOSIT, { customerId: customer.id });
    const response = await api('patch').send({ openMinute: 300 }).expect(409);
    expect((response.body as { details: Conflict }).details.bookings[0]?.status).toBe(
      BookingStatus.PENDING_DEPOSIT,
    );

    await t.prisma.booking.deleteMany();
    await booking(2, 60, 120, BookingStatus.CHECKED_IN);
    const checkedIn = await api('patch').send({ openMinute: 300 }).expect(409);
    expect((checkedIn.body as { details: Conflict }).details.bookings[0]?.status).toBe(
      BookingStatus.CHECKED_IN,
    );
  });

  it('lists at most 50 conflicts and gives the full count', async () => {
    const courts = [
      court,
      ...(await Promise.all(Array.from({ length: 5 }, () => createCourt(t.prisma)))),
    ];
    let created = 0;
    for (let days = 1; created < 55; days += 1) {
      for (const each of courts) {
        if (created < 55) {
          const date = vietnamDate(days);
          await createBooking(t.prisma, {
            courtId: each.id,
            createdById: admin.id,
            startAt: atVietnam(date, 60),
            endAt: atVietnam(date, 120),
            status: BookingStatus.CONFIRMED,
          });
          created += 1;
        }
      }
    }
    const response = await api('patch').send({ openMinute: 300 }).expect(409);
    const { details } = response.body as { details: Conflict };
    expect(details.total).toBe(55);
    expect(details.bookings).toHaveLength(50);
  });

  it('refuses hours the price table does not cover, naming the day types (422)', async () => {
    await resetPrices(t.prisma, [
      { dayType: DayType.WEEKDAY, startMinute: 300, endMinute: 1440 },
      { dayType: DayType.WEEKEND, startMinute: 300, endMinute: 1440 },
      { dayType: DayType.HOLIDAY, startMinute: 300, endMinute: 1380 },
    ]);
    await resetSettings(t.prisma, { openMinute: 300, closeMinute: 1380 });
    const late = await api('patch').send({ closeMinute: 1440 }).expect(422);
    expect(body(late)).toMatchObject({
      code: ErrorCode.PriceTableIncomplete,
      details: { dayTypes: [DayType.HOLIDAY], openingHours: '05:00-24:00' },
    });
    const early = await api('patch').send({ openMinute: 270 }).expect(422);
    expect(body(early)).toMatchObject({
      details: { dayTypes: [DayType.WEEKDAY, DayType.WEEKEND, DayType.HOLIDAY] },
    });
    expect(await current()).toMatchObject({ openMinute: 300, closeMinute: 1380 });
  });

  it('does not check hours or prices when only other settings change', async () => {
    await booking(2, 60, 120);
    await resetPrices(t.prisma, []);
    await api('patch').send({ cancelCutoffHours: 12 }).expect(200);
  });

  it('writes nothing when the settings row stays locked too long (503)', async () => {
    const before = await current();
    const blocker = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT 1 FROM facility_settings WHERE id = 1 FOR UPDATE');
      const response = await api('patch').send({ holdMinutes: 30 });
      // lock_timeout (3 s) ends the wait: nothing is written, 503 SERVICE_BUSY.
      expect(response.status).toBe(503);
      expect(code(response)).toBe(ErrorCode.ServiceBusy);
    } finally {
      await blocker.query('ROLLBACK');
      await blocker.end();
    }
    expect(await current()).toEqual(before);
  });
});

describe('Swagger documentation', () => {
  it('documents the statuses of both endpoints', async () => {
    const document = (await request(t.app.getHttpServer()).get('/api/docs-json').expect(200))
      .body as { paths: Record<string, Record<string, { responses: object }>> };
    expect(
      Object.keys(document.paths['/api/v1/admin/settings']?.get?.responses ?? {}).sort(),
    ).toEqual(['200', '401', '403', '404']);
    expect(
      Object.keys(document.paths['/api/v1/admin/settings']?.patch?.responses ?? {}).sort(),
    ).toEqual(['200', '400', '401', '403', '404', '409', '422', '503']);
  });
});
