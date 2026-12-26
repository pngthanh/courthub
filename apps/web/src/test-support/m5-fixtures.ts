/** Sample API bodies of M5 (courts, maintenance, prices, quotes) for component tests. */

export const COURT = {
  id: '3a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  code: 'S01',
  name: 'Sân 1',
  description: 'Gần cửa ra vào',
  status: 'ACTIVE',
  sortOrder: 1,
  createdAt: '2027-01-01T01:00:00.000Z',
  updatedAt: '2027-01-02T01:00:00.000Z',
} as const;

export const INACTIVE_COURT = {
  ...COURT,
  id: '4b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e',
  code: 'S02',
  name: 'Sân 2',
  description: null,
  status: 'INACTIVE',
  sortOrder: 2,
} as const;

export function page(items: readonly object[], pagination: object = {}) {
  return {
    status: 200,
    body: {
      items,
      pagination: {
        page: 1,
        pageSize: 20,
        totalItems: items.length,
        totalPages: items.length > 0 ? 1 : 0,
        ...pagination,
      },
    },
  };
}

export const HOURS = {
  timezone: 'Asia/Ho_Chi_Minh',
  openMinute: 300,
  closeMinute: 1380,
  minDurationMinutes: 60,
  maxDurationMinutes: 180,
  slotMinutes: 30,
  today: '2027-01-05',
};

export const MAINTENANCE = {
  id: '5c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f',
  court: { id: COURT.id, code: COURT.code, name: COURT.name },
  startAt: '2027-01-06T01:00:00.000Z',
  endAt: '2027-01-06T03:00:00.000Z',
  reason: 'Thay lưới',
  state: 'SCHEDULED',
  createdBy: { id: '8b3c4d5e-0d6b-4c55-9a64-0b1f3f0a2b13', fullName: 'Trần Quản Trị' },
  createdAt: '2027-01-05T01:00:00.000Z',
  cancelledAt: null,
};

export const VERSION_A = 'a'.repeat(64);
export const VERSION_B = 'b'.repeat(64);
export const VERSION_C = 'c'.repeat(64);

export function priceTable(
  overrides: { weekday?: object; weekend?: object; holiday?: object } = {},
) {
  return {
    openMinute: 300,
    closeMinute: 1380,
    dayTypes: [
      {
        dayType: 'WEEKDAY',
        version: VERSION_A,
        bands: [
          { startMinute: 0, endMinute: 960, pricePerHour: 60_000 },
          { startMinute: 960, endMinute: 1440, pricePerHour: 100_000 },
        ],
        ...overrides.weekday,
      },
      {
        dayType: 'WEEKEND',
        version: VERSION_B,
        bands: [{ startMinute: 0, endMinute: 1440, pricePerHour: 100_000 }],
        ...overrides.weekend,
      },
      {
        dayType: 'HOLIDAY',
        version: VERSION_C,
        bands: [{ startMinute: 0, endMinute: 1440, pricePerHour: 100_000 }],
        ...overrides.holiday,
      },
    ],
  };
}

/** The acceptance quote: a weekday 15:30–16:30, 30,000 + 50,000. */
export const WEEKDAY_QUOTE = {
  date: '2027-01-06',
  dayType: 'WEEKDAY',
  holidayName: null,
  startAt: '2027-01-06T08:30:00.000Z',
  endAt: '2027-01-06T09:30:00.000Z',
  durationMinutes: 60,
  segments: [
    {
      startAt: '2027-01-06T08:30:00.000Z',
      endAt: '2027-01-06T09:00:00.000Z',
      pricePerHour: 60_000,
      amount: 30_000,
    },
    {
      startAt: '2027-01-06T09:00:00.000Z',
      endAt: '2027-01-06T09:30:00.000Z',
      pricePerHour: 100_000,
      amount: 50_000,
    },
  ],
  totalAmount: 80_000,
  depositPercent: 30,
  depositAmount: 24_000,
  remainingAmount: 56_000,
  quotedAt: '2027-01-05T03:00:00.000Z',
};
