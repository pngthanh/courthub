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
import { nextVietnamDateOn } from './support/booking-writer';
import {
  atVietnam,
  createBooking,
  createCourt,
  resetSettings,
  vietnamDate,
} from './support/facility-fixtures';
import { waitForLockWaiters } from './support/locks';
import { loggedDuring } from './support/logged';
import { uncoveredDayTypes } from '../src/modules/facility-settings/settings-rules';

/**
 * Price list, holidays and quotes (M5) on the real application and PostgreSQL: the acceptance
 * cases, stale editors, the shared settings lock with the opening-hours change, consistent
 * reads while an Admin saves, and booking snapshots that never change.
 */

let t: AuthTestApp;
let admin: TestUser;
let adminToken: string;
let staffToken: string;
let customerToken: string;

const WEEKDAY_BANDS = [
  { startMinute: 0, endMinute: 960, pricePerHour: 60_000 },
  { startMinute: 960, endMinute: 1440, pricePerHour: 100_000 },
];
const FULL_DAY = (pricePerHour: number) => [{ startMinute: 0, endMinute: 1440, pricePerHour }];

interface DayTypePrices {
  dayType: DayType;
  version: string;
  bands: { startMinute: number; endMinute: number; pricePerHour: number }[];
}
interface PriceTable {
  openMinute: number;
  closeMinute: number;
  dayTypes: DayTypePrices[];
}
interface Quote {
  dayType: DayType;
  holidayName: string | null;
  segments: { startAt: string; endAt: string; pricePerHour: number; amount: number }[];
  totalAmount: number;
  depositAmount: number;
  remainingAmount: number;
}

/** The demo price list of the seed (weekday 60,000/100,000, weekend and holiday 100,000). */
async function resetDemoPrices(): Promise<void> {
  await t.prisma.priceRule.deleteMany();
  await t.prisma.priceRule.createMany({
    data: [
      ...WEEKDAY_BANDS.map((band) => ({ dayType: DayType.WEEKDAY, ...band })),
      ...FULL_DAY(100_000).map((band) => ({ dayType: DayType.WEEKEND, ...band })),
      ...FULL_DAY(100_000).map((band) => ({ dayType: DayType.HOLIDAY, ...band })),
    ],
  });
}

beforeAll(async () => {
  t = await createAuthTestApp();
  admin = await createUser(t.prisma, { role: Role.ADMIN });
  adminToken = (await login(t, admin)).accessToken;
  staffToken = (await login(t, await createUser(t.prisma, { role: Role.STAFF }))).accessToken;
  customerToken = (await login(t, await createUser(t.prisma))).accessToken;
});

beforeEach(async () => {
  await resetSettings(t.prisma);
  await resetDemoPrices();
  await t.prisma.holiday.deleteMany();
});

afterAll(async () => {
  await t.close();
});

function api(
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
  path: string,
  token: string | null = adminToken,
) {
  const call = request(t.app.getHttpServer())[method](`/api/v1${path}`);
  return token === null ? call : call.set('Authorization', `Bearer ${token}`);
}

function body(response: request.Response): unknown {
  return response.body;
}

function code(response: request.Response): unknown {
  return (body(response) as { code?: unknown }).code;
}

/** Relative dates (E2E): the next Wednesday / Saturday in Vietnam, at least two days ahead. */
const wednesday = (): string => nextVietnamDateOn(3);
const saturday = (): string => nextVietnamDateOn(6);

async function table(): Promise<PriceTable> {
  return body(await api('get', '/admin/price-rules').expect(200)) as PriceTable;
}

async function versionOf(dayType: DayType): Promise<string> {
  return (await table()).dayTypes.find((entry) => entry.dayType === dayType)?.version ?? '';
}

function save(dayType: DayType, expectedVersion: string, bands: object[], token = adminToken) {
  return api('put', `/admin/price-rules/${dayType}`, token).send({ expectedVersion, bands });
}

function quote(date: string, startTime: string, endTime: string, token = customerToken) {
  return api('post', '/pricing/quote', token).send({ date, startTime, endTime });
}

describe('price list', () => {
  it('is for admins only', async () => {
    for (const token of [staffToken, customerToken]) {
      await api('get', '/admin/price-rules', token).expect(403);
      await save(DayType.WEEKDAY, 'a'.repeat(64), WEEKDAY_BANDS, token).expect(403);
    }
    await api('get', '/admin/price-rules', null).expect(401);
  });

  it('shows the bands, a version per day type and the opening hours', async () => {
    const current = await table();
    expect(current).toMatchObject({ openMinute: 300, closeMinute: 1380 });
    expect(current.dayTypes.map((entry) => entry.dayType)).toEqual([
      'WEEKDAY',
      'WEEKEND',
      'HOLIDAY',
    ]);
    expect(current.dayTypes[0]).toMatchObject({
      bands: WEEKDAY_BANDS,
      version: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown,
    });
  });

  it('replaces one day type, leaves the others, and gives a new version', async () => {
    const before = await table();
    const bands = [
      { startMinute: 0, endMinute: 600, pricePerHour: 50_000 },
      { startMinute: 600, endMinute: 1080, pricePerHour: 70_000 },
      { startMinute: 1080, endMinute: 1440, pricePerHour: 120_000 },
    ];
    const after = body(
      await save(DayType.WEEKDAY, before.dayTypes[0]?.version ?? '', bands).expect(200),
    ) as PriceTable;
    expect(after.dayTypes[0]?.bands).toEqual(bands);
    expect(after.dayTypes[0]?.version).not.toBe(before.dayTypes[0]?.version);
    expect(after.dayTypes.slice(1)).toEqual(before.dayTypes.slice(1));
    expect(await t.prisma.priceRule.count({ where: { dayType: DayType.WEEKDAY } })).toBe(3);
  });

  it('accepts bands that only cover the opening hours, and bands beyond them', async () => {
    await save(DayType.WEEKEND, await versionOf(DayType.WEEKEND), [
      { startMinute: 300, endMinute: 1380, pricePerHour: 90_000 },
    ]).expect(200);
    await save(DayType.WEEKEND, await versionOf(DayType.WEEKEND), FULL_DAY(110_000)).expect(200);
  });

  it('refuses a stale editor, also when a band was only removed', async () => {
    const loaded = await versionOf(DayType.WEEKDAY);
    // Someone merges the two bands into one (a band disappears).
    await save(DayType.WEEKDAY, loaded, FULL_DAY(80_000)).expect(200);
    const response = await save(DayType.WEEKDAY, loaded, WEEKDAY_BANDS).expect(409);
    expect(body(response)).toMatchObject({
      code: ErrorCode.Conflict,
      details: { dayType: 'WEEKDAY', version: await versionOf(DayType.WEEKDAY) },
    });
    expect((await table()).dayTypes[0]?.bands).toEqual(FULL_DAY(80_000));
  });

  it('answers 200 without a write for the same bands', async () => {
    const version = await versionOf(DayType.WEEKDAY);
    const before = await t.prisma.priceRule.findMany({
      where: { dayType: DayType.WEEKDAY },
      orderBy: { startMinute: 'asc' },
    });
    await save(DayType.WEEKDAY, version, [...WEEKDAY_BANDS].reverse()).expect(200);
    const after = await t.prisma.priceRule.findMany({
      where: { dayType: DayType.WEEKDAY },
      orderBy: { startMinute: 'asc' },
    });
    expect(after.map((rule) => rule.id)).toEqual(before.map((rule) => rule.id));
  });

  it('logs a save only when the prices changed', async () => {
    const same = await versionOf(DayType.WEEKDAY);
    expect(
      await loggedDuring(() => save(DayType.WEEKDAY, same, WEEKDAY_BANDS).expect(200)),
    ).toEqual([]);
    expect(
      await loggedDuring(() => save(DayType.WEEKDAY, same, FULL_DAY(70_000)).expect(200)),
    ).toEqual(['Price list saved']);
  });

  it('reports every invalid band at once and writes nothing', async () => {
    const response = await save(DayType.WEEKDAY, await versionOf(DayType.WEEKDAY), [
      { startMinute: 0, endMinute: 990, pricePerHour: 60_000 },
      { startMinute: 960, endMinute: 1440, pricePerHour: 100_500 },
      { startMinute: 15, endMinute: 30, pricePerHour: 0 },
    ]).expect(400);
    const fields = (body(response) as { details: { field: string }[] }).details
      .map((entry) => entry.field)
      .sort();
    expect(fields).toEqual(
      [
        'bands.1.pricePerHour',
        'bands.1.startMinute',
        'bands.2.pricePerHour',
        'bands.2.startMinute',
      ].sort(),
    );
    expect((await table()).dayTypes[0]?.bands).toEqual(WEEKDAY_BANDS);
    await save(DayType.WEEKDAY, 'x', WEEKDAY_BANDS).expect(400);
    expect(
      code(
        await api('put', '/admin/price-rules/SUNDAY')
          .send({ expectedVersion: 'a'.repeat(64), bands: WEEKDAY_BANDS })
          .expect(400),
      ),
    ).toBe(ErrorCode.ValidationError);
  });

  it('refuses a list that leaves part of the opening hours without a price (422)', async () => {
    const response = await save(DayType.HOLIDAY, await versionOf(DayType.HOLIDAY), [
      { startMinute: 300, endMinute: 900, pricePerHour: 100_000 },
      { startMinute: 960, endMinute: 1320, pricePerHour: 100_000 },
    ]).expect(422);
    expect(body(response)).toMatchObject({
      code: ErrorCode.PriceTableIncomplete,
      details: {
        dayTypes: ['HOLIDAY'],
        openingHours: '05:00-23:00',
        gaps: [
          { startMinute: 900, endMinute: 960 },
          { startMinute: 1320, endMinute: 1380 },
        ],
      },
    });
  });

  it('keeps the M4 rule: hours the price list does not cover are refused', async () => {
    await save(DayType.HOLIDAY, await versionOf(DayType.HOLIDAY), [
      { startMinute: 300, endMinute: 1380, pricePerHour: 100_000 },
    ]).expect(200);
    const response = await api('patch', '/admin/settings').send({ closeMinute: 1440 }).expect(422);
    expect(body(response)).toMatchObject({
      code: ErrorCode.PriceTableIncomplete,
      details: { dayTypes: ['HOLIDAY'] },
    });
  });

  it('writes nothing when the settings stay locked too long (503)', async () => {
    const blocker = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT 1 FROM facility_settings WHERE id = 1 FOR UPDATE');
      const response = await save(
        DayType.WEEKDAY,
        await versionOf(DayType.WEEKDAY),
        FULL_DAY(1_000),
      );
      expect(response.status).toBe(503);
    } finally {
      await blocker.query('ROLLBACK');
      await blocker.end();
    }
    expect((await table()).dayTypes[0]?.bands).toEqual(WEEKDAY_BANDS);
  });
});

describe('price list under concurrency (settings lock shared with M4)', () => {
  it('two admins saving from the same version: one 200, one 409, nothing lost silently', async () => {
    const loaded = await versionOf(DayType.WEEKDAY);
    const blocker = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT 1 FROM facility_settings WHERE id = 1 FOR UPDATE');
      const first = save(DayType.WEEKDAY, loaded, FULL_DAY(70_000)).then((r) => r);
      await waitForLockWaiters(blocker, 1);
      const second = save(DayType.WEEKDAY, loaded, FULL_DAY(90_000)).then((r) => r);
      await waitForLockWaiters(blocker, 2);
      await blocker.query('COMMIT');
      const responses = await Promise.all([first, second]);
      expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
      const winner = responses.find((response) => response.status === 200) as request.Response;
      expect((await table()).dayTypes[0]?.bands).toEqual(
        (body(winner) as PriceTable).dayTypes[0]?.bands,
      );
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      await blocker.end();
    }
  });

  it('a price save and an hours change at the same moment always leave every hour priced', async () => {
    const blocker = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT 1 FROM facility_settings WHERE id = 1 FOR UPDATE');
      // Each is valid alone; together they would leave 23:00–24:00 of holidays without a price.
      const hours = api('patch', '/admin/settings')
        .send({ closeMinute: 1440 })
        .then((r) => r);
      await waitForLockWaiters(blocker, 1);
      const prices = save(DayType.HOLIDAY, await versionOf(DayType.HOLIDAY), [
        { startMinute: 300, endMinute: 1380, pricePerHour: 100_000 },
      ]).then((r) => r);
      await waitForLockWaiters(blocker, 2);
      await blocker.query('COMMIT');
      const [hoursResponse, pricesResponse] = await Promise.all([hours, prices]);
      expect([hoursResponse.status, pricesResponse.status].sort()).toEqual([200, 422]);
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      await blocker.end();
    }
    const final = await table();
    const rules = final.dayTypes.flatMap((entry) =>
      entry.bands.map((band) => ({ dayType: entry.dayType, ...band })),
    );
    expect(uncoveredDayTypes(rules, final.openMinute, final.closeMinute)).toEqual([]);
  });

  it('refuses an Admin who lost the role while waiting for the settings', async () => {
    const other = await createUser(t.prisma, { role: Role.ADMIN });
    const otherToken = (await login(t, other)).accessToken;
    const blocker = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT 1 FROM facility_settings WHERE id = 1 FOR UPDATE');
      const pending = save(
        DayType.WEEKEND,
        await versionOf(DayType.WEEKEND),
        FULL_DAY(1_000),
        otherToken,
      ).then((r) => r);
      await waitForLockWaiters(blocker, 1);
      await blocker.query(
        `UPDATE users SET role = 'STAFF', token_version = token_version + 1 WHERE id = $1`,
        [other.id],
      );
      await blocker.query('COMMIT');
      const response = await pending;
      expect(response.status).toBe(403);
      expect(body(response)).toMatchObject({ message: 'You are no longer an active Admin' });
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      await blocker.end();
    }
    expect((await table()).dayTypes[1]?.bands).toEqual(FULL_DAY(100_000));
  });
});

describe('holidays', () => {
  it('are for admins only', async () => {
    await api('get', '/admin/holidays', staffToken).expect(403);
    await api('post', '/admin/holidays', customerToken)
      .send({ date: '2027-09-02', name: 'X' })
      .expect(403);
    await api('get', '/admin/holidays', null).expect(401);
  });

  it('adds, lists by year, renames and removes', async () => {
    await api('post', '/admin/holidays')
      .send({ date: '2027-09-02', name: ' Quốc   khánh ' })
      .expect(201);
    await api('post', '/admin/holidays')
      .send({ date: '2028-02-29', name: 'Ngày nhuận thử' })
      .expect(201);
    await api('post', '/admin/holidays')
      .send({ date: '2027-01-01', name: 'Tết Dương lịch' })
      .expect(201);

    const year = body(await api('get', '/admin/holidays?year=2027').expect(200)) as {
      year: number;
      items: object[];
    };
    expect(year).toEqual({
      year: 2027,
      items: [
        { date: '2027-01-01', name: 'Tết Dương lịch' },
        { date: '2027-09-02', name: 'Quốc khánh' },
      ],
    });
    expect(body(await api('get', '/admin/holidays?year=2028').expect(200))).toEqual({
      year: 2028,
      items: [{ date: '2028-02-29', name: 'Ngày nhuận thử' }],
    });

    expect(
      body(
        await api('patch', '/admin/holidays/2027-09-02')
          .send({ name: 'Lễ Quốc khánh' })
          .expect(200),
      ),
    ).toEqual({
      date: '2027-09-02',
      name: 'Lễ Quốc khánh',
    });
    await api('delete', '/admin/holidays/2027-09-02').expect(204);
    await api('delete', '/admin/holidays/2027-09-02').expect(404);
    await api('patch', '/admin/holidays/2027-09-02').send({ name: 'X' }).expect(404);
  });

  it('defaults to the current year in Vietnam', async () => {
    const response = body(await api('get', '/admin/holidays').expect(200)) as { year: number };
    expect(response.year).toBe(Number(vietnamDate(0).slice(0, 4)));
  });

  it('refuses duplicates, dates that do not exist and blank names', async () => {
    await api('post', '/admin/holidays').send({ date: '2027-04-30', name: 'A' }).expect(201);
    expect(
      code(
        await api('post', '/admin/holidays').send({ date: '2027-04-30', name: 'B' }).expect(409),
      ),
    ).toBe(ErrorCode.HolidayExists);
    for (const payload of [
      { date: '2027-02-29', name: 'A' },
      { date: '2027-04-31', name: 'A' },
      { date: '30/04/2027', name: 'A' },
      { date: '2027-05-01', name: '   ' },
      { date: '2027-05-01', name: 'A\u0000' },
    ]) {
      expect(code(await api('post', '/admin/holidays').send(payload).expect(400))).toBe(
        ErrorCode.ValidationError,
      );
    }
    await api('delete', '/admin/holidays/2027-02-30').expect(404);
    await api('delete', "/admin/holidays/2027-01-01' OR '1'='1").expect(404);
  });

  it('two admins adding the same date at the same moment: one 201, one 409', async () => {
    const responses = await Promise.all([
      api('post', '/admin/holidays').send({ date: '2027-12-24', name: 'A' }),
      api('post', '/admin/holidays').send({ date: '2027-12-24', name: 'B' }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await t.prisma.holiday.count()).toBe(1);
  });
});

describe('quotes', () => {
  it('acceptance: weekday 15:30–16:30 is 30,000 + 50,000 = 80,000 đ, deposit 24,000, rest 56,000', async () => {
    const date = wednesday();
    const response = body(await quote(date, '15:30', '16:30').expect(200)) as Quote;
    expect(response).toMatchObject({
      dayType: 'WEEKDAY',
      holidayName: null,
      totalAmount: 80_000,
      depositAmount: 24_000,
      remainingAmount: 56_000,
    });
    expect(response.segments).toEqual([
      {
        startAt: atVietnam(date, 930).toISOString(),
        endAt: atVietnam(date, 960).toISOString(),
        pricePerHour: 60_000,
        amount: 30_000,
      },
      {
        startAt: atVietnam(date, 960).toISOString(),
        endAt: atVietnam(date, 990).toISOString(),
        pricePerHour: 100_000,
        amount: 50_000,
      },
    ]);
  });

  it('acceptance: the same time on a weekend is 100,000 đ, deposit 30,000 đ', async () => {
    expect(body(await quote(saturday(), '15:30', '16:30').expect(200))).toMatchObject({
      dayType: 'WEEKEND',
      totalAmount: 100_000,
      depositAmount: 30_000,
      remainingAmount: 70_000,
    });
  });

  it('a holiday on a Saturday is priced as a holiday', async () => {
    const date = saturday();
    await save(DayType.HOLIDAY, await versionOf(DayType.HOLIDAY), FULL_DAY(150_000)).expect(200);
    await api('post', '/admin/holidays').send({ date, name: 'Lễ thử' }).expect(201);
    expect(body(await quote(date, '15:30', '16:30', staffToken).expect(200))).toMatchObject({
      dayType: 'HOLIDAY',
      holidayName: 'Lễ thử',
      totalAmount: 150_000,
      depositAmount: 45_000,
    });
  });

  it('every signed-in role may ask; visitors may not; nothing is written', async () => {
    const counts = async () => [await t.prisma.booking.count(), await t.prisma.payment.count()];
    const before = await counts();
    for (const token of [customerToken, staffToken, adminToken]) {
      await quote(wednesday(), '10:00', '11:00', token).expect(200);
    }
    await api('post', '/pricing/quote', null)
      .send({ date: wednesday(), startTime: '10:00', endTime: '11:00' })
      .expect(401);
    expect(await counts()).toEqual(before);
  });

  it('prices up to 24:00 when the facility is open until midnight', async () => {
    await resetSettings(t.prisma, { closeMinute: 1440 });
    const date = wednesday();
    const response = body(await quote(date, '23:00', '24:00').expect(200)) as Quote;
    expect(response.segments[0]).toMatchObject({
      endAt: atVietnam(date, 1440).toISOString(),
      amount: 100_000,
    });
  });

  it.each([
    [
      'before opening',
      '04:30',
      '05:30',
      ErrorCode.OutsideOpeningHours,
      { openingHours: '05:00-23:00' },
    ],
    [
      'after closing',
      '22:30',
      '23:30',
      ErrorCode.OutsideOpeningHours,
      { openingHours: '05:00-23:00' },
    ],
    [
      'too short',
      '10:00',
      '10:30',
      ErrorCode.DurationOutOfRange,
      { minDurationMinutes: 60, maxDurationMinutes: 180 },
    ],
    [
      'too long',
      '10:00',
      '13:30',
      ErrorCode.DurationOutOfRange,
      { minDurationMinutes: 60, maxDurationMinutes: 180 },
    ],
  ])('refuses a time %s (422)', async (_label, start, end, errorCode, details) => {
    expect(body(await quote(wednesday(), start, end).expect(422))).toMatchObject({
      code: errorCode,
      details,
    });
  });

  it('refuses past dates and dates more than a year ahead, and bad input', async () => {
    expect(code(await quote(vietnamDate(-1), '10:00', '11:00').expect(422))).toBe(
      ErrorCode.QuoteDateOutOfRange,
    );
    expect(code(await quote(vietnamDate(366), '10:00', '11:00').expect(422))).toBe(
      ErrorCode.QuoteDateOutOfRange,
    );
    await quote(vietnamDate(365), '10:00', '11:00').expect(200);
    await quote(vietnamDate(0), '10:00', '11:00').expect(200);
    expect(code(await quote(wednesday(), '11:00', '10:00').expect(400))).toBe(
      ErrorCode.ValidationError,
    );
    expect(code(await quote(wednesday(), '10:15', '11:15').expect(400))).toBe(
      ErrorCode.ValidationError,
    );
    expect(code(await quote('2027-02-29', '10:00', '11:00').expect(400))).toBe(
      ErrorCode.ValidationError,
    );
    await api('post', '/pricing/quote')
      .send({ date: wednesday(), startTime: '10:00', endTime: '11:00', totalAmount: 1 })
      .expect(400);
  });

  it('reports a price list with a gap instead of pricing it at 0', async () => {
    // Inconsistent data written behind the API's back (the API itself refuses such a list).
    await t.prisma.priceRule.deleteMany({ where: { dayType: DayType.WEEKDAY } });
    await t.prisma.priceRule.create({
      data: { dayType: DayType.WEEKDAY, startMinute: 0, endMinute: 960, pricePerHour: 60_000 },
    });
    expect(body(await quote(wednesday(), '15:30', '16:30').expect(422))).toMatchObject({
      code: ErrorCode.PriceTableIncomplete,
      details: { dayTypes: ['WEEKDAY'], gaps: [{ startMinute: 960, endMinute: 990 }] },
    });
  });

  it('serves the hours a quote form needs, and nothing more', async () => {
    const hours = body(await api('get', '/pricing/hours', customerToken).expect(200)) as Record<
      string,
      unknown
    >;
    expect(Object.keys(hours).sort()).toEqual(
      [
        'closeMinute',
        'maxDurationMinutes',
        'minDurationMinutes',
        'openMinute',
        'slotMinutes',
        'timezone',
        'today',
      ].sort(),
    );
    expect(hours).toMatchObject({ openMinute: 300, closeMinute: 1380, today: vietnamDate(0) });
  });

  it('reads one consistent price list while an Admin is saving', async () => {
    const date = wednesday();
    const blocker = await t.connect();
    try {
      // An Admin's save in progress: settings locked, WEEKDAY bands replaced, not committed.
      await blocker.query('BEGIN');
      await blocker.query('SELECT 1 FROM facility_settings WHERE id = 1 FOR UPDATE');
      await blocker.query(`DELETE FROM price_rules WHERE day_type = 'WEEKDAY'`);
      await blocker.query(
        `INSERT INTO price_rules (day_type, start_minute, end_minute, price_per_hour) VALUES ('WEEKDAY', 0, 1440, 200000)`,
      );
      // Not blocked, and the old list, whole.
      expect((body(await quote(date, '15:30', '16:30').expect(200)) as Quote).totalAmount).toBe(
        80_000,
      );
      await blocker.query('COMMIT');
      expect((body(await quote(date, '15:30', '16:30').expect(200)) as Quote).totalAmount).toBe(
        200_000,
      );
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      await blocker.end();
    }
  });
});

describe('bookings keep their price', () => {
  it('a booking keeps its snapshot and amounts when prices, holidays and the deposit change', async () => {
    const court = await createCourt(t.prisma);
    const date = wednesday();
    const quoted = body(await quote(date, '15:30', '16:30').expect(200)) as Quote;
    const booking = await t.prisma.booking.update({
      where: {
        id: (
          await createBooking(t.prisma, {
            courtId: court.id,
            createdById: admin.id,
            startAt: atVietnam(date, 930),
            endAt: atVietnam(date, 990),
            status: BookingStatus.CONFIRMED,
          })
        ).id,
      },
      data: {
        pricingSnapshot: { dayType: quoted.dayType, segments: quoted.segments },
        totalAmount: quoted.totalAmount,
        depositAmount: quoted.depositAmount,
      },
    });

    await save(DayType.WEEKDAY, await versionOf(DayType.WEEKDAY), FULL_DAY(300_000)).expect(200);
    await api('post', '/admin/holidays').send({ date, name: 'Lễ mới' }).expect(201);
    await api('patch', '/admin/settings').send({ depositPercent: 50 }).expect(200);

    const after = await t.prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(after.pricingSnapshot).toEqual(booking.pricingSnapshot);
    expect([after.totalAmount, after.depositAmount, after.updatedAt]).toEqual([
      80_000,
      24_000,
      booking.updatedAt,
    ]);
    // A new quote for the same time uses the new data.
    expect(body(await quote(date, '15:30', '16:30').expect(200))).toMatchObject({
      dayType: 'HOLIDAY',
      depositAmount: 50_000,
    });
  });
});

describe('Swagger documentation', () => {
  it.each([
    ['/api/v1/admin/price-rules', 'get', ['200', '401', '403', '404']],
    [
      '/api/v1/admin/price-rules/{dayType}',
      'put',
      ['200', '400', '401', '403', '404', '409', '422', '503'],
    ],
    ['/api/v1/admin/holidays', 'get', ['200', '400', '401', '403']],
    ['/api/v1/admin/holidays', 'post', ['201', '400', '401', '403', '409', '503']],
    ['/api/v1/admin/holidays/{date}', 'patch', ['200', '400', '401', '403', '404']],
    ['/api/v1/admin/holidays/{date}', 'delete', ['204', '401', '403', '404']],
    ['/api/v1/pricing/hours', 'get', ['200', '401', '403', '404']],
    ['/api/v1/pricing/quote', 'post', ['200', '400', '401', '403', '404', '422']],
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
