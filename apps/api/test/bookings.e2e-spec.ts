import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { ErrorCode } from '../src/common/errors/error-code';
import { AppConfigService } from '../src/config/app-config.service';
import { BookingStatus, CourtStatus, Role, UserStatus } from '../src/generated/prisma/enums';
import { JWT_AUDIENCE, JWT_ISSUER } from '../src/modules/auth/auth.constants';
import { BOOKING_CODE_PATTERN } from '../src/modules/bookings/booking-rules';
import {
  type AuthTestApp,
  createAuthTestApp,
  createUser,
  login,
  type TestUser,
} from './support/auth-test-app';
import {
  apiCall,
  book,
  postBooking,
  quoteOf,
  resetDemoPrices,
  rowCounts,
  type Slot,
} from './support/booking-api';
import { nextVietnamDateOn } from './support/booking-writer';
import {
  atVietnam,
  createBooking,
  createCourt,
  resetSettings,
  vietnamDate,
} from './support/facility-fixtures';

/**
 * Online booking (M6) on the real application and PostgreSQL: the booking and every row that
 * goes with it, each refusal (and that it leaves nothing behind), roles, the customer's own
 * bookings and the snapshot that never changes. Concurrency: booking-concurrency.e2e-spec.ts.
 */

let t: AuthTestApp;
let adminToken: string;
let staffToken: string;

beforeAll(async () => {
  t = await createAuthTestApp();
  adminToken = (await login(t, await createUser(t.prisma, { role: Role.ADMIN }))).accessToken;
  staffToken = (await login(t, await createUser(t.prisma, { role: Role.STAFF }))).accessToken;
});

beforeEach(async () => {
  await resetSettings(t.prisma);
  await resetDemoPrices(t.prisma);
  await t.prisma.holiday.deleteMany();
});

afterAll(async () => {
  await t.close();
});

interface Customer extends TestUser {
  token: string;
}

async function newCustomer(): Promise<Customer> {
  const user = await createUser(t.prisma);
  return { ...user, token: (await login(t, user)).accessToken };
}

const wednesday = (): string => nextVietnamDateOn(3);

async function slotOn(date: string, startTime = '15:30', endTime = '16:30'): Promise<Slot> {
  const court = await createCourt(t.prisma);
  return { courtId: court.id, date, startTime, endTime };
}

function body(response: request.Response): Record<string, unknown> {
  return response.body as Record<string, unknown>;
}

describe('creating a booking', () => {
  it('acceptance: weekday 15:30–16:30 waits for a 24,000 đ deposit and owes 80,000 đ', async () => {
    const customer = await newCustomer();
    const slot = await slotOn(wednesday());
    const before = await rowCounts(t.prisma);
    const key = randomUUID();
    const response = await book(t, customer.token, slot, key);
    expect(response.status).toBe(201);
    const booking = body(response);
    expect(booking).toMatchObject({
      status: 'PENDING_DEPOSIT',
      source: 'ONLINE',
      court: { id: slot.courtId },
      date: slot.date,
      startTime: '15:30',
      endTime: '16:30',
      startAt: atVietnam(slot.date, 930).toISOString(),
      endAt: atVietnam(slot.date, 990).toISOString(),
      totalAmount: 80_000,
      depositAmount: 24_000,
      paidAmount: 0,
      amountDue: 80_000,
      depositDue: 24_000,
      refundPercent: 100,
      cancelDeadlineAt: new Date(
        atVietnam(slot.date, 930).getTime() - 24 * 3_600_000,
      ).toISOString(),
      holdActive: true,
      pricing: {
        dayType: 'WEEKDAY',
        holidayName: null,
        depositPercent: 30,
        segments: [
          { pricePerHour: 60_000, amount: 30_000 },
          { pricePerHour: 100_000, amount: 50_000 },
        ],
      },
    });
    expect(booking.code).toMatch(BOOKING_CODE_PATTERN);
    // Hold: 10 minutes after the decision time, which is also the creation time.
    expect(
      Date.parse(booking.holdExpiresAt as string) - Date.parse(booking.createdAt as string),
    ).toBe(10 * 60_000);
    expect(booking).not.toHaveProperty('contactPhone');

    const row = await t.prisma.booking.findUniqueOrThrow({ where: { id: booking.id as string } });
    expect(row).toMatchObject({
      customerId: customer.id,
      createdById: customer.id,
      contactName: 'Test CUSTOMER',
      contactPhone: customer.phone,
      status: BookingStatus.PENDING_DEPOSIT,
      paidAmount: 0,
      cancelledAt: null,
      checkedInAt: null,
    });
    expect(row.pricingSnapshot).toMatchObject({
      dayType: 'WEEKDAY',
      totalAmount: 80_000,
      depositAmount: 24_000,
    });
    const history = await t.prisma.bookingStatusHistory.findMany({ where: { bookingId: row.id } });
    expect(history).toEqual([
      expect.objectContaining({
        fromStatus: null,
        toStatus: BookingStatus.PENDING_DEPOSIT,
        actorType: 'USER',
        changedById: customer.id,
        reasonCode: 'BOOKING_CREATED',
        createdAt: row.createdAt,
      }),
    ]);
    const stored = await t.prisma.idempotencyKey.findUniqueOrThrow({
      where: { userId_key: { userId: customer.id, key } },
    });
    expect(stored).toMatchObject({ responseStatus: 201, responseBody: booking });
    expect(stored.requestHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.expiresAt.getTime() - stored.createdAt.getTime()).toBe(24 * 3_600_000);
    expect(await rowCounts(t.prisma)).toEqual({
      bookings: before.bookings + 1,
      histories: before.histories + 1,
      keys: before.keys + 1,
      payments: before.payments,
    });
  });

  it('ends a hold at the start when the start is closer than holdMinutes', async () => {
    await resetSettings(t.prisma, {
      openMinute: 0,
      closeMinute: 1440,
      minDurationMinutes: 30,
      minLeadMinutes: 0,
      holdMinutes: 30,
    });
    const customer = await newCustomer();
    const availability = body(
      await apiCall(t, 'get', `/availability?date=${vietnamDate(0)}`, customer.token).expect(200),
    ) as { earliestStartAt: string };
    const start = new Date(availability.earliestStartAt);
    const local = new Date(start.getTime() + 7 * 3_600_000);
    const date = local.toISOString().slice(0, 10);
    const startMinute = local.getUTCHours() * 60 + local.getUTCMinutes();
    const time = (minute: number) =>
      `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    const slot = await slotOn(date, time(startMinute), time(startMinute + 30));
    const booking = body(await book(t, customer.token, slot));
    expect(booking).toMatchObject({
      status: 'PENDING_DEPOSIT',
      holdExpiresAt: start.toISOString(),
    });
  });

  it.each([
    ['customerId', { customerId: randomUUID() }],
    ['source', { source: 'COUNTER' }],
    ['status', { status: 'CONFIRMED' }],
    ['paidAmount', { paidAmount: 80_000 }],
    ['totalAmount', { totalAmount: 1_000 }],
    ['pricingSnapshot', { pricingSnapshot: {} }],
    ['holdExpiresAt', { holdExpiresAt: '2099-01-01T00:00:00Z' }],
    ['createdById', { createdById: randomUUID() }],
  ])('refuses a client-chosen %s (400) and writes nothing', async (_field, extra) => {
    const customer = await newCustomer();
    const slot = await slotOn(wednesday());
    const quote = await quoteOf(t, customer.token, slot);
    const before = await rowCounts(t.prisma);
    const response = await apiCall(t, 'post', '/bookings', customer.token)
      .set('Idempotency-Key', randomUUID())
      .send({ ...slot, expectedFingerprint: quote.fingerprint, ...extra })
      .expect(400);
    expect(body(response).code).toBe(ErrorCode.ValidationError);
    expect(await rowCounts(t.prisma)).toEqual(before);
  });

  it.each([
    ['a missing key', undefined],
    ['a short key', 'abc'],
    ['a key with spaces', 'not a valid key at all'],
    ['a key of 65 characters', 'a'.repeat(65)],
  ])('refuses %s (400 IDEMPOTENCY_KEY_INVALID)', async (_label, key) => {
    const customer = await newCustomer();
    const slot = await slotOn(wednesday());
    const quote = await quoteOf(t, customer.token, slot);
    const call = apiCall(t, 'post', '/bookings', customer.token);
    const response = await (key === undefined ? call : call.set('Idempotency-Key', key))
      .send({ ...slot, expectedFingerprint: quote.fingerprint })
      .expect(400);
    expect(body(response).code).toBe(ErrorCode.IdempotencyKeyInvalid);
    expect(await t.prisma.booking.count({ where: { courtId: slot.courtId } })).toBe(0);
  });

  it.each([
    ['off the half-hour grid', { startTime: '15:15' }],
    ['ending before it starts', { startTime: '16:30', endTime: '15:30' }],
    ['starting at 24:00', { startTime: '24:00', endTime: '24:00' }],
    ['on a date that does not exist', { date: '2027-02-30' }],
    ['with a court id that is not a UUID', { courtId: 'C01' }],
    ['with a short fingerprint', { expectedFingerprint: 'abc' }],
  ])('refuses a request %s (400)', async (_label, change) => {
    const customer = await newCustomer();
    const slot = await slotOn(wednesday());
    const quote = await quoteOf(t, customer.token, slot);
    await apiCall(t, 'post', '/bookings', customer.token)
      .set('Idempotency-Key', randomUUID())
      .send({ ...slot, expectedFingerprint: quote.fingerprint, ...change })
      .expect(400);
  });

  it('refuses times outside the opening hours and durations outside the limits (422)', async () => {
    const customer = await newCustomer();
    const date = wednesday();
    for (const [startTime, endTime, code] of [
      ['04:30', '05:30', ErrorCode.OutsideOpeningHours],
      ['22:30', '23:30', ErrorCode.OutsideOpeningHours],
      ['10:00', '10:30', ErrorCode.DurationOutOfRange],
      ['10:00', '13:30', ErrorCode.DurationOutOfRange],
    ] as const) {
      const slot = await slotOn(date, startTime, endTime);
      const response = await postBooking(t, customer.token, slot, 'a'.repeat(64)).expect(422);
      expect(body(response).code).toBe(code);
    }
  });

  it('refuses dates before today and after the last bookable date, with the range', async () => {
    const customer = await newCustomer();
    for (const date of [vietnamDate(-1), vietnamDate(15)]) {
      const slot = await slotOn(date, '10:00', '11:00');
      const response = await postBooking(t, customer.token, slot, 'a'.repeat(64)).expect(422);
      expect(body(response)).toMatchObject({
        code: ErrorCode.BookingDateOutOfRange,
        details: { earliestDate: vietnamDate(0), latestDate: vietnamDate(14) },
      });
    }
    // The last bookable date itself is fine.
    const last = await slotOn(vietnamDate(14), '10:00', '11:00');
    expect((await book(t, customer.token, last)).status).toBe(201);
  });

  it('refuses a start inside the lead time with the earliest allowed start', async () => {
    await resetSettings(t.prisma, { openMinute: 0, closeMinute: 1440, minLeadMinutes: 1440 });
    const customer = await newCustomer();
    // Tomorrow at this time is less than 24 hours + one slot away; the day after is not.
    const slot = await slotOn(vietnamDate(1), '00:00', '01:00');
    const response = await postBooking(t, customer.token, slot, 'a'.repeat(64)).expect(422);
    expect(body(response)).toMatchObject({
      code: ErrorCode.BookingTooSoon,
      details: { minLeadMinutes: 1440, earliestStartAt: expect.any(String) as string },
    });
  });

  it('refuses an unknown court (404) and an inactive one (409)', async () => {
    const customer = await newCustomer();
    const missing: Slot = {
      courtId: randomUUID(),
      date: wednesday(),
      startTime: '10:00',
      endTime: '11:00',
    };
    expect(
      body(await postBooking(t, customer.token, missing, 'a'.repeat(64)).expect(404)),
    ).toMatchObject({
      code: ErrorCode.NotFound,
      message: 'Court not found',
    });
    const slot = await slotOn(wednesday());
    await t.prisma.court.update({
      where: { id: slot.courtId },
      data: { status: CourtStatus.INACTIVE },
    });
    expect(body(await book(t, customer.token, slot)).code).toBe(ErrorCode.CourtNotBookable);
  });

  it('refuses a slot during maintenance, accepts the adjacent one', async () => {
    const customer = await newCustomer();
    const slot = await slotOn(wednesday(), '10:00', '11:00');
    const admin = await t.prisma.user.findFirstOrThrow({ where: { role: Role.ADMIN } });
    await t.prisma.courtMaintenance.create({
      data: {
        courtId: slot.courtId,
        startAt: atVietnam(slot.date, 630),
        endAt: atVietnam(slot.date, 720),
        reason: 'Thay lưới',
        createdById: admin.id,
      },
    });
    const refused = await book(t, customer.token, slot);
    expect(refused.status).toBe(409);
    expect(body(refused)).toEqual(
      expect.objectContaining({ code: ErrorCode.CourtUnderMaintenance }),
    );
    expect(JSON.stringify(refused.body)).not.toContain('Thay lưới');
    const adjacent = await book(t, customer.token, {
      ...slot,
      startTime: '12:00',
      endTime: '13:00',
    });
    expect(adjacent.status).toBe(201);
  });

  it('refuses a slot another booking holds, accepts the adjacent ones', async () => {
    const [first, second] = [await newCustomer(), await newCustomer()];
    const slot = await slotOn(wednesday(), '15:30', '16:30');
    expect((await book(t, first.token, slot)).status).toBe(201);
    const taken = await book(t, second.token, { ...slot, startTime: '16:00', endTime: '17:00' });
    expect(taken.status).toBe(409);
    expect(body(taken)).toEqual(
      expect.objectContaining({
        code: ErrorCode.BookingSlotTaken,
        message: 'Another booking holds the court during this time',
      }),
    );
    // Nothing about the other booking leaves the API.
    expect(body(taken)).not.toHaveProperty('details');
    expect(
      (await book(t, second.token, { ...slot, startTime: '16:30', endTime: '17:30' })).status,
    ).toBe(201);
    expect(
      (await book(t, second.token, { ...slot, startTime: '14:30', endTime: '15:30' })).status,
    ).toBe(201);
  });

  it('does not let a hold that ran out block the slot, even before the job runs', async () => {
    const [first, second] = [await newCustomer(), await newCustomer()];
    const slot = await slotOn(wednesday());
    const created = body(await book(t, first.token, slot)) as { id: string };
    await t.prisma.$executeRaw`
      UPDATE bookings SET hold_expires_at = clock_timestamp() - interval '1 second'
      WHERE id = ${created.id}::uuid`;
    const response = await book(t, second.token, slot);
    expect(response.status).toBe(201);
    expect(await t.prisma.booking.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({
      status: BookingStatus.EXPIRED,
    });
    expect(
      await t.prisma.bookingStatusHistory.findMany({
        where: { bookingId: created.id, toStatus: BookingStatus.EXPIRED },
      }),
    ).toEqual([
      expect.objectContaining({
        fromStatus: BookingStatus.PENDING_DEPOSIT,
        actorType: 'SYSTEM',
        changedById: null,
        reasonCode: 'HOLD_EXPIRED',
      }),
    ]);
  });

  it('enforces the pending limit and stops counting a hold once it ran out', async () => {
    const customer = await newCustomer();
    const date = wednesday();
    const court = await createCourt(t.prisma);
    const slot = (startTime: string, endTime: string): Slot => ({
      courtId: court.id,
      date,
      startTime,
      endTime,
    });
    const first = body(await book(t, customer.token, slot('08:00', '09:00'))) as { id: string };
    expect((await book(t, customer.token, slot('09:00', '10:00'))).status).toBe(201);
    const refused = await book(t, customer.token, slot('10:00', '11:00'));
    expect(refused.status).toBe(409);
    expect(body(refused)).toMatchObject({
      code: ErrorCode.PendingLimitReached,
      details: { limit: 2 },
    });

    await t.prisma.$executeRaw`
      UPDATE bookings SET hold_expires_at = clock_timestamp() - interval '1 second'
      WHERE id = ${first.id}::uuid`;
    expect((await book(t, customer.token, slot('10:00', '11:00'))).status).toBe(201);
  });

  it('asks to confirm again when prices change after the quote, then books at the new price', async () => {
    const customer = await newCustomer();
    const slot = await slotOn(wednesday());
    const quote = await quoteOf(t, customer.token, slot);
    const prices = body(await apiCall(t, 'get', '/admin/price-rules', adminToken).expect(200)) as {
      dayTypes: { dayType: string; version: string }[];
    };
    const version = prices.dayTypes.find((entry) => entry.dayType === 'WEEKDAY')?.version;
    await apiCall(t, 'put', '/admin/price-rules/WEEKDAY', adminToken)
      .send({
        expectedVersion: version,
        bands: [{ startMinute: 0, endMinute: 1440, pricePerHour: 120_000 }],
      })
      .expect(200);

    const key = randomUUID();
    const refused = await postBooking(t, customer.token, slot, quote.fingerprint, key).expect(409);
    const fresh = body(refused) as {
      code: string;
      details: { quote: { totalAmount: number; depositAmount: number; fingerprint: string } };
    };
    expect(fresh).toMatchObject({
      code: ErrorCode.PriceChanged,
      details: { quote: { totalAmount: 120_000, depositAmount: 36_000 } },
    });
    // A refusal leaves no key: the same key may be used again (the web app uses a new one).
    expect(await t.prisma.idempotencyKey.count({ where: { userId: customer.id } })).toBe(0);
    const created = await postBooking(
      t,
      customer.token,
      slot,
      fresh.details.quote.fingerprint,
      key,
    ).expect(201);
    expect(body(created)).toMatchObject({ totalAmount: 120_000, depositAmount: 36_000 });
  });

  it('asks to confirm again when the day became a holiday after the quote', async () => {
    const customer = await newCustomer();
    const slot = await slotOn(wednesday());
    const quote = await quoteOf(t, customer.token, slot);
    await apiCall(t, 'post', '/admin/holidays', adminToken)
      .send({ date: slot.date, name: 'Lễ thử' })
      .expect(201);
    const refused = await postBooking(t, customer.token, slot, quote.fingerprint).expect(409);
    expect(body(refused)).toMatchObject({
      code: ErrorCode.PriceChanged,
      details: { quote: { dayType: 'HOLIDAY', holidayName: 'Lễ thử', totalAmount: 100_000 } },
    });
  });

  it('never changes a booking when prices, holidays or the deposit change later', async () => {
    const customer = await newCustomer();
    const slot = await slotOn(wednesday());
    const created = body(await book(t, customer.token, slot)) as { id: string };
    const before = await t.prisma.booking.findUniqueOrThrow({ where: { id: created.id } });

    const prices = body(await apiCall(t, 'get', '/admin/price-rules', adminToken).expect(200)) as {
      dayTypes: { dayType: string; version: string }[];
    };
    await apiCall(t, 'put', '/admin/price-rules/WEEKDAY', adminToken)
      .send({
        expectedVersion: prices.dayTypes.find((entry) => entry.dayType === 'WEEKDAY')?.version,
        bands: [{ startMinute: 0, endMinute: 1440, pricePerHour: 300_000 }],
      })
      .expect(200);
    await apiCall(t, 'post', '/admin/holidays', adminToken)
      .send({ date: slot.date, name: 'Lễ mới' })
      .expect(201);
    await apiCall(t, 'patch', '/admin/settings', adminToken)
      .send({ depositPercent: 50, cancelCutoffHours: 2, holdMinutes: 20 })
      .expect(200);

    expect(await t.prisma.booking.findUniqueOrThrow({ where: { id: created.id } })).toEqual(before);
    const detail = body(
      await apiCall(t, 'get', `/me/bookings/${created.id}`, customer.token).expect(200),
    );
    expect(detail).toMatchObject({
      totalAmount: 80_000,
      depositAmount: 24_000,
      pricing: { dayType: 'WEEKDAY', depositPercent: 30 },
    });
  });
});

describe('who may book', () => {
  it('only an active customer: staff and admins 403, visitors 401', async () => {
    const slot = await slotOn(wednesday());
    for (const token of [staffToken, adminToken]) {
      const quote = await quoteOf(t, token, slot);
      const response = await postBooking(t, token, slot, quote.fingerprint).expect(403);
      expect(body(response).code).toBe(ErrorCode.Forbidden);
    }
    await apiCall(t, 'post', '/bookings')
      .set('Idempotency-Key', randomUUID())
      .send(slot)
      .expect(401);
    expect(await t.prisma.booking.count({ where: { courtId: slot.courtId } })).toBe(0);
  });

  it('refuses a customer locked after signing in, and an expired token', async () => {
    const customer = await newCustomer();
    const slot = await slotOn(wednesday());
    const quote = await quoteOf(t, customer.token, slot);
    await t.prisma.user.update({
      where: { id: customer.id },
      data: { status: UserStatus.LOCKED, tokenVersion: { increment: 1 } },
    });
    const locked = await postBooking(t, customer.token, slot, quote.fingerprint);
    expect([401, 403]).toContain(locked.status);

    const other = await newCustomer();
    const secret = t.app.get(AppConfigService).jwtAccessSecret;
    const now = Math.floor(Date.now() / 1000);
    const expired = await new JwtService({ secret }).signAsync(
      { sub: other.id, ver: 0, iat: now - 1000, exp: now - 10 },
      { algorithm: 'HS256', issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
    );
    await postBooking(t, expired, slot, quote.fingerprint).expect(401);
    expect(await t.prisma.booking.count({ where: { courtId: slot.courtId } })).toBe(0);
  });
});

describe('idempotency', () => {
  it('replays the stored answer for the same key and request, without a second write', async () => {
    const customer = await newCustomer();
    const slot = await slotOn(wednesday());
    const quote = await quoteOf(t, customer.token, slot);
    const key = randomUUID();
    const first = await postBooking(t, customer.token, slot, quote.fingerprint, key).expect(201);
    const after = await rowCounts(t.prisma);

    // Prices change in between: the replay is still the original answer.
    await t.prisma.priceRule.updateMany({ data: { pricePerHour: 200_000 } });
    const again = await postBooking(t, customer.token, slot, quote.fingerprint, key).expect(201);
    expect(again.body).toEqual(first.body);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    expect(await rowCounts(t.prisma)).toEqual(after);
  });

  it('treats the same request with the UUID in capitals or the fields in another order as the same', async () => {
    const customer = await newCustomer();
    const slot = await slotOn(wednesday());
    const quote = await quoteOf(t, customer.token, slot);
    const key = randomUUID();
    const first = await postBooking(t, customer.token, slot, quote.fingerprint, key).expect(201);
    const reordered = await apiCall(t, 'post', '/bookings', customer.token)
      .set('Idempotency-Key', key)
      .send({
        expectedFingerprint: quote.fingerprint,
        endTime: slot.endTime,
        startTime: slot.startTime,
        date: slot.date,
        courtId: slot.courtId.toUpperCase(),
      })
      .expect(201);
    expect(reordered.body).toEqual(first.body);
  });

  it('refuses the same key with a different request (409) and writes nothing', async () => {
    const customer = await newCustomer();
    const slot = await slotOn(wednesday());
    const key = randomUUID();
    expect((await book(t, customer.token, slot, key)).status).toBe(201);
    const after = await rowCounts(t.prisma);
    const other = { ...slot, startTime: '18:00', endTime: '19:00' };
    const response = await book(t, customer.token, other, key);
    expect(response.status).toBe(409);
    expect(body(response).code).toBe(ErrorCode.IdempotencyKeyReused);
    expect(await rowCounts(t.prisma)).toEqual(after);
  });

  it('keeps keys per account: another customer may use the same key', async () => {
    const [first, second] = [await newCustomer(), await newCustomer()];
    const slot = await slotOn(wednesday());
    const key = randomUUID();
    const a = await book(t, first.token, slot, key);
    const b = await book(t, second.token, { ...slot, startTime: '17:00', endTime: '18:00' }, key);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(body(a).id).not.toBe(body(b).id);
  });
});

describe('my bookings', () => {
  it('lists only my bookings, newest start first, with pages and a status filter', async () => {
    const [me, someoneElse] = [await newCustomer(), await newCustomer()];
    const court = await createCourt(t.prisma);
    const early = vietnamDate(3);
    const late = vietnamDate(4);
    const a = body(
      await book(t, me.token, {
        courtId: court.id,
        date: early,
        startTime: '08:00',
        endTime: '09:00',
      }),
    ) as { id: string };
    const b = body(
      await book(t, me.token, {
        courtId: court.id,
        date: late,
        startTime: '08:00',
        endTime: '09:00',
      }),
    ) as { id: string };
    await book(t, someoneElse.token, {
      courtId: court.id,
      date: early,
      startTime: '10:00',
      endTime: '11:00',
    });
    await createBooking(t.prisma, {
      courtId: court.id,
      customerId: me.id,
      createdById: me.id,
      status: BookingStatus.COMPLETED,
      startAt: atVietnam(vietnamDate(-3), 600),
      endAt: atVietnam(vietnamDate(-3), 660),
    });

    const page = body(await apiCall(t, 'get', '/me/bookings?pageSize=2', me.token).expect(200)) as {
      items: { id: string; status: string }[];
      pagination: object;
      serverTime: string;
    };
    expect(page.items.map((item) => item.id)).toEqual([b.id, a.id]);
    expect(page.pagination).toEqual({ page: 1, pageSize: 2, totalItems: 3, totalPages: 2 });
    expect(page.serverTime).toEqual(expect.any(String));
    const second = body(
      await apiCall(t, 'get', '/me/bookings?pageSize=2&page=2', me.token).expect(200),
    ) as { items: { status: string }[] };
    expect(second.items.map((item) => item.status)).toEqual(['COMPLETED']);
    const pending = body(
      await apiCall(t, 'get', '/me/bookings?status=PENDING_DEPOSIT', me.token).expect(200),
    ) as { items: unknown[] };
    expect(pending.items).toHaveLength(2);
    await apiCall(t, 'get', '/me/bookings?status=PAID', me.token).expect(400);
  });

  it("shows my booking with its history; someone else's or a malformed id is not found", async () => {
    const [me, someoneElse] = [await newCustomer(), await newCustomer()];
    const slot = await slotOn(wednesday());
    const created = body(await book(t, me.token, slot)) as { id: string };
    const detail = body(
      await apiCall(t, 'get', `/me/bookings/${created.id}`, me.token).expect(200),
    );
    expect(detail).toMatchObject({
      id: created.id,
      status: 'PENDING_DEPOSIT',
      holdActive: true,
      history: [
        {
          fromStatus: null,
          toStatus: 'PENDING_DEPOSIT',
          actorType: 'USER',
          reasonCode: 'BOOKING_CREATED',
        },
      ],
    });
    for (const path of [
      `/me/bookings/${created.id}`,
      `/me/bookings/${randomUUID()}`,
      '/me/bookings/not-a-uuid',
    ]) {
      const response = await apiCall(t, 'get', path, someoneElse.token).expect(404);
      expect(body(response)).toMatchObject({
        code: ErrorCode.NotFound,
        message: 'Booking not found',
      });
    }
    await apiCall(t, 'get', `/me/bookings/${created.id}`, staffToken).expect(403);
    await apiCall(t, 'get', '/me/bookings', adminToken).expect(403);
    await apiCall(t, 'get', '/me/bookings').expect(401);
  });

  it('reports a hold that ran out as no longer active before the job marks it', async () => {
    const me = await newCustomer();
    const created = body(await book(t, me.token, await slotOn(wednesday()))) as { id: string };
    await t.prisma.$executeRaw`
      UPDATE bookings SET hold_expires_at = clock_timestamp() - interval '1 second'
      WHERE id = ${created.id}::uuid`;
    expect(
      body(await apiCall(t, 'get', `/me/bookings/${created.id}`, me.token).expect(200)),
    ).toMatchObject({
      status: 'PENDING_DEPOSIT',
      holdActive: false,
    });
  });
});

describe('quote (M5) with booking terms', () => {
  it('keeps every M5 field and adds the terms and a fingerprint', async () => {
    const customer = await newCustomer();
    const slot = await slotOn(wednesday());
    const quote = await quoteOf(t, customer.token, slot);
    expect(quote).toMatchObject({
      dayType: 'WEEKDAY',
      totalAmount: 80_000,
      depositAmount: 24_000,
      terms: {
        holdMinutes: 10,
        refundPercent: 100,
        cancelDeadlineAt: new Date(
          atVietnam(slot.date, 930).getTime() - 24 * 3_600_000,
        ).toISOString(),
      },
    });
    expect(quote.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect((await quoteOf(t, customer.token, slot)).fingerprint).toBe(quote.fingerprint);
  });
});

describe('Swagger documentation', () => {
  it.each([
    ['/api/v1/bookings', 'post', ['201', '400', '401', '403', '404', '409', '422', '503']],
    ['/api/v1/me/bookings', 'get', ['200', '400', '401', '403']],
    ['/api/v1/me/bookings/{id}', 'get', ['200', '401', '403', '404']],
    ['/api/v1/availability', 'get', ['200', '400', '401', '403', '404', '422']],
  ])('%s %s documents %j', async (path, method, statuses) => {
    const document = body(
      await request(t.app.getHttpServer()).get('/api/docs-json').expect(200),
    ) as { paths: Record<string, Record<string, { responses: object }>> };
    expect(Object.keys(document.paths[path]?.[method]?.responses ?? {}).sort()).toEqual(
      [...statuses].sort(),
    );
  });
});
