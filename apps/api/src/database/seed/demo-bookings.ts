import {
  ActorType,
  BookingSource,
  BookingStatus,
  CancelCategory,
  PaymentKind,
  PaymentMethod,
} from '../../generated/prisma/enums';
import {
  DEMO_FACILITY_SETTINGS,
  DEMO_HOLIDAYS,
  DEMO_PRICE_BANDS,
  DEMO_USERS,
  DEMO_WALK_IN_CONTACT,
  type DemoUserKey,
} from './demo-data';
import { depositAmount, dayTypeOf, priceBooking, type PricingSnapshot } from './demo-pricing';
import { addDays, addMinutes, atLocal, localDateOf, localMinuteOf } from './demo-time';

/**
 * Sample bookings, one or more in each of the 7 statuses, built as they would look after the real
 * flow had run: the status history, the payments and every timestamp agree with each other and
 * with the database rules. Times are relative to `now`, so the sample always shows past, current
 * and upcoming bookings.
 *
 * This is a pure function (no database, no clock): the unit tests call it with fixed instants.
 */

export interface DemoPaymentPlan {
  /** Lets a correction refer to the payment it reverses. */
  key: string;
  kind: PaymentKind;
  method: PaymentMethod;
  amount: number;
  /** Payment being corrected (CORRECTION_REFUND only). */
  reverses?: string;
  reason?: string;
  reference?: string;
  /** Staff member who recorded it; null for steps the system records by itself. */
  recordedBy: DemoUserKey | null;
  at: Date;
}

export interface DemoHistoryPlan {
  from: BookingStatus | null;
  to: BookingStatus;
  /** 'system' for automatic changes (expired hold, automatic no-show). */
  actor: DemoUserKey | 'system';
  reasonCode: string;
  at: Date;
}

export interface DemoBookingPlan {
  code: string;
  courtCode: string;
  customer: DemoUserKey | null;
  contactName: string;
  contactPhone: string;
  startAt: Date;
  endAt: Date;
  status: BookingStatus;
  source: BookingSource;
  totalAmount: number;
  depositAmount: number;
  paidAmount: number;
  pricingSnapshot: PricingSnapshot;
  cancelDeadlineAt: Date;
  refundPercent: number;
  holdExpiresAt: Date | null;
  checkedInAt: Date | null;
  checkedOutAt: Date | null;
  cancelledAt: Date | null;
  cancelCategory: CancelCategory | null;
  cancelNote: string | null;
  cancelledBy: DemoUserKey | null;
  createdBy: DemoUserKey;
  note: string | null;
  createdAt: Date;
  /** Time of the last change (`updated_at`). */
  updatedAt: Date;
  payments: DemoPaymentPlan[];
  history: DemoHistoryPlan[];
}

/** Statuses that hold the court (the ones the exclusion constraint compares). */
export const OCCUPYING_STATUSES: ReadonlySet<BookingStatus> = new Set([
  BookingStatus.PENDING_DEPOSIT,
  BookingStatus.CONFIRMED,
  BookingStatus.CHECKED_IN,
]);

const COLLECTED_KINDS: ReadonlySet<PaymentKind> = new Set([
  PaymentKind.DEPOSIT,
  PaymentKind.COLLECTION,
]);

/** Amount paid = collections − refunds (the ledger rule). */
export function paidAmountOf(payments: readonly DemoPaymentPlan[]): number {
  return payments.reduce(
    (sum, payment) => sum + (COLLECTED_KINDS.has(payment.kind) ? payment.amount : -payment.amount),
    0,
  );
}

const settings = DEMO_FACILITY_SETTINGS;
const holidays: ReadonlySet<string> = new Set(DEMO_HOLIDAYS.map((holiday) => holiday.date));
const customer = DEMO_USERS.customer;

interface Slot {
  date: string;
  startMinute: number;
  durationMinutes: number;
}

interface DraftBooking {
  code: string;
  courtCode: string;
  slot: Slot;
  source: BookingSource;
  createdAt: Date;
  createdBy: DemoUserKey;
}

/** Fields every plan shares, derived from the slot with the default policy (BR-17, BR-18). */
function baseBooking(draft: DraftBooking) {
  const { date, startMinute, durationMinutes } = draft.slot;
  const endMinute = startMinute + durationMinutes;
  const dayType = dayTypeOf(date, holidays);
  const price = priceBooking(date, startMinute, endMinute, dayType, DEMO_PRICE_BANDS[dayType]);
  const startAt = atLocal(date, startMinute);
  const online = draft.source === BookingSource.ONLINE;

  return {
    code: draft.code,
    courtCode: draft.courtCode,
    customer: online ? ('customer' as const) : null,
    contactName: online ? customer.fullName : DEMO_WALK_IN_CONTACT.name,
    contactPhone: online ? customer.phone : DEMO_WALK_IN_CONTACT.phone,
    startAt,
    endAt: atLocal(date, endMinute),
    source: draft.source,
    totalAmount: price.totalAmount,
    depositAmount: depositAmount(price.totalAmount, settings.depositPercent),
    pricingSnapshot: price.snapshot,
    cancelDeadlineAt: addMinutes(startAt, -settings.cancelCutoffHours * 60),
    refundPercent: 100,
    holdExpiresAt: online ? addMinutes(draft.createdAt, settings.holdMinutes) : null,
    checkedInAt: null,
    checkedOutAt: null,
    cancelledAt: null,
    cancelCategory: null,
    cancelNote: null,
    cancelledBy: null,
    createdBy: draft.createdBy,
    note: null,
    createdAt: draft.createdAt,
  };
}

type BookingFields = Omit<DemoBookingPlan, 'paidAmount' | 'updatedAt'>;

function finish(fields: BookingFields): DemoBookingPlan {
  const moments = [
    fields.createdAt,
    ...fields.payments.map((payment) => payment.at),
    ...fields.history.map((entry) => entry.at),
  ];
  return {
    ...fields,
    paidAmount: paidAmountOf(fields.payments),
    updatedAt: new Date(Math.max(...moments.map((moment) => moment.getTime()))),
  };
}

function created(to: BookingStatus, actor: DemoUserKey, at: Date): DemoHistoryPlan {
  return { from: null, to, actor, reasonCode: 'BOOKING_CREATED', at };
}

/** The customer pays the deposit online 3 minutes after booking, inside the 10-minute hold. */
function onlineDeposit(code: string, amount: number, createdAt: Date): DemoPaymentPlan {
  return {
    key: 'deposit',
    kind: PaymentKind.DEPOSIT,
    method: PaymentMethod.SIMULATED_ONLINE,
    amount,
    reference: `SIM-${code}`,
    recordedBy: null,
    at: addMinutes(createdAt, 3),
  };
}

function depositPaid(at: Date): DemoHistoryPlan {
  return {
    from: BookingStatus.PENDING_DEPOSIT,
    to: BookingStatus.CONFIRMED,
    actor: 'customer',
    reasonCode: 'DEPOSIT_PAID',
    at,
  };
}

/** Online booking whose deposit was paid: created → PENDING_DEPOSIT → CONFIRMED. */
function confirmedOnline(draft: DraftBooking) {
  const base = baseBooking(draft);
  const deposit = onlineDeposit(draft.code, base.depositAmount, draft.createdAt);
  return {
    base,
    deposit,
    history: [
      created(BookingStatus.PENDING_DEPOSIT, 'customer', draft.createdAt),
      depositPaid(deposit.at),
    ],
  };
}

/** The slot used for the CHECKED_IN sample: the current one while the facility is open. */
function checkedInSlot(today: string, nowMinute: number): Slot {
  const lastStart = settings.closeMinute - 60;
  if (nowMinute >= settings.openMinute && nowMinute < lastStart) {
    return { date: today, startMinute: Math.floor(nowMinute / 30) * 30, durationMinutes: 60 };
  }
  // Outside opening hours: an evening booking that has ended while the customer is still checked
  // in (shown as "overtime" on the schedule, BR-28).
  const date = nowMinute < settings.openMinute ? addDays(today, -1) : today;
  return { date, startMinute: 20 * 60 + 30, durationMinutes: 90 };
}

export function buildDemoBookings(now: Date): DemoBookingPlan[] {
  const today = localDateOf(now);
  const nowMinute = localMinuteOf(now);
  const day = (offset: number) => addDays(today, offset);
  const plans: DemoBookingPlan[] = [];

  // EXPIRED: the hold ran out without a deposit and the background job released it.
  {
    const createdAt = atLocal(day(-2), 10 * 60);
    const base = baseBooking({
      code: 'DEMO01',
      courtCode: 'C01',
      slot: { date: day(-2), startMinute: 18 * 60, durationMinutes: 60 },
      source: BookingSource.ONLINE,
      createdAt,
      createdBy: 'customer',
    });
    plans.push(
      finish({
        ...base,
        status: BookingStatus.EXPIRED,
        payments: [],
        history: [
          created(BookingStatus.PENDING_DEPOSIT, 'customer', createdAt),
          {
            from: BookingStatus.PENDING_DEPOSIT,
            to: BookingStatus.EXPIRED,
            actor: 'system',
            reasonCode: 'HOLD_EXPIRED',
            at: addMinutes(createdAt, settings.holdMinutes + 1),
          },
        ],
      }),
    );
  }

  // COMPLETED: deposit online, check-in, rest paid in cash at check-out.
  {
    const { base, deposit, history } = confirmedOnline({
      code: 'DEMO02',
      courtCode: 'C02',
      slot: { date: day(-1), startMinute: 17 * 60, durationMinutes: 120 },
      source: BookingSource.ONLINE,
      createdAt: atLocal(day(-3), 9 * 60),
      createdBy: 'customer',
    });
    const checkedInAt = addMinutes(base.startAt, -10);
    const checkedOutAt = base.endAt;
    plans.push(
      finish({
        ...base,
        status: BookingStatus.COMPLETED,
        checkedInAt,
        checkedOutAt,
        payments: [
          deposit,
          {
            key: 'balance',
            kind: PaymentKind.COLLECTION,
            method: PaymentMethod.CASH,
            amount: base.totalAmount - deposit.amount,
            recordedBy: 'staff',
            at: checkedOutAt,
          },
        ],
        history: [
          ...history,
          {
            from: BookingStatus.CONFIRMED,
            to: BookingStatus.CHECKED_IN,
            actor: 'staff',
            reasonCode: 'CHECKED_IN',
            at: checkedInAt,
          },
          {
            from: BookingStatus.CHECKED_IN,
            to: BookingStatus.COMPLETED,
            actor: 'staff',
            reasonCode: 'CHECKED_OUT',
            at: checkedOutAt,
          },
        ],
      }),
    );
  }

  // NO_SHOW: confirmed, never checked in; the system marked it after the end time (BR-27).
  {
    const { base, deposit, history } = confirmedOnline({
      code: 'DEMO03',
      courtCode: 'C03',
      slot: { date: day(-1), startMinute: 6 * 60, durationMinutes: 60 },
      source: BookingSource.ONLINE,
      createdAt: atLocal(day(-4), 20 * 60),
      createdBy: 'customer',
    });
    plans.push(
      finish({
        ...base,
        status: BookingStatus.NO_SHOW,
        payments: [deposit],
        history: [
          ...history,
          {
            from: BookingStatus.CONFIRMED,
            to: BookingStatus.NO_SHOW,
            actor: 'system',
            reasonCode: 'AUTO_NO_SHOW',
            at: addMinutes(base.endAt, 1),
          },
        ],
      }),
    );
  }

  // CANCELLED: the customer cancelled before the deadline and got the deposit back (BR-23).
  {
    const { base, deposit, history } = confirmedOnline({
      code: 'DEMO04',
      courtCode: 'C04',
      slot: { date: day(3), startMinute: 19 * 60, durationMinutes: 60 },
      source: BookingSource.ONLINE,
      createdAt: atLocal(day(-1), 20 * 60),
      createdBy: 'customer',
    });
    const cancelledAt = atLocal(day(-1), 21 * 60);
    plans.push(
      finish({
        ...base,
        status: BookingStatus.CANCELLED,
        cancelledAt,
        cancelCategory: CancelCategory.CUSTOMER_REQUEST,
        cancelledBy: 'customer',
        payments: [
          deposit,
          {
            key: 'refund',
            kind: PaymentKind.CANCELLATION_REFUND,
            method: deposit.method,
            amount: (deposit.amount * base.refundPercent) / 100,
            recordedBy: null,
            at: cancelledAt,
          },
        ],
        history: [
          ...history,
          {
            from: BookingStatus.CONFIRMED,
            to: BookingStatus.CANCELLED,
            actor: 'customer',
            reasonCode: CancelCategory.CUSTOMER_REQUEST,
            at: cancelledAt,
          },
        ],
      }),
    );
  }

  // CONFIRMED online: deposit paid a few minutes ago, playing tomorrow evening.
  {
    const { base, deposit, history } = confirmedOnline({
      code: 'DEMO05',
      courtCode: 'C01',
      slot: { date: day(1), startMinute: 18 * 60, durationMinutes: 120 },
      source: BookingSource.ONLINE,
      createdAt: addMinutes(now, -20),
      createdBy: 'customer',
    });
    plans.push(finish({ ...base, status: BookingStatus.CONFIRMED, payments: [deposit], history }));
  }

  // CONFIRMED at the counter for a walk-in: a cash payment entered by mistake was reversed with a
  // correction and recorded again as a bank transfer (BR-22).
  {
    const createdAt = addMinutes(now, -60);
    const base = baseBooking({
      code: 'DEMO06',
      courtCode: 'C05',
      slot: { date: day(1), startMinute: 7 * 60, durationMinutes: 90 },
      source: BookingSource.COUNTER,
      createdAt,
      createdBy: 'staff',
    });
    const prepaid = 50_000;
    plans.push(
      finish({
        ...base,
        status: BookingStatus.CONFIRMED,
        payments: [
          {
            key: 'cash',
            kind: PaymentKind.COLLECTION,
            method: PaymentMethod.CASH,
            amount: prepaid,
            recordedBy: 'staff',
            at: addMinutes(createdAt, 2),
          },
          {
            key: 'correction',
            kind: PaymentKind.CORRECTION_REFUND,
            method: PaymentMethod.CASH,
            amount: prepaid,
            reverses: 'cash',
            reason: 'Ghi nhầm phương thức, khách đã chuyển khoản',
            recordedBy: 'staff',
            at: addMinutes(createdAt, 5),
          },
          {
            key: 'transfer',
            kind: PaymentKind.COLLECTION,
            method: PaymentMethod.BANK_TRANSFER,
            amount: prepaid,
            reference: 'CK-DEMO06',
            recordedBy: 'staff',
            at: addMinutes(createdAt, 6),
          },
        ],
        history: [created(BookingStatus.CONFIRMED, 'staff', createdAt)],
      }),
    );
  }

  // PENDING_DEPOSIT: just booked, the 10-minute hold is still running.
  {
    const base = baseBooking({
      code: 'DEMO07',
      courtCode: 'C02',
      slot: { date: day(2), startMinute: 17 * 60, durationMinutes: 60 },
      source: BookingSource.ONLINE,
      createdAt: now,
      createdBy: 'customer',
    });
    plans.push(
      finish({
        ...base,
        status: BookingStatus.PENDING_DEPOSIT,
        payments: [],
        history: [created(BookingStatus.PENDING_DEPOSIT, 'customer', now)],
      }),
    );
  }

  // CHECKED_IN: the customer is on court right now (or overtime outside opening hours).
  {
    const slot = checkedInSlot(today, nowMinute);
    const startAt = atLocal(slot.date, slot.startMinute);
    const { base, deposit, history } = confirmedOnline({
      code: 'DEMO08',
      courtCode: 'C06',
      slot,
      source: BookingSource.ONLINE,
      createdAt: addMinutes(startAt, -26 * 60),
      createdBy: 'customer',
    });
    const checkedInAt = addMinutes(base.startAt, -10);
    plans.push(
      finish({
        ...base,
        status: BookingStatus.CHECKED_IN,
        checkedInAt,
        payments: [deposit],
        history: [
          ...history,
          {
            from: BookingStatus.CONFIRMED,
            to: BookingStatus.CHECKED_IN,
            actor: 'staff',
            reasonCode: 'CHECKED_IN',
            at: checkedInAt,
          },
        ],
      }),
    );
  }

  return plans;
}

/** Actor type stored in the history row for a plan entry. */
export function actorTypeOf(actor: DemoHistoryPlan['actor']): ActorType {
  return actor === 'system' ? ActorType.SYSTEM : ActorType.USER;
}
