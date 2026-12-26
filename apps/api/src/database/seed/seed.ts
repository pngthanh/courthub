import { runInTransaction, type TransactionClient } from '../../common/database/run-in-transaction';
import { getPostgresErrorCode, PostgresErrorCode } from '../../common/database/postgres-error';
import { DayType } from '../../generated/prisma/enums';
import type { Prisma, PrismaClient } from '../../generated/prisma/client';
import { actorTypeOf, buildDemoBookings, type DemoBookingPlan } from './demo-bookings';
import type { PricingSnapshot } from './demo-pricing';
import {
  DEMO_COURTS,
  DEMO_FACILITY_SETTINGS,
  DEMO_HOLIDAYS,
  DEMO_PRICE_BANDS,
  DEMO_USERS,
  type DemoUser,
  type DemoUserKey,
} from './demo-data';

/**
 * Loads the reference and demo data. Safe to run any number of times:
 *
 * - It only adds what is missing. Existing rows (settings, price lists, accounts, bookings) are
 *   never updated or deleted, so changes made in the application survive a new run. Holidays are
 *   loaded only into an empty table, so a holiday an Admin removed stays removed.
 * - Every booking is written in one transaction with its payments and status history, so a
 *   booking is either complete or absent.
 * - Concurrent runs are serialized with a transaction-level advisory lock where they would
 *   otherwise both see "missing" and both insert.
 */

/** Arbitrary constant naming the seed's advisory lock (pg_advisory_xact_lock takes a bigint). */
const SEED_LOCK_KEY = 7_340_211_026_001n;

export interface SeedOptions {
  /** Password given to demo accounts that do not exist yet (never stored in plain text). */
  demoPassword: string;
  /** Turns a password into the stored hash (Argon2id in the command-line entry point). */
  hashPassword: (password: string) => Promise<string>;
}

export interface SeedSummary {
  /** Instant the sample bookings were built around, from the database clock. */
  now: Date;
  facilitySettings: 'created' | 'kept';
  users: { created: string[]; kept: string[] };
  courts: { created: number; kept: number };
  priceRules: { created: DayType[]; kept: DayType[] };
  holidays: { created: number; kept: number };
  bookings: { created: string[]; kept: string[]; skipped: { code: string; reason: string }[] };
}

/** The seed reads the time from PostgreSQL, the same clock every write decision uses. */
async function databaseNow(prisma: PrismaClient): Promise<Date> {
  const rows = await prisma.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  const now = rows[0]?.now;
  if (now === undefined) {
    throw new Error('PostgreSQL did not return the current time');
  }
  return now;
}

async function lockSeed(tx: TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SEED_LOCK_KEY})`;
}

async function seedFacilitySettings(
  prisma: PrismaClient,
): Promise<SeedSummary['facilitySettings']> {
  const { count } = await prisma.facilitySettings.createMany({
    data: [DEMO_FACILITY_SETTINGS],
    skipDuplicates: true,
  });
  return count === 1 ? 'created' : 'kept';
}

async function seedUsers(
  prisma: PrismaClient,
  options: SeedOptions,
): Promise<{ ids: Record<DemoUserKey, string>; summary: SeedSummary['users'] }> {
  const summary: SeedSummary['users'] = { created: [], kept: [] };
  const ids: Partial<Record<DemoUserKey, string>> = {};

  for (const [key, user] of Object.entries(DEMO_USERS) as [DemoUserKey, DemoUser][]) {
    let existing = await prisma.user.findUnique({ where: { email: user.email } });
    if (existing === null) {
      const passwordHash = await options.hashPassword(options.demoPassword);
      // ON CONFLICT DO NOTHING: a concurrent run, or another account that already uses the phone
      // number, makes this insert nothing instead of failing half-way.
      await prisma.user.createMany({ data: [{ ...user, passwordHash }], skipDuplicates: true });
      existing = await prisma.user.findUnique({ where: { email: user.email } });
      if (existing === null) {
        throw new Error(
          `Cannot create the demo account ${user.email}: phone number ${user.phone} already ` +
            'belongs to another account.',
        );
      }
      summary.created.push(user.email);
    } else {
      summary.kept.push(user.email);
    }
    ids[key] = existing.id;
  }

  return { ids: ids as Record<DemoUserKey, string>, summary };
}

async function seedCourts(prisma: PrismaClient): Promise<SeedSummary['courts']> {
  const { count } = await prisma.court.createMany({
    data: DEMO_COURTS.map((court) => ({ ...court })),
    skipDuplicates: true,
  });
  return { created: count, kept: DEMO_COURTS.length - count };
}

/** A day type gets the demo price list only when it has no price rule at all. */
async function seedPriceRules(prisma: PrismaClient): Promise<SeedSummary['priceRules']> {
  const summary: SeedSummary['priceRules'] = { created: [], kept: [] };
  for (const dayType of Object.values(DayType)) {
    const created = await runInTransaction(prisma, async (tx) => {
      await lockSeed(tx);
      if ((await tx.priceRule.count({ where: { dayType } })) > 0) {
        return false;
      }
      await tx.priceRule.createMany({
        data: DEMO_PRICE_BANDS[dayType].map((band) => ({ dayType, ...band })),
      });
      return true;
    });
    (created ? summary.created : summary.kept).push(dayType);
  }
  return summary;
}

/**
 * The demo holidays are loaded only into an empty holidays table (a new database). Once any
 * holiday exists, the list belongs to the Admin: a holiday they removed is not brought back by
 * the next run. `kept` counts the demo dates still present.
 */
async function seedHolidays(prisma: PrismaClient): Promise<SeedSummary['holidays']> {
  const demoDates = DEMO_HOLIDAYS.map((holiday) => new Date(`${holiday.date}T00:00:00Z`));
  return runInTransaction(prisma, async (tx) => {
    await lockSeed(tx);
    if ((await tx.holiday.count()) > 0) {
      const kept = await tx.holiday.count({ where: { date: { in: demoDates } } });
      return { created: 0, kept };
    }
    const { count } = await tx.holiday.createMany({
      data: DEMO_HOLIDAYS.map((holiday) => ({
        date: new Date(`${holiday.date}T00:00:00Z`),
        name: holiday.name,
      })),
      skipDuplicates: true,
    });
    return { created: count, kept: DEMO_HOLIDAYS.length - count };
  });
}

/** The snapshot as a plain JSON object for the jsonb column. */
function snapshotJson(snapshot: PricingSnapshot): Prisma.InputJsonObject {
  return {
    dayType: snapshot.dayType,
    segments: snapshot.segments.map((segment) => ({
      startAt: segment.startAt,
      endAt: segment.endAt,
      pricePerHour: segment.pricePerHour,
      amount: segment.amount,
    })),
  };
}

type BookingOutcome = { result: 'created' | 'kept' } | { result: 'skipped'; reason: string };

async function insertBooking(
  tx: TransactionClient,
  plan: DemoBookingPlan,
  courtId: string,
  users: Record<DemoUserKey, string>,
): Promise<void> {
  const user = (key: DemoUserKey | null) => (key === null ? null : users[key]);

  const booking = await tx.booking.create({
    data: {
      code: plan.code,
      courtId,
      customerId: user(plan.customer),
      contactName: plan.contactName,
      contactPhone: plan.contactPhone,
      startAt: plan.startAt,
      endAt: plan.endAt,
      status: plan.status,
      source: plan.source,
      totalAmount: plan.totalAmount,
      depositAmount: plan.depositAmount,
      paidAmount: plan.paidAmount,
      pricingSnapshot: snapshotJson(plan.pricingSnapshot),
      cancelDeadlineAt: plan.cancelDeadlineAt,
      refundPercent: plan.refundPercent,
      holdExpiresAt: plan.holdExpiresAt,
      checkedInAt: plan.checkedInAt,
      checkedOutAt: plan.checkedOutAt,
      cancelledAt: plan.cancelledAt,
      cancelCategory: plan.cancelCategory,
      cancelNote: plan.cancelNote,
      cancelledById: user(plan.cancelledBy),
      createdById: users[plan.createdBy],
      note: plan.note,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
    },
  });

  // Payments are inserted in order: a correction needs the id of the payment it reverses.
  const paymentIds = new Map<string, string>();
  for (const payment of plan.payments) {
    const reversesPaymentId =
      payment.reverses === undefined ? null : (paymentIds.get(payment.reverses) ?? null);
    const row = await tx.payment.create({
      data: {
        bookingId: booking.id,
        kind: payment.kind,
        method: payment.method,
        amount: payment.amount,
        reversesPaymentId,
        reason: payment.reason ?? null,
        reference: payment.reference ?? null,
        recordedById: user(payment.recordedBy),
        createdAt: payment.at,
      },
    });
    paymentIds.set(payment.key, row.id);
  }

  await tx.bookingStatusHistory.createMany({
    data: plan.history.map((entry) => ({
      bookingId: booking.id,
      fromStatus: entry.from,
      toStatus: entry.to,
      actorType: actorTypeOf(entry.actor),
      changedById: entry.actor === 'system' ? null : users[entry.actor],
      reasonCode: entry.reasonCode,
      createdAt: entry.at,
    })),
  });
}

async function seedBooking(
  prisma: PrismaClient,
  plan: DemoBookingPlan,
  courts: ReadonlyMap<string, string>,
  users: Record<DemoUserKey, string>,
): Promise<BookingOutcome> {
  const courtId = courts.get(plan.courtCode);
  if (courtId === undefined) {
    return { result: 'skipped', reason: `court ${plan.courtCode} does not exist` };
  }

  try {
    return await runInTransaction(prisma, async (tx) => {
      await lockSeed(tx);
      if ((await tx.booking.count({ where: { code: plan.code } })) > 0) {
        return { result: 'kept' as const };
      }
      await insertBooking(tx, plan, courtId, users);
      return { result: 'created' as const };
    });
  } catch (error) {
    // A real booking already holds that court at that time: the sample one is simply left out.
    if (getPostgresErrorCode(error) === PostgresErrorCode.ExclusionViolation) {
      return {
        result: 'skipped',
        reason: `court ${plan.courtCode} is already booked at that time`,
      };
    }
    throw error;
  }
}

export async function seedDatabase(
  prisma: PrismaClient,
  options: SeedOptions,
): Promise<SeedSummary> {
  const now = await databaseNow(prisma);

  const facilitySettings = await seedFacilitySettings(prisma);
  const users = await seedUsers(prisma, options);
  const courts = await seedCourts(prisma);
  const priceRules = await seedPriceRules(prisma);
  const holidays = await seedHolidays(prisma);

  const courtRows = await prisma.court.findMany({
    where: { code: { in: DEMO_COURTS.map((court) => court.code) } },
    select: { id: true, code: true },
  });
  const courtIds = new Map(courtRows.map((court) => [court.code, court.id]));

  const bookings: SeedSummary['bookings'] = { created: [], kept: [], skipped: [] };
  for (const plan of buildDemoBookings(now)) {
    const outcome = await seedBooking(prisma, plan, courtIds, users.ids);
    if (outcome.result === 'skipped') {
      bookings.skipped.push({ code: plan.code, reason: outcome.reason });
    } else {
      bookings[outcome.result].push(plan.code);
    }
  }

  return {
    now,
    facilitySettings,
    users: users.summary,
    courts,
    priceRules,
    holidays,
    bookings,
  };
}
