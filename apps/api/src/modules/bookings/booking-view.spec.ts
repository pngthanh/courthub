import { atVietnamMinute } from '../../common/time/vietnam-time';
import { BookingSource, BookingStatus } from '../../generated/prisma/enums';
import { bookingTerms, holdExpiryOf, quoteFingerprint } from '../pricing/booking-terms';
import { quotePrice } from '../pricing/pricing';
import { type BookingRow, pricingOf, toBookingDto } from './booking-view';

const WEEKDAY_BANDS = [
  { startMinute: 0, endMinute: 960, pricePerHour: 60_000 },
  { startMinute: 960, endMinute: 1440, pricePerHour: 100_000 },
];
const quote = quotePrice({
  date: '2027-01-06',
  startMinute: 930,
  endMinute: 990,
  dayType: 'WEEKDAY',
  bands: WEEKDAY_BANDS,
  depositPercent: 30,
});
const SETTINGS = { holdMinutes: 10, cancelCutoffHours: 24 };

describe('booking terms', () => {
  it('sets the deadline cut-off hours before the start and refunds 100% before it', () => {
    expect(bookingTerms(new Date(quote.startAt), SETTINGS)).toEqual({
      holdMinutes: 10,
      cancelDeadlineAt: '2027-01-05T08:30:00.000Z',
      refundPercent: 100,
    });
  });

  it('holds for holdMinutes, never past the start', () => {
    const start = atVietnamMinute('2027-01-06', 930);
    expect(holdExpiryOf(atVietnamMinute('2027-01-06', 600), start, 10).toISOString()).toBe(
      atVietnamMinute('2027-01-06', 610).toISOString(),
    );
    expect(holdExpiryOf(atVietnamMinute('2027-01-06', 925), start, 10).toISOString()).toBe(
      start.toISOString(),
    );
  });
});

describe('quoteFingerprint', () => {
  const terms = bookingTerms(new Date(quote.startAt), SETTINGS);

  it('is stable for the same price and terms', () => {
    expect(quoteFingerprint(quote, terms)).toBe(quoteFingerprint({ ...quote }, { ...terms }));
    expect(quoteFingerprint(quote, terms)).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    [
      'a segment price',
      {
        ...quote,
        segments: quote.segments.map((segment, index) =>
          index === 0 ? { ...segment, pricePerHour: 70_000 } : segment,
        ),
      },
      terms,
    ],
    ['the day type', { ...quote, dayType: 'HOLIDAY' as const }, terms],
    ['the deposit', { ...quote, depositAmount: 30_000 }, terms],
    ['the hold', quote, { ...terms, holdMinutes: 15 }],
    ['the refund', quote, { ...terms, refundPercent: 50 }],
  ])('changes with %s', (_label, changedQuote, changedTerms) => {
    expect(quoteFingerprint(changedQuote, changedTerms)).not.toBe(quoteFingerprint(quote, terms));
  });
});

describe('pricingOf', () => {
  it('reads an M6 snapshot, the seed shape and garbage without failing', () => {
    expect(
      pricingOf({
        dayType: 'WEEKDAY',
        holidayName: null,
        depositPercent: 30,
        segments: quote.segments,
        totalAmount: 80_000,
        depositAmount: 24_000,
      }),
    ).toEqual({
      dayType: 'WEEKDAY',
      holidayName: null,
      depositPercent: 30,
      segments: quote.segments,
    });
    expect(pricingOf({ dayType: 'WEEKEND', segments: [] })).toEqual({
      dayType: 'WEEKEND',
      holidayName: null,
      depositPercent: null,
      segments: [],
    });
    expect(pricingOf([])).toEqual({
      dayType: null,
      holidayName: null,
      depositPercent: null,
      segments: [],
    });
    expect(pricingOf({ dayType: 'SUNDAY', segments: [{ amount: '1' }] }).segments).toEqual([]);
  });
});

describe('toBookingDto', () => {
  const start = atVietnamMinute('2027-01-06', 1380);
  const row: BookingRow = {
    id: 'b',
    code: 'CH22222222',
    status: BookingStatus.PENDING_DEPOSIT,
    source: BookingSource.ONLINE,
    startAt: start,
    endAt: atVietnamMinute('2027-01-06', 1440),
    totalAmount: 80_000,
    depositAmount: 24_000,
    paidAmount: 0,
    pricingSnapshot: { dayType: 'WEEKDAY', segments: [] },
    cancelDeadlineAt: new Date(start.getTime() - 86_400_000),
    refundPercent: 100,
    holdExpiresAt: atVietnamMinute('2027-01-06', 610),
    createdAt: atVietnamMinute('2027-01-06', 600),
    court: { id: 'c', code: 'C01', name: 'Sân 1' },
  };

  it('shows local times (24:00 at midnight) and what is owed before any payment', () => {
    const dto = toBookingDto(row, atVietnamMinute('2027-01-06', 600));
    expect(dto).toMatchObject({
      date: '2027-01-06',
      startTime: '23:00',
      endTime: '24:00',
      totalAmount: 80_000,
      paidAmount: 0,
      amountDue: 80_000,
      depositDue: 24_000,
      holdActive: true,
    });
  });

  it('treats a hold as ended exactly at holdExpiresAt (valid while now < holdExpiresAt)', () => {
    expect(toBookingDto(row, atVietnamMinute('2027-01-06', 610)).holdActive).toBe(false);
    expect(
      toBookingDto(row, new Date(atVietnamMinute('2027-01-06', 610).getTime() - 1)).holdActive,
    ).toBe(true);
    expect(toBookingDto({ ...row, status: BookingStatus.EXPIRED }, row.createdAt).holdActive).toBe(
      false,
    );
  });
});
