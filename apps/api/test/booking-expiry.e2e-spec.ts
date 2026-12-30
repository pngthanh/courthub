import { BookingStatus } from '../src/generated/prisma/enums';
import { BookingExpiryJob } from '../src/modules/bookings/booking-expiry.job';
import { type AuthTestApp, createAuthTestApp, createUser } from './support/auth-test-app';
import { atVietnam, createBooking, createCourt, vietnamDate } from './support/facility-fixtures';

/**
 * The hold expiry job on PostgreSQL: which rows it changes, the history it writes, batches,
 * repeated and parallel runs, and the clean-up of idempotency keys past their TTL. The timer is
 * off in tests (BOOKING_EXPIRY_INTERVAL_SECONDS=0); runOnce() is what each tick calls.
 */

let t: AuthTestApp;
let job: BookingExpiryJob;
let customerId: string;

beforeAll(async () => {
  t = await createAuthTestApp();
  job = t.app.get(BookingExpiryJob);
  customerId = (await createUser(t.prisma)).id;
});

beforeEach(async () => {
  // Start from no due hold and no expired key, so the counts below are this test's only.
  await job.runOnce({ maxBatches: 1_000 });
});

afterAll(async () => {
  await t.close();
});

/** `count` one-hour bookings on a new court, one per hour from 06:00 in five days. */
async function holds(
  count: number,
  status: BookingStatus,
  holdExpiresAt: () => Date | undefined,
): Promise<string[]> {
  const court = await createCourt(t.prisma);
  const date = vietnamDate(5);
  const ids: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const hold = holdExpiresAt();
    const booking = await createBooking(t.prisma, {
      courtId: court.id,
      customerId,
      createdById: customerId,
      status,
      startAt: atVietnam(date, 360 + index * 60),
      endAt: atVietnam(date, 420 + index * 60),
      ...(hold === undefined ? {} : { holdExpiresAt: hold }),
    });
    ids.push(booking.id);
  }
  return ids;
}

const past = () => new Date(Date.now() - 60_000);
const future = () => new Date(Date.now() + 3_600_000);

async function statusOf(ids: string[]): Promise<BookingStatus[]> {
  const rows = await t.prisma.booking.findMany({
    where: { id: { in: ids } },
    orderBy: { startAt: 'asc' },
  });
  return rows.map((row) => row.status);
}

async function expiryHistory(ids: string[]) {
  return t.prisma.bookingStatusHistory.findMany({
    where: { bookingId: { in: ids }, toStatus: BookingStatus.EXPIRED },
  });
}

describe('BookingExpiryJob.runOnce', () => {
  it('expires only pending holds that ran out, with one SYSTEM history row each', async () => {
    const due = await holds(3, BookingStatus.PENDING_DEPOSIT, past);
    const running = await holds(2, BookingStatus.PENDING_DEPOSIT, future);
    const confirmed = await holds(1, BookingStatus.CONFIRMED, () => undefined);

    const started = new Date();
    expect(await job.runOnce()).toEqual({ expiredBookings: 3, deletedKeys: 0 });

    expect(await statusOf(due)).toEqual([
      BookingStatus.EXPIRED,
      BookingStatus.EXPIRED,
      BookingStatus.EXPIRED,
    ]);
    expect(await statusOf(running)).toEqual([
      BookingStatus.PENDING_DEPOSIT,
      BookingStatus.PENDING_DEPOSIT,
    ]);
    expect(await statusOf(confirmed)).toEqual([BookingStatus.CONFIRMED]);
    const history = await expiryHistory(due);
    expect(history).toHaveLength(3);
    for (const row of history) {
      expect(row).toMatchObject({
        fromStatus: BookingStatus.PENDING_DEPOSIT,
        actorType: 'SYSTEM',
        changedById: null,
        reasonCode: 'HOLD_EXPIRED',
      });
      expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(started.getTime() - 5_000);
    }
    // The hold time itself and the price are kept: only the status changes.
    const row = await t.prisma.booking.findUniqueOrThrow({ where: { id: due[0] ?? '' } });
    expect(row.holdExpiresAt).not.toBeNull();
  });

  it('is idempotent: a second run changes nothing', async () => {
    const due = await holds(2, BookingStatus.PENDING_DEPOSIT, past);
    expect((await job.runOnce()).expiredBookings).toBe(2);
    expect(await job.runOnce()).toEqual({ expiredBookings: 0, deletedKeys: 0 });
    expect(await expiryHistory(due)).toHaveLength(2);
  });

  it('works in bounded batches and stops after maxBatches', async () => {
    await holds(5, BookingStatus.PENDING_DEPOSIT, past);
    expect((await job.runOnce({ batchSize: 2, maxBatches: 2 })).expiredBookings).toBe(4);
    expect((await job.runOnce({ batchSize: 2, maxBatches: 2 })).expiredBookings).toBe(1);
  });

  it('skips rows another worker holds and leaves them to it, never twice', async () => {
    const due = await holds(6, BookingStatus.PENDING_DEPOSIT, past);
    const other = await t.connect();
    try {
      await other.query('BEGIN');
      // Another worker is in the middle of the first two rows.
      await other.query('SELECT id FROM bookings WHERE id = ANY($1::uuid[]) FOR UPDATE', [
        due.slice(0, 2),
      ]);
      expect((await job.runOnce()).expiredBookings).toBe(4);
    } finally {
      await other.query('ROLLBACK');
      await other.end();
    }
    expect((await job.runOnce()).expiredBookings).toBe(2);
    expect(await expiryHistory(due)).toHaveLength(6);
  });

  it('two workers at the same time expire every row exactly once', async () => {
    const due = await holds(12, BookingStatus.PENDING_DEPOSIT, past);
    const [a, b] = await Promise.all([
      job.runOnce({ batchSize: 3 }),
      job.runOnce({ batchSize: 3 }),
    ]);
    expect(a.expiredBookings + b.expiredBookings).toBe(12);
    const history = await expiryHistory(due);
    expect(history).toHaveLength(12);
    expect(new Set(history.map((row) => row.bookingId)).size).toBe(12);
  });

  it('deletes idempotency keys past their TTL and keeps the others', async () => {
    const user = await createUser(t.prisma);
    await t.prisma.$executeRaw`
      INSERT INTO idempotency_keys (user_id, key, request_hash, created_at, expires_at)
      VALUES
        (${user.id}::uuid, 'expired-key-000001', ${'a'.repeat(64)}, now() - interval '25 hours', now() - interval '1 hour'),
        (${user.id}::uuid, 'expired-key-000002', ${'b'.repeat(64)}, now() - interval '30 hours', now() - interval '6 hours'),
        (${user.id}::uuid, 'live-key-000000003', ${'c'.repeat(64)}, now(), now() + interval '24 hours')`;
    expect((await job.runOnce({ batchSize: 1 })).deletedKeys).toBe(2);
    const left = await t.prisma.idempotencyKey.findMany({ where: { userId: user.id } });
    expect(left.map((row) => row.key)).toEqual(['live-key-000000003']);
  });
});
