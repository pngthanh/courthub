import { ErrorCode } from '../src/common/errors/error-code';
import { BookingStatus, CourtStatus, Role } from '../src/generated/prisma/enums';
import { type AuthTestApp, createAuthTestApp, createUser, login } from './support/auth-test-app';
import { apiCall, book, resetDemoPrices } from './support/booking-api';
import { nextVietnamDateOn } from './support/booking-writer';
import {
  atVietnam,
  createBooking,
  createCourt,
  resetSettings,
  vietnamDate,
} from './support/facility-fixtures';

/**
 * GET /availability: free ranges of the active courts on one date, from the same rules as the
 * booking (maintenance, bookings that hold the court, lead time, booking window), on all pages,
 * and nothing about other customers or maintenance reasons.
 */

let t: AuthTestApp;
let customerToken: string;
let customerId: string;
let adminId: string;

interface Availability {
  courts: { id: string; code: string; freeRanges: { startMinute: number; endMinute: number }[] }[];
  pagination: { totalItems: number; totalPages: number };
  earliestStartAt: string;
  earliestDate: string;
  latestDate: string;
}

beforeAll(async () => {
  t = await createAuthTestApp();
  const customer = await createUser(t.prisma);
  customerId = customer.id;
  customerToken = (await login(t, customer)).accessToken;
  adminId = (await createUser(t.prisma, { role: Role.ADMIN })).id;
});

beforeEach(async () => {
  await resetSettings(t.prisma);
  await resetDemoPrices(t.prisma);
  // Only the courts of the current test are active: earlier tests' courts are switched off.
  await t.prisma.court.updateMany({ data: { status: CourtStatus.INACTIVE } });
});

afterAll(async () => {
  await t.close();
});

async function availability(
  date: string,
  extra = '',
  token = customerToken,
): Promise<Availability> {
  const response = await apiCall(t, 'get', `/availability?date=${date}${extra}`, token).expect(200);
  return response.body as Availability;
}

const wednesday = (): string => nextVietnamDateOn(3);

describe('availability', () => {
  it('is open to every signed-in role, not to visitors', async () => {
    const date = wednesday();
    for (const role of [Role.STAFF, Role.ADMIN]) {
      const token = (await login(t, await createUser(t.prisma, { role }))).accessToken;
      await availability(date, '', token);
    }
    await apiCall(t, 'get', `/availability?date=${date}`).expect(401);
  });

  it('removes maintenance and every booking that holds the court, keeps what does not', async () => {
    const date = wednesday();
    const court = await createCourt(t.prisma);
    const at = (minute: number) => atVietnam(date, minute);
    await t.prisma.courtMaintenance.create({
      data: {
        courtId: court.id,
        startAt: at(360),
        endAt: at(420),
        reason: 'Lý do nội bộ',
        createdById: adminId,
      },
    });
    await t.prisma.courtMaintenance.create({
      data: {
        courtId: court.id,
        startAt: at(480),
        endAt: at(540),
        reason: 'Đã hủy',
        createdById: adminId,
        cancelledAt: new Date(),
      },
    });
    for (const [status, start, end, hold] of [
      [BookingStatus.CONFIRMED, 600, 660, undefined],
      [BookingStatus.PENDING_DEPOSIT, 720, 780, new Date(Date.now() + 3_600_000)],
      [BookingStatus.PENDING_DEPOSIT, 840, 900, new Date(Date.now() - 1_000)], // ran out
      [BookingStatus.CANCELLED, 960, 1020, undefined],
      [BookingStatus.EXPIRED, 1080, 1140, undefined],
    ] as const) {
      await createBooking(t.prisma, {
        courtId: court.id,
        customerId,
        createdById: customerId,
        status,
        startAt: at(start),
        endAt: at(end),
        ...(hold === undefined ? {} : { holdExpiresAt: hold }),
      });
    }
    const result = await availability(date);
    expect(result.courts).toEqual([
      {
        id: court.id,
        code: expect.any(String) as string,
        name: court.name,
        freeRanges: [
          { startMinute: 300, endMinute: 360 },
          { startMinute: 420, endMinute: 600 },
          { startMinute: 660, endMinute: 720 },
          { startMinute: 780, endMinute: 1380 },
        ],
      },
    ]);
    const text = JSON.stringify(result);
    expect(text).not.toContain('Lý do nội bộ');
    expect(text).not.toContain('Khách thử');
    expect(text).not.toContain('0911111111');
  });

  it('reflects a booking just made', async () => {
    const date = wednesday();
    const court = await createCourt(t.prisma);
    expect(
      (
        await book(t, customerToken, {
          courtId: court.id,
          date,
          startTime: '15:30',
          endTime: '16:30',
        })
      ).status,
    ).toBe(201);
    expect((await availability(date)).courts[0]?.freeRanges).toEqual([
      { startMinute: 300, endMinute: 930 },
      { startMinute: 990, endMinute: 1380 },
    ]);
  });

  it('lists active courts only, in display order, on every page', async () => {
    const date = wednesday();
    const courts = [
      await createCourt(t.prisma),
      await createCourt(t.prisma),
      await createCourt(t.prisma),
    ];
    await t.prisma.court.update({
      where: { id: courts[1]?.id },
      data: { status: CourtStatus.INACTIVE },
    });
    await t.prisma.court.update({ where: { id: courts[2]?.id }, data: { sortOrder: 0 } });
    const first = await availability(date, '&pageSize=1');
    const second = await availability(date, '&pageSize=1&page=2');
    expect(first.pagination).toMatchObject({ totalItems: 2, totalPages: 2 });
    expect([...first.courts, ...second.courts].map((court) => court.id)).toEqual([
      courts[2]?.id,
      courts[0]?.id,
    ]);
    await apiCall(t, 'get', `/availability?date=${date}&pageSize=51`, customerToken).expect(400);
  });

  it('finds courts by code or name, any letter case, wildcards taken literally (M7)', async () => {
    const date = wednesday();
    const a = await createCourt(t.prisma, { code: 'Z9_A', name: 'Sân Mái Che' });
    const b = await createCourt(t.prisma, { code: 'Z9XB', name: 'Sân ngoài trời' });
    const ids = async (extra: string) =>
      (await availability(date, extra)).courts.map((court) => court.id);
    expect(await ids('&q=z9')).toEqual([a.id, b.id]);
    expect(await ids(`&q=${encodeURIComponent('MÁI CHE')}`)).toEqual([a.id]);
    // "_" and "%" are letters here, not LIKE wildcards.
    expect(await ids('&q=Z9_')).toEqual([a.id]);
    expect(await ids(`&q=${encodeURIComponent('%')}`)).toEqual([]);
    // Blank is no filter (M6 behaviour); only active courts are searched.
    expect(await ids('&q=%20%20')).toEqual([a.id, b.id]);
    await t.prisma.court.update({ where: { id: b.id }, data: { status: CourtStatus.INACTIVE } });
    const found = await availability(date, '&q=z9');
    expect(found.courts.map((court) => court.id)).toEqual([a.id]);
    expect(found.pagination).toMatchObject({ totalItems: 1, totalPages: 1 });
    await apiCall(t, 'get', `/availability?date=${date}&q=${'x'.repeat(51)}`, customerToken).expect(
      400,
    );
  });

  it('starts today at the earliest allowed start and refuses dates out of the window', async () => {
    await resetSettings(t.prisma, { openMinute: 0, closeMinute: 1440, minLeadMinutes: 60 });
    await createCourt(t.prisma);
    const today = await availability(vietnamDate(0));
    const earliest = new Date(today.earliestStartAt);
    const local = new Date(earliest.getTime() + 7 * 3_600_000);
    const ranges = today.courts[0]?.freeRanges ?? [];
    if (local.toISOString().slice(0, 10) === vietnamDate(0)) {
      expect(ranges[0]?.startMinute).toBe(local.getUTCHours() * 60 + local.getUTCMinutes());
    } else {
      expect(ranges).toEqual([]);
    }
    expect(earliest.getTime() - Date.now()).toBeGreaterThanOrEqual(60 * 60_000 - 5_000);
    expect(today).toMatchObject({ earliestDate: vietnamDate(0), latestDate: vietnamDate(14) });

    for (const date of [vietnamDate(-1), vietnamDate(15)]) {
      const response = await apiCall(t, 'get', `/availability?date=${date}`, customerToken).expect(
        422,
      );
      expect(response.body).toMatchObject({ code: ErrorCode.BookingDateOutOfRange });
    }
    await apiCall(t, 'get', '/availability?date=2027-02-30', customerToken).expect(400);
  });
});
