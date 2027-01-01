import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../src/generated/prisma/client';
import {
  BookingSource,
  BookingStatus,
  CancelCategory,
  DayType,
} from '../../src/generated/prisma/enums';

/**
 * Rows for the tests of facility settings, written with Prisma as later modules will write
 * them. Times of day are minutes in Vietnam time (UTC+7, no daylight saving).
 */

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The Vietnam calendar date `days` after today, as YYYY-MM-DD. */
export function vietnamDate(days: number): string {
  return new Date(Date.now() + VIETNAM_OFFSET_MS + days * DAY_MS).toISOString().slice(0, 10);
}

/** The instant of `minute` (0 to 1440) on the Vietnam date `date`. */
export function atVietnam(date: string, minute: number): Date {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) - VIETNAM_OFFSET_MS + minute * 60_000);
}

export const DEMO_LIKE_SETTINGS = {
  name: 'CourtHub Test',
  address: '1 Đường Thử, Cần Thơ',
  phone: '0292 3888 999',
  timezone: 'Asia/Ho_Chi_Minh',
  openMinute: 300,
  closeMinute: 1380,
  minDurationMinutes: 60,
  maxDurationMinutes: 180,
  minLeadMinutes: 30,
  maxAdvanceDays: 14,
  maxPendingPerCustomer: 2,
  depositPercent: 30,
  holdMinutes: 10,
  cancelCutoffHours: 24,
  earlyCheckInMinutes: 15,
  noShowGraceMinutes: 15,
};

/** Puts the settings row back to `values` (the seed's job in a real database). */
export async function resetSettings(
  prisma: PrismaClient,
  values: Partial<typeof DEMO_LIKE_SETTINGS> = {},
): Promise<void> {
  const data = { ...DEMO_LIKE_SETTINGS, ...values, updatedById: null };
  await prisma.facilitySettings.upsert({
    where: { id: 1 },
    create: { id: 1, ...data },
    update: data,
  });
}

/** Replaces the price table: one band per day type from `startMinute` to `endMinute`. */
export async function resetPrices(
  prisma: PrismaClient,
  bands: { dayType: DayType; startMinute: number; endMinute: number }[] = Object.values(
    DayType,
  ).map((dayType) => ({ dayType, startMinute: 0, endMinute: 1440 })),
): Promise<void> {
  await prisma.priceRule.deleteMany();
  await prisma.priceRule.createMany({
    data: bands.map((band) => ({ ...band, pricePerHour: 100_000 })),
  });
}

let lastCourt = 0;

export async function createCourt(
  prisma: PrismaClient,
  overrides: { code?: string; name?: string } = {},
): Promise<{ id: string; name: string }> {
  lastCourt += 1;
  return prisma.court.create({
    data: {
      code: overrides.code ?? `T${String(lastCourt).padStart(3, '0')}`,
      name: overrides.name ?? `Sân thử ${lastCourt}`,
      sortOrder: lastCourt,
    },
    select: { id: true, name: true },
  });
}

export interface BookingFixture {
  courtId: string;
  createdById: string;
  /** Required for ONLINE bookings (PENDING_DEPOSIT). */
  customerId?: string;
  startAt: Date;
  endAt: Date;
  status: BookingStatus;
  /** PENDING_DEPOSIT only. Default: one hour from now. */
  holdExpiresAt?: Date;
}

let lastBooking = 0;

/** Inserts a booking that satisfies every CHECK of the bookings table. */
export async function createBooking(
  prisma: PrismaClient,
  fixture: BookingFixture,
): Promise<{ id: string; code: string }> {
  lastBooking += 1;
  const pending = fixture.status === BookingStatus.PENDING_DEPOSIT;
  const checkedIn =
    fixture.status === BookingStatus.CHECKED_IN || fixture.status === BookingStatus.COMPLETED;
  const cancelled = fixture.status === BookingStatus.CANCELLED;
  return prisma.booking.create({
    data: {
      code: `TB${String(lastBooking).padStart(4, '0')}${randomUUID().slice(0, 4).toUpperCase()}`,
      courtId: fixture.courtId,
      customerId: fixture.customerId ?? null,
      contactName: 'Khách thử',
      contactPhone: '0911111111',
      startAt: fixture.startAt,
      endAt: fixture.endAt,
      status: fixture.status,
      source: pending ? BookingSource.ONLINE : BookingSource.COUNTER,
      totalAmount: 100_000,
      depositAmount: 30_000,
      paidAmount: fixture.status === BookingStatus.COMPLETED ? 100_000 : 0,
      pricingSnapshot: [],
      cancelDeadlineAt: new Date(fixture.startAt.getTime() - DAY_MS),
      refundPercent: 100,
      holdExpiresAt: pending
        ? (fixture.holdExpiresAt ??
          new Date(Math.min(Date.now() + 60 * 60_000, fixture.startAt.getTime())))
        : null,
      checkedInAt: checkedIn ? fixture.startAt : null,
      checkedOutAt: fixture.status === BookingStatus.COMPLETED ? fixture.endAt : null,
      cancelledAt: cancelled ? new Date() : null,
      cancelCategory: cancelled ? CancelCategory.CUSTOMER_REQUEST : null,
      cancelledById: cancelled ? fixture.createdById : null,
      createdById: fixture.createdById,
    },
    select: { id: true, code: true },
  });
}
