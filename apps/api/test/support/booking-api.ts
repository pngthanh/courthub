import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { DayType } from '../../src/generated/prisma/enums';
import type { AuthTestApp } from './auth-test-app';

/**
 * Calls of the booking API as the web app makes them, plus row counts for the assertions that a
 * request wrote (or did not write) bookings, history and idempotency keys.
 */

export interface Slot {
  courtId: string;
  date: string;
  startTime: string;
  endTime: string;
}

export interface QuoteBody {
  totalAmount: number;
  depositAmount: number;
  dayType: string;
  fingerprint: string;
  terms: { holdMinutes: number; cancelDeadlineAt: string; refundPercent: number };
}

/** The seed's price list: weekdays 60,000 before 16:00 and 100,000 after, others 100,000. */
export async function resetDemoPrices(prisma: PrismaClient): Promise<void> {
  await prisma.priceRule.deleteMany();
  await prisma.priceRule.createMany({
    data: [
      { dayType: DayType.WEEKDAY, startMinute: 0, endMinute: 960, pricePerHour: 60_000 },
      { dayType: DayType.WEEKDAY, startMinute: 960, endMinute: 1440, pricePerHour: 100_000 },
      { dayType: DayType.WEEKEND, startMinute: 0, endMinute: 1440, pricePerHour: 100_000 },
      { dayType: DayType.HOLIDAY, startMinute: 0, endMinute: 1440, pricePerHour: 100_000 },
    ],
  });
}

export function apiCall(
  t: AuthTestApp,
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
  path: string,
  token?: string,
): request.Test {
  const call = request(t.app.getHttpServer())[method](`/api/v1${path}`);
  return token === undefined ? call : call.set('Authorization', `Bearer ${token}`);
}

export async function quoteOf(t: AuthTestApp, token: string, slot: Slot): Promise<QuoteBody> {
  const response = await apiCall(t, 'post', '/pricing/quote', token)
    .send({ date: slot.date, startTime: slot.startTime, endTime: slot.endTime })
    .expect(200);
  return response.body as QuoteBody;
}

/** POST /bookings with an explicit fingerprint and key (a new key by default). */
export function postBooking(
  t: AuthTestApp,
  token: string,
  slot: Slot,
  expectedFingerprint: string,
  key: string = randomUUID(),
): request.Test {
  return apiCall(t, 'post', '/bookings', token)
    .set('Idempotency-Key', key)
    .send({ ...slot, expectedFingerprint });
}

/** Quote then book, like the confirm button. */
export async function book(
  t: AuthTestApp,
  token: string,
  slot: Slot,
  key: string = randomUUID(),
): Promise<request.Response> {
  const quote = await quoteOf(t, token, slot);
  return postBooking(t, token, slot, quote.fingerprint, key);
}

export interface RowCounts {
  bookings: number;
  histories: number;
  keys: number;
  payments: number;
}

export async function rowCounts(prisma: PrismaClient): Promise<RowCounts> {
  const [bookings, histories, keys, payments] = await Promise.all([
    prisma.booking.count(),
    prisma.bookingStatusHistory.count(),
    prisma.idempotencyKey.count(),
    prisma.payment.count(),
  ]);
  return { bookings, histories, keys, payments };
}

/** Waits until the database clock has passed `instant` (polls the DB, no fixed sleep). */
export async function waitForDatabaseTime(prisma: PrismaClient, instant: Date): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const rows = await prisma.$queryRaw<{ passed: boolean }[]>`
      SELECT clock_timestamp() > ${instant} AS passed`;
    if (rows[0]?.passed === true) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`The database clock never passed ${instant.toISOString()}`);
}

export async function databaseNow(prisma: PrismaClient): Promise<Date> {
  const rows = await prisma.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  const now = rows[0]?.now;
  if (now === undefined) {
    throw new Error('no clock');
  }
  return now;
}
