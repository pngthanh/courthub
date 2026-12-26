import { DEMO_FACILITY_SETTINGS, DEMO_PRICE_BANDS } from '../../database/seed/demo-data';
import { depositAmount, priceBooking } from '../../database/seed/demo-pricing';
import { DayType } from '../../generated/prisma/enums';
import {
  dayTypeOf,
  depositFor,
  MAX_STORED_AMOUNT,
  type PriceBand,
  priceSegments,
  PricingError,
  quotePrice,
  snapshotOf,
} from './pricing';

// Fixtures written out here on purpose (not imported from the seed): the business code must not
// depend on the demo data, and these values are what the acceptance criteria name.
const WEEKDAY: PriceBand[] = [
  { startMinute: 0, endMinute: 960, pricePerHour: 60_000 },
  { startMinute: 960, endMinute: 1440, pricePerHour: 100_000 },
];
const WEEKEND: PriceBand[] = [{ startMinute: 0, endMinute: 1440, pricePerHour: 100_000 }];
const HOLIDAY_FIXTURE: PriceBand[] = [{ startMinute: 0, endMinute: 1440, pricePerHour: 150_000 }];

// 2027-01-06 is a Wednesday, 2027-01-09 a Saturday; 2027-05-01 is a Saturday and a holiday.
const WEDNESDAY = '2027-01-06';
const SATURDAY = '2027-01-09';
const HOLIDAY_SATURDAY = '2027-05-01';

function failure(run: () => unknown): PricingError {
  try {
    run();
  } catch (error) {
    if (error instanceof PricingError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected a PricingError');
}

describe('dayTypeOf', () => {
  it('prefers HOLIDAY over WEEKEND over WEEKDAY', () => {
    expect(dayTypeOf(WEDNESDAY, false)).toBe(DayType.WEEKDAY);
    expect(dayTypeOf(SATURDAY, false)).toBe(DayType.WEEKEND);
    expect(dayTypeOf('2027-01-10', false)).toBe(DayType.WEEKEND);
    expect(dayTypeOf(HOLIDAY_SATURDAY, true)).toBe(DayType.HOLIDAY);
    expect(dayTypeOf(WEDNESDAY, true)).toBe(DayType.HOLIDAY);
  });

  it('refuses a date that does not exist', () => {
    expect(failure(() => dayTypeOf('2027-02-29', false)).problem.kind).toBe('invalid-input');
  });
});

describe('quotePrice — acceptance cases', () => {
  it('weekday 15:30–16:30: 30,000 + 50,000 = 80,000 đ, deposit 24,000 đ, rest 56,000 đ', () => {
    const quote = quotePrice({
      date: WEDNESDAY,
      startMinute: 930,
      endMinute: 990,
      dayType: DayType.WEEKDAY,
      bands: WEEKDAY,
      depositPercent: 30,
    });
    expect(quote).toEqual({
      date: WEDNESDAY,
      dayType: DayType.WEEKDAY,
      // 15:30 in Vietnam is 08:30 UTC.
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
    });
  });

  it('the same time on a weekend: 100,000 đ, deposit 30,000 đ', () => {
    const quote = quotePrice({
      date: SATURDAY,
      startMinute: 930,
      endMinute: 990,
      dayType: dayTypeOf(SATURDAY, false),
      bands: WEEKEND,
      depositPercent: 30,
    });
    expect(quote).toMatchObject({
      dayType: DayType.WEEKEND,
      totalAmount: 100_000,
      depositAmount: 30_000,
      remainingAmount: 70_000,
    });
    expect(quote.segments).toHaveLength(1);
  });

  it('a holiday on a Saturday is priced with the holiday bands, not the weekend ones', () => {
    const dayType = dayTypeOf(HOLIDAY_SATURDAY, true);
    const quote = quotePrice({
      date: HOLIDAY_SATURDAY,
      startMinute: 930,
      endMinute: 990,
      dayType,
      bands: HOLIDAY_FIXTURE,
      depositPercent: 30,
    });
    expect(quote).toMatchObject({
      dayType: DayType.HOLIDAY,
      totalAmount: 150_000,
      depositAmount: 45_000,
    });
  });
});

describe('priceSegments', () => {
  it('prices a booking that ends at 24:00 on its own date', () => {
    const { segments, totalAmount } = priceSegments(WEDNESDAY, 1380, 1440, WEEKDAY);
    expect(segments).toEqual([
      {
        startAt: '2027-01-06T16:00:00.000Z',
        endAt: '2027-01-06T17:00:00.000Z',
        pricePerHour: 100_000,
        amount: 100_000,
      },
    ]);
    expect(totalAmount).toBe(100_000);
  });

  it('starts at 05:00 Vietnam, which is the day before in UTC', () => {
    const { segments } = priceSegments(WEDNESDAY, 300, 360, WEEKDAY);
    expect(segments[0]?.startAt).toBe('2027-01-05T22:00:00.000Z');
  });

  it('prices every minute exactly once, whatever the bands and the range', () => {
    const bands: PriceBand[] = [
      { startMinute: 0, endMinute: 330, pricePerHour: 40_000 },
      { startMinute: 330, endMinute: 600, pricePerHour: 50_000 },
      { startMinute: 600, endMinute: 990, pricePerHour: 70_000 },
      { startMinute: 990, endMinute: 1050, pricePerHour: 90_000 },
      { startMinute: 1050, endMinute: 1440, pricePerHour: 120_000 },
    ];
    const priceOf = (minute: number) =>
      bands.find((band) => band.startMinute <= minute && minute < band.endMinute)?.pricePerHour ??
      0;
    for (let start = 0; start < 1440; start += 30) {
      for (let end = start + 30; end <= 1440; end += 30) {
        const { segments, totalAmount } = priceSegments(WEDNESDAY, start, end, bands);
        const minutes = segments.reduce(
          (sum, segment) =>
            sum + (Date.parse(segment.endAt) - Date.parse(segment.startAt)) / 60_000,
          0,
        );
        let expected = 0;
        for (let minute = start; minute < end; minute += 30) {
          expected += (30 * priceOf(minute)) / 60;
        }
        expect({ start, end, minutes, totalAmount }).toEqual({
          start,
          end,
          minutes: end - start,
          totalAmount: expected,
        });
      }
    }
  });

  it('refuses gaps and says where they are, instead of pricing them at 0', () => {
    const bands: PriceBand[] = [
      { startMinute: 0, endMinute: 960, pricePerHour: 60_000 },
      { startMinute: 990, endMinute: 1440, pricePerHour: 100_000 },
    ];
    expect(failure(() => priceSegments(WEDNESDAY, 930, 1020, bands)).problem).toEqual({
      kind: 'uncovered',
      gaps: [{ startMinute: 960, endMinute: 990 }],
    });
    expect(failure(() => priceSegments(WEDNESDAY, 930, 990, [])).problem).toEqual({
      kind: 'uncovered',
      gaps: [{ startMinute: 930, endMinute: 990 }],
    });
    expect(
      failure(() =>
        priceSegments(WEDNESDAY, 1380, 1440, [
          { startMinute: 0, endMinute: 1410, pricePerHour: 1000 },
        ]),
      ).problem,
    ).toEqual({ kind: 'uncovered', gaps: [{ startMinute: 1410, endMinute: 1440 }] });
  });

  it('refuses overlapping bands, which would price minutes twice', () => {
    const bands: PriceBand[] = [
      { startMinute: 0, endMinute: 990, pricePerHour: 60_000 },
      { startMinute: 960, endMinute: 1440, pricePerHour: 100_000 },
    ];
    expect(failure(() => priceSegments(WEDNESDAY, 300, 360, bands)).problem.kind).toBe('overlap');
  });

  it('refuses ranges off the grid and invalid bands', () => {
    for (const [start, end] of [
      [935, 990],
      [990, 930],
      [990, 990],
      [-30, 30],
      [1410, 1470],
    ] as const) {
      expect(failure(() => priceSegments(WEDNESDAY, start, end, WEEKDAY)).problem.kind).toBe(
        'invalid-input',
      );
    }
    expect(
      failure(() =>
        priceSegments(WEDNESDAY, 0, 30, [{ startMinute: 0, endMinute: 30, pricePerHour: 0 }]),
      ).problem.kind,
    ).toBe('invalid-input');
  });

  it('refuses totals that do not fit the integer amount columns', () => {
    const expensive: PriceBand[] = [
      { startMinute: 0, endMinute: 1440, pricePerHour: 2_147_483_000 },
    ];
    expect(failure(() => priceSegments(WEDNESDAY, 0, 1440, expensive)).problem.kind).toBe(
      'overflow',
    );
    // One hour at the largest price fits: 2,147,483,000 ≤ 2,147,483,647.
    expect(priceSegments(WEDNESDAY, 0, 60, expensive).totalAmount).toBe(2_147_483_000);
    expect(MAX_STORED_AMOUNT).toBe(2 ** 31 - 1);
  });

  it('never modifies its input', () => {
    const bands = Object.freeze([
      Object.freeze({ startMinute: 960, endMinute: 1440, pricePerHour: 100_000 }),
      Object.freeze({ startMinute: 0, endMinute: 960, pricePerHour: 60_000 }),
    ]);
    expect(() => priceSegments(WEDNESDAY, 930, 990, bands)).not.toThrow();
    expect(bands[0]?.startMinute).toBe(960);
  });
});

describe('depositFor', () => {
  it.each([
    [80_000, 30, 24_000],
    [65_000, 30, 20_000], // 19,500 rounded up to a whole thousand
    [100_000, 30, 30_000],
    [500, 30, 500], // never more than the total
    [999, 10, 999],
    [1_000, 10, 1_000], // 100 → rounded up to 1,000, capped at the total
    [80_000, 10, 8_000],
    [80_000, 100, 80_000],
    [85_000, 100, 85_000],
    [0, 30, 0],
    [MAX_STORED_AMOUNT, 100, MAX_STORED_AMOUNT],
  ])('total %i at %i%% → %i', (total, percent, deposit) => {
    expect(depositFor(total, percent)).toBe(deposit);
  });

  it('refuses invalid inputs', () => {
    for (const [total, percent] of [
      [-1, 30],
      [1.5, 30],
      [80_000, 101],
      [80_000, 30.5],
      [MAX_STORED_AMOUNT + 1, 30],
    ] as const) {
      expect(() => depositFor(total, percent)).toThrow(PricingError);
    }
  });
});

describe('agreement with the seed (cross-check, the seed is not used by the code)', () => {
  it('gives the same segments, totals and deposits as the sample-booking pricer', () => {
    for (const [date, dayType, start, end] of [
      [WEDNESDAY, DayType.WEEKDAY, 930, 990],
      [WEDNESDAY, DayType.WEEKDAY, 300, 1380],
      [WEDNESDAY, DayType.WEEKDAY, 1080, 1260],
      [SATURDAY, DayType.WEEKEND, 600, 720],
      ['2027-09-02', DayType.HOLIDAY, 1200, 1380],
    ] as const) {
      const seed = priceBooking(date, start, end, dayType, DEMO_PRICE_BANDS[dayType]);
      const quote = quotePrice({
        date,
        startMinute: start,
        endMinute: end,
        dayType,
        bands: DEMO_PRICE_BANDS[dayType],
        depositPercent: DEMO_FACILITY_SETTINGS.depositPercent,
      });
      expect(snapshotOf(quote)).toEqual(seed.snapshot);
      expect(quote.totalAmount).toBe(seed.totalAmount);
      expect(quote.depositAmount).toBe(
        depositAmount(seed.totalAmount, DEMO_FACILITY_SETTINGS.depositPercent),
      );
    }
  });
});
