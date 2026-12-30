/** Sample API bodies of online booking (M6) for component tests. */
import { CUSTOMER } from './fake-api';
import { WEEKDAY_QUOTE } from './m5-fixtures';

export const COURT_A = { id: '1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a', code: 'C01', name: 'Sân 1' };
export const COURT_B = { id: '2b2b2b2b-2b2b-4b2b-8b2b-2b2b2b2b2b2b', code: 'C02', name: 'Sân 2' };

/** Wednesday 2027-01-06: court A is taken 15:30–16:30, court B is free all day. */
export function availability(overrides: object = {}) {
  return {
    date: '2027-01-06',
    openMinute: 300,
    closeMinute: 1380,
    slotMinutes: 30,
    minDurationMinutes: 60,
    maxDurationMinutes: 180,
    earliestStartAt: '2027-01-05T03:30:00.000Z',
    earliestDate: '2027-01-05',
    latestDate: '2027-01-19',
    courts: [
      {
        ...COURT_A,
        freeRanges: [
          { startMinute: 300, endMinute: 930 },
          { startMinute: 990, endMinute: 1380 },
        ],
      },
      { ...COURT_B, freeRanges: [{ startMinute: 300, endMinute: 1380 }] },
    ],
    pagination: { page: 1, pageSize: 50, totalItems: 2, totalPages: 1 },
    serverTime: '2027-01-05T03:00:00.000Z',
    ...overrides,
  };
}

export const FINGERPRINT_A = 'a'.repeat(64);
export const FINGERPRINT_B = 'b'.repeat(64);

/** The M5 acceptance quote (15:30–16:30, 80,000 / 24,000) with M6 terms. */
export const BOOKING_QUOTE = {
  ...WEEKDAY_QUOTE,
  terms: { holdMinutes: 10, cancelDeadlineAt: '2027-01-05T08:30:00.000Z', refundPercent: 100 },
  fingerprint: FINGERPRINT_A,
};

export const BOOKING_ID = '9c9c9c9c-9c9c-4c9c-8c9c-9c9c9c9c9c9c';

export function booking(overrides: object = {}) {
  return {
    id: BOOKING_ID,
    code: 'CH7K3M9Q2X',
    status: 'PENDING_DEPOSIT',
    source: 'ONLINE',
    court: COURT_B,
    date: '2027-01-06',
    startTime: '15:30',
    endTime: '16:30',
    startAt: '2027-01-06T08:30:00.000Z',
    endAt: '2027-01-06T09:30:00.000Z',
    totalAmount: 80_000,
    depositAmount: 24_000,
    paidAmount: 0,
    amountDue: 80_000,
    depositDue: 24_000,
    pricing: {
      dayType: 'WEEKDAY',
      holidayName: null,
      depositPercent: 30,
      segments: WEEKDAY_QUOTE.segments,
    },
    cancelDeadlineAt: '2027-01-05T08:30:00.000Z',
    refundPercent: 100,
    holdExpiresAt: '2027-01-05T03:10:00.000Z',
    holdActive: true,
    createdAt: '2027-01-05T03:00:00.000Z',
    serverTime: '2027-01-05T03:00:00.000Z',
    ...overrides,
  };
}

export function bookingDetail(overrides: object = {}) {
  return {
    ...booking(overrides),
    history: [
      {
        fromStatus: null,
        toStatus: 'PENDING_DEPOSIT',
        actorType: 'USER',
        reasonCode: 'BOOKING_CREATED',
        at: '2027-01-05T03:00:00.000Z',
      },
    ],
  };
}

export const OTHER_CUSTOMER = {
  ...CUSTOMER,
  id: '0d0d0d0d-0d0d-4d0d-8d0d-0d0d0d0d0d0d',
  email: 'binh@example.com',
  fullName: 'Trần Thị Bình',
  phone: '0987654321',
} as const;
