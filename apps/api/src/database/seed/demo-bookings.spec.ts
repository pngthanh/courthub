import {
  BookingSource,
  BookingStatus,
  CancelCategory,
  PaymentKind,
} from '../../generated/prisma/enums';
import {
  buildDemoBookings,
  OCCUPYING_STATUSES,
  paidAmountOf,
  type DemoBookingPlan,
} from './demo-bookings';
import { DEMO_COURTS, DEMO_FACILITY_SETTINGS } from './demo-data';
import { localDateOf, localMinuteOf } from './demo-time';

const settings = DEMO_FACILITY_SETTINGS;
const HALF_HOUR_MS = 30 * 60_000;

/**
 * Instants (UTC) spread over the local day, so every branch of the plan is exercised: before
 * opening, the opening minute, daytime, the last full hour, after the last start, late night, a
 * year change and the Tết holidays.
 */
const NOW_SAMPLES = [
  '2026-12-13T17:30:00.000Z', // 00:30 local, before opening
  '2026-12-13T22:00:00.000Z', // 05:00 local, opening time
  '2026-12-14T03:17:42.123Z', // 10:17 local
  '2026-12-14T14:59:59.999Z', // 21:59 local, last slot that still fits an hour
  '2026-12-14T15:00:00.000Z', // 22:00 local, after the last start
  '2026-12-14T16:45:00.000Z', // 23:45 local
  '2026-12-31T16:30:00.000Z', // 23:30 local on New Year's Eve
  '2027-02-04T05:00:00.000Z', // 12:00 local, first day of Tết
];

function isOnHalfHour(instant: Date): boolean {
  return instant.getTime() % HALF_HOUR_MS === 0;
}

/** Every rule that a CHECK or exclusion constraint of the migration enforces. */
function databaseRuleViolations(plan: DemoBookingPlan): string[] {
  const problems: string[] = [];
  const fail = (rule: string) => problems.push(`${plan.code}: ${rule}`);
  const has = (value: unknown) => value !== null;

  if (!(plan.endAt > plan.startAt)) fail('end after start');
  if (!isOnHalfHour(plan.startAt) || !isOnHalfHour(plan.endAt)) fail('30-minute grid');
  if (!/^0\d{9}$/.test(plan.contactPhone)) fail('contact phone format');
  if (plan.source === BookingSource.ONLINE && plan.customer === null) fail('online customer');
  if (!(plan.totalAmount > 0)) fail('total > 0');
  if (plan.depositAmount < 0 || plan.depositAmount > plan.totalAmount) fail('deposit range');
  if (plan.paidAmount < 0 || plan.paidAmount > plan.totalAmount) fail('paid range');
  if (plan.status === BookingStatus.COMPLETED && plan.paidAmount !== plan.totalAmount) {
    fail('completed means fully paid');
  }
  if (plan.refundPercent < 0 || plan.refundPercent > 100) fail('refund percent');
  if (plan.cancelDeadlineAt > plan.startAt) fail('cancel deadline before start');
  if (plan.status === BookingStatus.PENDING_DEPOSIT && plan.holdExpiresAt === null) {
    fail('pending booking has a hold');
  }
  if (plan.holdExpiresAt !== null && plan.source !== BookingSource.ONLINE) fail('hold source');
  if (plan.holdExpiresAt !== null && plan.holdExpiresAt > plan.startAt) fail('hold before start');
  const checkedInStatus =
    plan.status === BookingStatus.CHECKED_IN || plan.status === BookingStatus.COMPLETED;
  if (has(plan.checkedInAt) !== checkedInStatus) fail('checked_in_at matches status');
  if (has(plan.checkedOutAt) !== (plan.status === BookingStatus.COMPLETED)) {
    fail('checked_out_at matches status');
  }
  if (plan.checkedOutAt !== null && plan.checkedInAt !== null) {
    if (plan.checkedOutAt < plan.checkedInAt) fail('check-out after check-in');
  }
  const cancelled = plan.status === BookingStatus.CANCELLED;
  if (has(plan.cancelledAt) !== cancelled) fail('cancelled_at matches status');
  if (has(plan.cancelCategory) !== cancelled || has(plan.cancelledBy) !== cancelled) {
    fail('cancellation fields together');
  }
  if (plan.cancelNote !== null && !cancelled) fail('cancel note only when cancelled');
  // Blank means what String.prototype.trim() removes, as in the database's is_not_blank().
  const isBlank = (text: string | null | undefined) => (text ?? '').trim() === '';
  if (plan.cancelCategory === CancelCategory.OTHER && isBlank(plan.cancelNote)) {
    fail('note required for OTHER');
  }
  if (isBlank(plan.code) || isBlank(plan.contactName)) fail('required text not blank');

  for (const payment of plan.payments) {
    if (!(payment.amount > 0)) fail(`payment ${payment.key} amount > 0`);
    const isCorrection = payment.kind === PaymentKind.CORRECTION_REFUND;
    if ((payment.reverses !== undefined) !== isCorrection) fail('correction target');
    if (isCorrection && isBlank(payment.reason)) fail('correction reason');
  }

  for (const entry of plan.history) {
    if (entry.from === entry.to) fail('history changes the status');
    if (!/^[A-Z][A-Z_]*$/.test(entry.reasonCode)) fail('history reason code format');
  }
  return problems;
}

describe.each(NOW_SAMPLES)('buildDemoBookings at %s', (iso) => {
  const now = new Date(iso);
  const plans = buildDemoBookings(now);

  it('covers each of the 7 statuses with unique codes', () => {
    expect(new Set(plans.map((plan) => plan.status))).toEqual(
      new Set(Object.values(BookingStatus)),
    );
    expect(new Set(plans.map((plan) => plan.code)).size).toBe(plans.length);
    expect(plans.every((plan) => plan.code.length <= 12)).toBe(true);
  });

  it('satisfies every database rule', () => {
    expect(plans.flatMap(databaseRuleViolations)).toEqual([]);
  });

  it('stays inside opening hours with an allowed duration', () => {
    for (const plan of plans) {
      const minutes = (plan.endAt.getTime() - plan.startAt.getTime()) / 60_000;
      const startMinute = localMinuteOf(plan.startAt);

      expect(localDateOf(plan.endAt)).toBe(localDateOf(plan.startAt));
      expect(startMinute).toBeGreaterThanOrEqual(settings.openMinute);
      expect(startMinute + minutes).toBeLessThanOrEqual(settings.closeMinute);
      expect(minutes).toBeGreaterThanOrEqual(settings.minDurationMinutes);
      expect(minutes).toBeLessThanOrEqual(settings.maxDurationMinutes);
    }
  });

  it('uses only demo courts and never overlaps two bookings that hold the same court', () => {
    const courtCodes = new Set(DEMO_COURTS.map((court) => court.code));
    const occupying = plans.filter((plan) => OCCUPYING_STATUSES.has(plan.status));

    for (const plan of plans) {
      expect(courtCodes.has(plan.courtCode)).toBe(true);
    }
    for (const a of occupying) {
      for (const b of occupying) {
        if (a !== b && a.courtCode === b.courtCode) {
          expect(a.endAt <= b.startAt || b.endAt <= a.startAt).toBe(true);
        }
      }
    }
  });

  it('records payments that add up to the amount paid', () => {
    for (const plan of plans) {
      expect(plan.paidAmount).toBe(paidAmountOf(plan.payments));
      const keys = plan.payments.map((payment) => payment.key);
      for (const payment of plan.payments) {
        if (payment.reverses !== undefined) {
          const original = plan.payments.find((other) => other.key === payment.reverses);
          // The original comes first, uses the same method and covers the correction (BR-22).
          expect(keys.indexOf(payment.reverses)).toBeLessThan(keys.indexOf(payment.key));
          expect(original?.method).toBe(payment.method);
          expect(payment.amount).toBeLessThanOrEqual(original?.amount ?? 0);
        }
      }
    }
  });

  it('keeps a status history that starts at creation and ends at the current status', () => {
    for (const plan of plans) {
      const [first, ...rest] = plan.history;

      expect(first).toEqual(
        expect.objectContaining({ from: null, reasonCode: 'BOOKING_CREATED', at: plan.createdAt }),
      );
      expect(plan.history.at(-1)?.to).toBe(plan.status);
      rest.forEach((entry, index) => {
        expect(entry.from).toBe(plan.history[index]?.to);
      });
    }
  });

  it('dates every event in order and never in the future', () => {
    for (const plan of plans) {
      const events = [...plan.history.map((e) => e.at), ...plan.payments.map((p) => p.at)];
      for (const at of events) {
        expect(at.getTime()).toBeGreaterThanOrEqual(plan.createdAt.getTime());
        expect(at.getTime()).toBeLessThanOrEqual(now.getTime());
      }
      const times = plan.history.map((entry) => entry.at.getTime());
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(plan.updatedAt.getTime()).toBe(
        Math.max(plan.createdAt.getTime(), ...events.map(Number)),
      );
    }
  });

  it('gives the pending booking a hold that is still running, inside the hold window', () => {
    const pending = plans.filter((plan) => plan.status === BookingStatus.PENDING_DEPOSIT);

    expect(pending).toHaveLength(1);
    expect(pending[0]?.holdExpiresAt?.getTime()).toBe(
      now.getTime() + settings.holdMinutes * 60_000,
    );
  });

  it('pays every online deposit while the hold was still running', () => {
    for (const plan of plans) {
      const deposit = plan.payments.find((payment) => payment.kind === PaymentKind.DEPOSIT);
      if (deposit !== undefined) {
        expect(plan.holdExpiresAt).not.toBeNull();
        expect(deposit.at.getTime()).toBeLessThanOrEqual(plan.holdExpiresAt?.getTime() ?? 0);
        expect(deposit.amount).toBe(plan.depositAmount);
      }
    }
  });

  it('prices each booking with a snapshot that adds up to the total', () => {
    for (const plan of plans) {
      const segments = plan.pricingSnapshot.segments;

      expect(segments.reduce((sum, segment) => sum + segment.amount, 0)).toBe(plan.totalAmount);
      expect(segments[0]?.startAt).toBe(plan.startAt.toISOString());
      expect(segments.at(-1)?.endAt).toBe(plan.endAt.toISOString());
    }
  });
});

describe('buildDemoBookings', () => {
  it('is deterministic for a given instant', () => {
    const now = new Date('2026-12-14T03:17:42.123Z');

    expect(buildDemoBookings(now)).toEqual(buildDemoBookings(now));
  });

  it('puts the checked-in booking on the current half hour while the facility is open', () => {
    const now = new Date('2026-12-14T03:17:42.123Z'); // 10:17 local
    const checkedIn = buildDemoBookings(now).find(
      (plan) => plan.status === BookingStatus.CHECKED_IN,
    );

    expect(checkedIn?.startAt.toISOString()).toBe('2026-12-14T03:00:00.000Z'); // 10:00 local
    expect(checkedIn?.endAt.toISOString()).toBe('2026-12-14T04:00:00.000Z');
  });

  it('shows an overtime booking from the evening before when run after midnight', () => {
    const now = new Date('2026-12-13T17:30:00.000Z'); // 00:30 local on 2026-12-14
    const checkedIn = buildDemoBookings(now).find(
      (plan) => plan.status === BookingStatus.CHECKED_IN,
    );

    expect(checkedIn?.startAt.toISOString()).toBe('2026-12-13T13:30:00.000Z'); // 20:30 local
    expect(checkedIn?.endAt.getTime()).toBeLessThan(now.getTime());
  });

  it('prices a holiday with the holiday rate', () => {
    // 2027-02-03 local: the CONFIRMED sample for "tomorrow" falls on the first day of Tết.
    const confirmed = buildDemoBookings(new Date('2027-02-03T05:00:00.000Z')).find(
      (plan) => plan.code === 'DEMO05',
    );

    expect(confirmed?.pricingSnapshot.dayType).toBe('HOLIDAY');
    expect(confirmed?.totalAmount).toBe(200_000);
  });
});
