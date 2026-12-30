import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import type request from 'supertest';
import { ErrorCode } from '../src/common/errors/error-code';
import { BookingStatus, Role, UserStatus } from '../src/generated/prisma/enums';
import { BookingExpiryJob } from '../src/modules/bookings/booking-expiry.job';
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
  waitForDatabaseTime,
} from './support/booking-api';
import { nextVietnamDateOn } from './support/booking-writer';
import { atVietnam, createBooking, createCourt, resetSettings } from './support/facility-fixtures';
import { waitForLockWaiters } from './support/locks';

/**
 * Concurrency of online booking, synchronised on row locks instead of sleeps: a "blocker"
 * connection holds the row a request needs, the test waits until the requests queue behind it
 * (pg_stat_activity), then releases it. PostgreSQL hands a row lock to its waiters in arrival
 * order, so "first" and "second" below are the order the requests reach the lock.
 *
 * Each test checks the HTTP answers and the rows: bookings, history, idempotency keys.
 */

let t: AuthTestApp;
let admin: TestUser & { token: string };

beforeAll(async () => {
  t = await createAuthTestApp();
  const user = await createUser(t.prisma, { role: Role.ADMIN });
  admin = { ...user, token: (await login(t, user)).accessToken };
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

async function wednesdaySlot(startTime = '15:30', endTime = '16:30'): Promise<Slot> {
  const court = await createCourt(t.prisma);
  return { courtId: court.id, date: nextVietnamDateOn(3), startTime, endTime };
}

const code = (response: request.Response): unknown => (response.body as { code?: unknown }).code;

/** Starts a request now; the promise settles with the response (never rejects on 4xx). */
function start(call: request.Test | Promise<request.Response>): Promise<request.Response> {
  return Promise.resolve(call).then((response) => response);
}

/**
 * Holds `lockSql` in the blocker's transaction, starts `first`, waits until it queues, starts
 * `second`, waits until it queues too, then releases the lock and returns both answers.
 */
async function race(
  lockSql: string,
  params: unknown[],
  first: () => request.Test | Promise<request.Response>,
  second: () => request.Test | Promise<request.Response>,
): Promise<[request.Response, request.Response]> {
  const blocker = await t.connect();
  try {
    await blocker.query('BEGIN');
    await blocker.query(lockSql, params);
    const a = start(first());
    await waitForLockWaiters(blocker, 1);
    const b = start(second());
    await waitForLockWaiters(blocker, 2);
    await blocker.query('COMMIT');
    return await Promise.all([a, b]);
  } finally {
    await blocker.query('ROLLBACK').catch(() => undefined);
    await blocker.end();
  }
}

const LOCK_COURT = 'SELECT id FROM courts WHERE id = $1 FOR UPDATE';
const LOCK_SETTINGS = 'SELECT id FROM facility_settings WHERE id = 1 FOR UPDATE';
const LOCK_USER = 'SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE';

describe('two requests for the same slot', () => {
  it('two customers: one 201, one 409 BOOKING_SLOT_TAKEN, one booking', async () => {
    const [a, b] = [await newCustomer(), await newCustomer()];
    const slot = await wednesdaySlot();
    const [qa, qb] = [await quoteOf(t, a.token, slot), await quoteOf(t, b.token, slot)];
    const before = await rowCounts(t.prisma);
    const [first, second] = await race(
      LOCK_COURT,
      [slot.courtId],
      () => postBooking(t, a.token, slot, qa.fingerprint),
      () =>
        postBooking(t, b.token, { ...slot, startTime: '16:00', endTime: '17:00' }, qb.fingerprint),
    );
    expect([first.status, second.status]).toEqual([201, 409]);
    expect(code(second)).toBe(ErrorCode.BookingSlotTaken);
    expect(await rowCounts(t.prisma)).toEqual({
      ...before,
      bookings: before.bookings + 1,
      histories: before.histories + 1,
      keys: before.keys + 1,
    });
  });

  it('a slot freed by an expired hold goes to exactly one of two customers', async () => {
    const [owner, a, b] = [await newCustomer(), await newCustomer(), await newCustomer()];
    const slot = await wednesdaySlot();
    const held = await createBooking(t.prisma, {
      courtId: slot.courtId,
      customerId: owner.id,
      createdById: owner.id,
      status: BookingStatus.PENDING_DEPOSIT,
      startAt: atVietnam(slot.date, 930),
      endAt: atVietnam(slot.date, 990),
      holdExpiresAt: new Date(Date.now() - 1_000),
    });
    const [qa, qb] = [await quoteOf(t, a.token, slot), await quoteOf(t, b.token, slot)];
    const [first, second] = await race(
      LOCK_COURT,
      [slot.courtId],
      () => postBooking(t, a.token, slot, qa.fingerprint),
      () => postBooking(t, b.token, slot, qb.fingerprint),
    );
    expect([first.status, second.status]).toEqual([201, 409]);
    expect(code(second)).toBe(ErrorCode.BookingSlotTaken);
    const history = await t.prisma.bookingStatusHistory.findMany({
      where: { bookingId: held.id, toStatus: BookingStatus.EXPIRED },
    });
    expect(history).toHaveLength(1);
  });
});

describe('the pending limit of one customer', () => {
  it('with one hold left, two bookings on two courts: one 201, one 409 PENDING_LIMIT_REACHED', async () => {
    await resetSettings(t.prisma, { maxPendingPerCustomer: 2 });
    const customer = await newCustomer();
    const date = nextVietnamDateOn(3);
    const [x, y, z] = [
      await createCourt(t.prisma),
      await createCourt(t.prisma),
      await createCourt(t.prisma),
    ];
    expect(
      (await book(t, customer.token, { courtId: z.id, date, startTime: '08:00', endTime: '09:00' }))
        .status,
    ).toBe(201);
    const slotX: Slot = { courtId: x.id, date, startTime: '10:00', endTime: '11:00' };
    const slotY: Slot = { courtId: y.id, date, startTime: '10:00', endTime: '11:00' };
    const [qx, qy] = [
      await quoteOf(t, customer.token, slotX),
      await quoteOf(t, customer.token, slotY),
    ];
    const before = await rowCounts(t.prisma);
    const [first, second] = await race(
      LOCK_USER,
      [customer.id],
      () => postBooking(t, customer.token, slotX, qx.fingerprint),
      () => postBooking(t, customer.token, slotY, qy.fingerprint),
    );
    // Both requests wait for the account row; which one gets it first is not fixed (see the
    // note in 'a customer locked while their booking waits'), the outcome is.
    const answers = [first, second].sort((a, b) => a.status - b.status);
    expect(answers.map((answer) => answer.status)).toEqual([201, 409]);
    expect(answers[1]?.body).toMatchObject({
      code: ErrorCode.PendingLimitReached,
      details: { limit: 2 },
    });
    expect(await rowCounts(t.prisma)).toEqual({
      ...before,
      bookings: before.bookings + 1,
      histories: before.histories + 1,
      keys: before.keys + 1,
    });
    expect(
      await t.prisma.booking.count({
        where: { customerId: customer.id, status: BookingStatus.PENDING_DEPOSIT },
      }),
    ).toBe(2);
  });
});

describe('the same Idempotency-Key twice at the same moment', () => {
  it('same request: one booking, the second answer is the stored one', async () => {
    const customer = await newCustomer();
    const slot = await wednesdaySlot();
    const quote = await quoteOf(t, customer.token, slot);
    const key = randomUUID();
    const before = await rowCounts(t.prisma);
    const [first, second] = await race(
      LOCK_COURT,
      [slot.courtId],
      () => postBooking(t, customer.token, slot, quote.fingerprint, key),
      () => postBooking(t, customer.token, slot, quote.fingerprint, key),
    );
    expect([first.status, second.status]).toEqual([201, 201]);
    expect(second.body).toEqual(first.body);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(await rowCounts(t.prisma)).toEqual({
      ...before,
      bookings: before.bookings + 1,
      histories: before.histories + 1,
      keys: before.keys + 1,
    });
  });

  it('different requests: one 201, one 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const customer = await newCustomer();
    const slot = await wednesdaySlot();
    const other: Slot = { ...slot, startTime: '18:00', endTime: '19:00' };
    const [q1, q2] = [
      await quoteOf(t, customer.token, slot),
      await quoteOf(t, customer.token, other),
    ];
    const key = randomUUID();
    const before = await rowCounts(t.prisma);
    const [first, second] = await race(
      LOCK_COURT,
      [slot.courtId],
      () => postBooking(t, customer.token, slot, q1.fingerprint, key),
      () => postBooking(t, customer.token, other, q2.fingerprint, key),
    );
    expect([first.status, second.status]).toEqual([201, 409]);
    expect(code(second)).toBe(ErrorCode.IdempotencyKeyReused);
    expect((await rowCounts(t.prisma)).bookings).toBe(before.bookings + 1);
  });

  it('a refused first request rolls its key back, so the second one is a new request', async () => {
    const customer = await newCustomer();
    const slot = await wednesdaySlot();
    const quote = await quoteOf(t, customer.token, slot);
    const key = randomUUID();
    const [first, second] = await race(
      LOCK_COURT,
      [slot.courtId],
      () => postBooking(t, customer.token, slot, 'f'.repeat(64), key),
      () => postBooking(t, customer.token, slot, quote.fingerprint, key),
    );
    expect([first.status, second.status]).toEqual([409, 201]);
    expect(code(first)).toBe(ErrorCode.PriceChanged);
    expect(second.headers['idempotent-replayed']).toBeUndefined();
  });
});

describe('a response lost after the commit', () => {
  it('the retry with the same key gets the booking that was made, not a second one', async () => {
    const customer = await newCustomer();
    const slot = await wednesdaySlot();
    const quote = await quoteOf(t, customer.token, slot);
    const key = randomUUID();
    const before = await rowCounts(t.prisma);
    const blocker = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query(LOCK_COURT, [slot.courtId]);
      // The client gives up while the server is still working (a timeout, a dropped connection).
      const lost = postBooking(t, customer.token, slot, quote.fingerprint, key);
      const outcome = lost.then(
        () => 'answered',
        () => 'lost',
      );
      await waitForLockWaiters(blocker, 1);
      lost.abort();
      await blocker.query('COMMIT');
      await waitForStoredResponse(customer.id, key);
      expect(await Promise.race([outcome, Promise.resolve('pending')])).not.toBe('answered');
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      await blocker.end();
    }
    const made = await t.prisma.booking.findFirstOrThrow({ where: { customerId: customer.id } });
    const retry = await postBooking(t, customer.token, slot, quote.fingerprint, key).expect(201);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.body).toMatchObject({ id: made.id, code: made.code });
    expect(await rowCounts(t.prisma)).toEqual({
      ...before,
      bookings: before.bookings + 1,
      histories: before.histories + 1,
      keys: before.keys + 1,
    });
  });

  it('after the key expired (24 h), the same key is a new request', async () => {
    const customer = await newCustomer();
    const slot = await wednesdaySlot();
    const key = randomUUID();
    expect((await book(t, customer.token, slot, key)).status).toBe(201);
    await t.prisma.$executeRaw`
      UPDATE idempotency_keys SET created_at = clock_timestamp() - interval '25 hours',
        expires_at = clock_timestamp() - interval '1 hour'
      WHERE user_id = ${customer.id}::uuid AND key = ${key}`;
    // Within the TTL this would be 409 IDEMPOTENCY_KEY_REUSED.
    const other: Slot = { ...slot, startTime: '18:00', endTime: '19:00' };
    const response = await book(t, customer.token, other, key);
    expect(response.status).toBe(201);
    expect(await t.prisma.idempotencyKey.count({ where: { userId: customer.id } })).toBe(1);
    expect(await t.prisma.booking.count({ where: { customerId: customer.id } })).toBe(2);
  });
});

async function waitForStoredResponse(userId: string, key: string): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const row = await t.prisma.idempotencyKey.findUnique({
      where: { userId_key: { userId, key } },
    });
    if (row?.responseStatus === 201) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('The booking was never committed');
}

describe('a hold that runs out while a booking waits', () => {
  it('counts from the decision time after the locks, not from when the request arrived', async () => {
    const [owner, customer] = [await newCustomer(), await newCustomer()];
    const slot = await wednesdaySlot();
    const quote = await quoteOf(t, customer.token, slot);
    const held = await createBooking(t.prisma, {
      courtId: slot.courtId,
      customerId: owner.id,
      createdById: owner.id,
      status: BookingStatus.PENDING_DEPOSIT,
      startAt: atVietnam(slot.date, 930),
      endAt: atVietnam(slot.date, 990),
      holdExpiresAt: new Date(Date.now() + 60_000),
    });
    const blocker = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query(LOCK_COURT, [slot.courtId]);
      const pending = start(postBooking(t, customer.token, slot, quote.fingerprint));
      await waitForLockWaiters(blocker, 1);
      // While the request waits, the hold reaches its end (moved closer instead of waiting a minute).
      const ends = await setHoldEnd(blocker, held.id, 1);
      await waitForDatabaseTime(t.prisma, ends);
      await blocker.query('COMMIT');
      expect((await pending).status).toBe(201);
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      await blocker.end();
    }
    expect(await t.prisma.booking.findUniqueOrThrow({ where: { id: held.id } })).toMatchObject({
      status: BookingStatus.EXPIRED,
    });
  });
});

/** Sets a hold to end `seconds` from now, inside the blocker's transaction. */
async function setHoldEnd(db: Client, bookingId: string, seconds: number): Promise<Date> {
  const result = await db.query<{ hold_expires_at: Date }>(
    `UPDATE bookings SET hold_expires_at = clock_timestamp() + make_interval(secs => $2)
     WHERE id = $1 RETURNING hold_expires_at`,
    [bookingId, seconds],
  );
  const ends = result.rows[0]?.hold_expires_at;
  if (ends === undefined) {
    throw new Error('booking not found');
  }
  return ends;
}

describe('a booking and an Admin change of the same court', () => {
  async function maintenance(slot: Slot): Promise<request.Response> {
    return apiCall(t, 'post', '/admin/maintenances', admin.token).send({
      courtId: slot.courtId,
      startAt: atVietnam(slot.date, 900).toISOString(),
      endAt: atVietnam(slot.date, 1020).toISOString(),
      reason: 'Sửa đèn',
    });
  }

  it('maintenance first: the booking is refused with COURT_UNDER_MAINTENANCE', async () => {
    const customer = await newCustomer();
    const slot = await wednesdaySlot();
    const quote = await quoteOf(t, customer.token, slot);
    const [first, second] = await race(
      LOCK_COURT,
      [slot.courtId],
      () => maintenance(slot),
      () => postBooking(t, customer.token, slot, quote.fingerprint),
    );
    expect([first.status, second.status]).toEqual([201, 409]);
    expect(code(second)).toBe(ErrorCode.CourtUnderMaintenance);
    expect(await t.prisma.booking.count({ where: { courtId: slot.courtId } })).toBe(0);
  });

  it('booking first: the maintenance is refused because of the booking', async () => {
    const customer = await newCustomer();
    const slot = await wednesdaySlot();
    const quote = await quoteOf(t, customer.token, slot);
    const [first, second] = await race(
      LOCK_COURT,
      [slot.courtId],
      () => postBooking(t, customer.token, slot, quote.fingerprint),
      () => maintenance(slot),
    );
    expect([first.status, second.status]).toEqual([201, 409]);
    expect(code(second)).toBe(ErrorCode.MaintenanceBookingConflict);
    expect(await t.prisma.courtMaintenance.count({ where: { courtId: slot.courtId } })).toBe(0);
  });

  it('deactivation first: the booking is refused with COURT_NOT_BOOKABLE', async () => {
    const customer = await newCustomer();
    const slot = await wednesdaySlot();
    const quote = await quoteOf(t, customer.token, slot);
    const [first, second] = await race(
      LOCK_COURT,
      [slot.courtId],
      () =>
        apiCall(t, 'patch', `/admin/courts/${slot.courtId}/status`, admin.token).send({
          status: 'INACTIVE',
        }),
      () => postBooking(t, customer.token, slot, quote.fingerprint),
    );
    expect([first.status, second.status]).toEqual([200, 409]);
    expect(code(second)).toBe(ErrorCode.CourtNotBookable);
  });

  it('booking first: the deactivation is refused because of the booking', async () => {
    const customer = await newCustomer();
    const slot = await wednesdaySlot();
    const quote = await quoteOf(t, customer.token, slot);
    const [first, second] = await race(
      LOCK_COURT,
      [slot.courtId],
      () => postBooking(t, customer.token, slot, quote.fingerprint),
      () =>
        apiCall(t, 'patch', `/admin/courts/${slot.courtId}/status`, admin.token).send({
          status: 'INACTIVE',
        }),
    );
    expect([first.status, second.status]).toEqual([201, 409]);
    expect(code(second)).toBe(ErrorCode.CourtHasBookings);
  });
});

describe('a booking and a change of settings, prices or holidays', () => {
  async function priceSave(): Promise<request.Response> {
    const table = (await apiCall(t, 'get', '/admin/price-rules', admin.token).expect(200)).body as {
      dayTypes: { dayType: string; version: string }[];
    };
    const version = table.dayTypes.find((entry) => entry.dayType === 'WEEKDAY')?.version;
    return apiCall(t, 'put', '/admin/price-rules/WEEKDAY', admin.token).send({
      expectedVersion: version,
      bands: [{ startMinute: 0, endMinute: 1440, pricePerHour: 120_000 }],
    });
  }

  const writers: [string, (slot: Slot) => Promise<request.Response>, number, object][] = [
    [
      'the deposit (settings)',
      () =>
        apiCall(t, 'patch', '/admin/settings', admin.token)
          .send({ depositPercent: 50 })
          .then((r) => r),
      200,
      { totalAmount: 80_000, depositAmount: 40_000 },
    ],
    ['the price table', () => priceSave(), 200, { totalAmount: 120_000, depositAmount: 36_000 }],
    [
      'a holiday',
      (slot) =>
        apiCall(t, 'post', '/admin/holidays', admin.token)
          .send({ date: slot.date, name: 'Lễ thử' })
          .then((r) => r),
      201,
      { dayType: 'HOLIDAY', totalAmount: 100_000 },
    ],
  ];

  it.each(writers)(
    '%s first: the booking asks to confirm the new price',
    async (_label, write, okStatus, fresh) => {
      const customer = await newCustomer();
      const slot = await wednesdaySlot();
      const quote = await quoteOf(t, customer.token, slot);
      // The writer reaches the settings lock first (the price table after reading its versions).
      const [first, second] = await race(
        LOCK_SETTINGS,
        [],
        () => write(slot),
        () => postBooking(t, customer.token, slot, quote.fingerprint),
      );
      expect([first.status, second.status]).toEqual([okStatus, 409]);
      expect(second.body).toMatchObject({
        code: ErrorCode.PriceChanged,
        details: { quote: fresh },
      });
      expect(await t.prisma.booking.count({ where: { courtId: slot.courtId } })).toBe(0);
    },
  );

  it.each(writers)(
    'booking first: it keeps the price it was quoted, then %s changes',
    async (_label, write, okStatus) => {
      const customer = await newCustomer();
      const slot = await wednesdaySlot();
      const quote = await quoteOf(t, customer.token, slot);
      const [first, second] = await race(
        LOCK_SETTINGS,
        [],
        () => postBooking(t, customer.token, slot, quote.fingerprint),
        () => write(slot),
      );
      expect([first.status, second.status]).toEqual([201, okStatus]);
      expect(first.body).toMatchObject({
        totalAmount: 80_000,
        depositAmount: 24_000,
        pricing: { dayType: 'WEEKDAY' },
      });
    },
  );
});

describe('a customer locked while their booking waits', () => {
  // Not raced on the user row itself: the booking already holds that row FOR KEY SHARE (the
  // foreign key check of its idempotency key) when it asks for FOR NO KEY UPDATE, and
  // PostgreSQL lets a transaction that strengthens its own lock skip the queue of waiters. Which
  // of two waiters gets the row first is then not fixed, so each test below makes one side finish
  // its user-row step before the other one reaches it.

  it('locked while the booking waits for the settings: refused with ACCOUNT_LOCKED', async () => {
    const customer = await newCustomer();
    const slot = await wednesdaySlot();
    const quote = await quoteOf(t, customer.token, slot);
    const blocker = await t.connect();
    let booking: Promise<request.Response> | undefined;
    try {
      await blocker.query('BEGIN');
      await blocker.query(LOCK_SETTINGS);
      // The request passed authentication and now waits before it reads the account.
      booking = start(postBooking(t, customer.token, slot, quote.fingerprint));
      await waitForLockWaiters(blocker, 1);
      await apiCall(t, 'patch', `/admin/users/${customer.id}/status`, admin.token)
        .send({ status: UserStatus.LOCKED })
        .expect(200);
      await blocker.query('COMMIT');
    } finally {
      await blocker.query('ROLLBACK').catch(() => undefined);
      await blocker.end();
    }
    const refused = await booking;
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ code: ErrorCode.AccountLocked });
    expect(await t.prisma.booking.count({ where: { customerId: customer.id } })).toBe(0);
    expect(await t.prisma.idempotencyKey.count({ where: { userId: customer.id } })).toBe(0);
  });

  it('booking holding the account row: the lock waits, the booking is made', async () => {
    const customer = await newCustomer();
    const slot = await wednesdaySlot();
    const quote = await quoteOf(t, customer.token, slot);
    // The booking holds the account (FOR NO KEY UPDATE) while it waits for the court; the
    // Admin's lock queues behind it.
    const [first, second] = await race(
      LOCK_COURT,
      [slot.courtId],
      () => postBooking(t, customer.token, slot, quote.fingerprint),
      () =>
        apiCall(t, 'patch', `/admin/users/${customer.id}/status`, admin.token).send({
          status: UserStatus.LOCKED,
        }),
    );
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(await t.prisma.user.findUniqueOrThrow({ where: { id: customer.id } })).toMatchObject({
      status: UserStatus.LOCKED,
    });
  });
});

describe('the expiry job and bookings', () => {
  it('skips a hold another transaction is working on; the booking path expires it once', async () => {
    const [owner, customer] = [await newCustomer(), await newCustomer()];
    const slot = await wednesdaySlot();
    const held = await createBooking(t.prisma, {
      courtId: slot.courtId,
      customerId: owner.id,
      createdById: owner.id,
      status: BookingStatus.PENDING_DEPOSIT,
      startAt: atVietnam(slot.date, 930),
      endAt: atVietnam(slot.date, 990),
      holdExpiresAt: new Date(Date.now() - 1_000),
    });
    const job = t.app.get(BookingExpiryJob);
    const blocker = await t.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM bookings WHERE id = $1 FOR UPDATE', [held.id]);
      // The job does not wait for the row (SKIP LOCKED); it leaves it for later.
      const result = await job.runOnce();
      expect(await isPending(held.id)).toBe(true);
      expect(result.expiredBookings).toBe(0);
    } finally {
      await blocker.query('ROLLBACK');
      await blocker.end();
    }
    // A booking for the slot expires it in its own transaction, before the job runs again.
    expect((await book(t, customer.token, slot)).status).toBe(201);
    expect((await job.runOnce()).expiredBookings).toBe(0);
    expect(
      await t.prisma.bookingStatusHistory.count({
        where: { bookingId: held.id, toStatus: BookingStatus.EXPIRED },
      }),
    ).toBe(1);
  });

  it('job first: the booking finds the hold already expired and writes no second history row', async () => {
    const [owner, customer] = [await newCustomer(), await newCustomer()];
    const slot = await wednesdaySlot();
    const held = await createBooking(t.prisma, {
      courtId: slot.courtId,
      customerId: owner.id,
      createdById: owner.id,
      status: BookingStatus.PENDING_DEPOSIT,
      startAt: atVietnam(slot.date, 930),
      endAt: atVietnam(slot.date, 990),
      holdExpiresAt: new Date(Date.now() - 1_000),
    });
    expect((await t.app.get(BookingExpiryJob).runOnce()).expiredBookings).toBeGreaterThanOrEqual(1);
    expect((await book(t, customer.token, slot)).status).toBe(201);
    expect(
      await t.prisma.bookingStatusHistory.count({
        where: { bookingId: held.id, toStatus: BookingStatus.EXPIRED },
      }),
    ).toBe(1);
  });
});

async function isPending(id: string): Promise<boolean> {
  const row = await t.prisma.booking.findUniqueOrThrow({ where: { id } });
  return row.status === BookingStatus.PENDING_DEPOSIT;
}
