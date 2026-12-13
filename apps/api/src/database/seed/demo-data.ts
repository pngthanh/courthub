import { DayType, Role } from '../../generated/prisma/enums';
import { addDays } from './demo-time';

/**
 * Reference and demo data loaded by `pnpm db:seed`.
 *
 * The values follow the approved project design: opening hours, booking limits and the demo price
 * list are its defaults. After seeding, the settings and price list belong to the Admin; running
 * the seed again never overwrites them.
 */

export const DEMO_FACILITY_SETTINGS = {
  id: 1,
  name: 'CourtHub',
  address: 'Địa chỉ demo, cập nhật trong phần cấu hình',
  phone: '0900000000',
  timezone: 'Asia/Ho_Chi_Minh',
  openMinute: 5 * 60,
  closeMinute: 23 * 60,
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
} as const;

export interface DemoCourt {
  code: string;
  name: string;
  sortOrder: number;
}

export const DEMO_COURTS: readonly DemoCourt[] = [1, 2, 3, 4, 5, 6].map((number) => ({
  code: `C0${number}`,
  name: `Sân ${number}`,
  sortOrder: number,
}));

export interface PriceBand {
  /** Minutes after local midnight, inclusive. */
  startMinute: number;
  /** Minutes after local midnight, exclusive. */
  endMinute: number;
  /** Whole dong per hour, a multiple of 1,000. */
  pricePerHour: number;
}

/**
 * Demo price list: weekdays 60,000 đ/h before 16:00 and 100,000 đ/h from 16:00; weekends and
 * holidays 100,000 đ/h all day. The bands cover the whole day, so moving the opening hours later
 * does not leave any bookable time without a price.
 */
export const DEMO_PRICE_BANDS: Readonly<Record<DayType, readonly PriceBand[]>> = {
  [DayType.WEEKDAY]: [
    { startMinute: 0, endMinute: 16 * 60, pricePerHour: 60_000 },
    { startMinute: 16 * 60, endMinute: 24 * 60, pricePerHour: 100_000 },
  ],
  [DayType.WEEKEND]: [{ startMinute: 0, endMinute: 24 * 60, pricePerHour: 100_000 }],
  [DayType.HOLIDAY]: [{ startMinute: 0, endMinute: 24 * 60, pricePerHour: 100_000 }],
};

export interface DemoHoliday {
  /** Local date, YYYY-MM-DD. */
  date: string;
  name: string;
}

function holidayRange(firstDate: string, days: number, name: string): DemoHoliday[] {
  return Array.from({ length: days }, (_, offset) => ({ date: addDays(firstDate, offset), name }));
}

/**
 * Public holidays of 2027 in Vietnam that were officially announced when this list was written.
 * Admins keep the list up to date (adding a year, or days the government announces later).
 */
export const DEMO_HOLIDAYS: readonly DemoHoliday[] = [
  { date: '2027-01-01', name: 'Tết Dương lịch' },
  ...holidayRange('2027-02-04', 7, 'Tết Nguyên đán'),
  { date: '2027-04-16', name: 'Giỗ Tổ Hùng Vương' },
  { date: '2027-04-30', name: 'Ngày Giải phóng miền Nam, thống nhất đất nước' },
  { date: '2027-05-01', name: 'Ngày Quốc tế Lao động' },
  { date: '2027-09-02', name: 'Quốc khánh' },
  { date: '2027-09-03', name: 'Quốc khánh' },
];

export type DemoUserKey = 'admin' | 'staff' | 'customer';

export interface DemoUser {
  email: string;
  phone: string;
  fullName: string;
  role: Role;
}

/**
 * One account per role. Their password comes from SEED_DEMO_PASSWORD (never from this file), and
 * the `.test` domain is reserved, so these addresses can never belong to a real mailbox.
 */
export const DEMO_USERS: Readonly<Record<DemoUserKey, DemoUser>> = {
  admin: {
    email: 'admin@courthub.test',
    phone: '0900000001',
    fullName: 'Quản trị viên Demo',
    role: Role.ADMIN,
  },
  staff: {
    email: 'staff@courthub.test',
    phone: '0900000002',
    fullName: 'Nhân viên Demo',
    role: Role.STAFF,
  },
  customer: {
    email: 'customer@courthub.test',
    phone: '0900000003',
    fullName: 'Khách hàng Demo',
    role: Role.CUSTOMER,
  },
};

/** Walk-in customer of the sample counter booking (no account). */
export const DEMO_WALK_IN_CONTACT = { name: 'Khách vãng lai Demo', phone: '0900000010' } as const;
