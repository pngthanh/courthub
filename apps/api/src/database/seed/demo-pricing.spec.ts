import { DayType } from '../../generated/prisma/enums';
import { DEMO_HOLIDAYS, DEMO_PRICE_BANDS } from './demo-data';
import { dayTypeOf, depositAmount, priceBooking } from './demo-pricing';

const holidays = new Set(DEMO_HOLIDAYS.map((holiday) => holiday.date));

describe('dayTypeOf', () => {
  it.each([
    ['2026-12-14', DayType.WEEKDAY], // Monday
    ['2026-12-18', DayType.WEEKDAY], // Friday
    ['2026-12-19', DayType.WEEKEND], // Saturday
    ['2026-12-20', DayType.WEEKEND], // Sunday
    ['2027-01-01', DayType.HOLIDAY], // Friday, New Year's Day
    ['2027-02-06', DayType.HOLIDAY], // Saturday during Tết: a holiday wins over the weekend
  ])('%s is %s', (date, expected) => {
    expect(dayTypeOf(date, holidays)).toBe(expected);
  });
});

describe('priceBooking', () => {
  it('splits a weekday booking at 16:00 (BR-16 example: 15:30–17:00 = 130,000 đ)', () => {
    const price = priceBooking(
      '2026-12-14',
      15 * 60 + 30,
      17 * 60,
      DayType.WEEKDAY,
      DEMO_PRICE_BANDS.WEEKDAY,
    );

    expect(price.totalAmount).toBe(130_000);
    expect(price.snapshot).toEqual({
      dayType: DayType.WEEKDAY,
      segments: [
        {
          startAt: '2026-12-14T08:30:00.000Z',
          endAt: '2026-12-14T09:00:00.000Z',
          pricePerHour: 60_000,
          amount: 30_000,
        },
        {
          startAt: '2026-12-14T09:00:00.000Z',
          endAt: '2026-12-14T10:00:00.000Z',
          pricePerHour: 100_000,
          amount: 100_000,
        },
      ],
    });
  });

  it('prices a weekend booking at 100,000 đ per hour all day', () => {
    const price = priceBooking(
      '2026-12-19',
      6 * 60,
      7 * 60 + 30,
      DayType.WEEKEND,
      DEMO_PRICE_BANDS.WEEKEND,
    );

    expect(price.totalAmount).toBe(150_000);
    expect(price.snapshot.segments).toHaveLength(1);
  });

  it('refuses a time that the price list does not cover', () => {
    expect(() =>
      priceBooking('2026-12-14', 22 * 60, 23 * 60, DayType.WEEKDAY, [
        { startMinute: 5 * 60, endMinute: 22 * 60, pricePerHour: 60_000 },
      ]),
    ).toThrow(/does not cover/);
  });

  it.each(Object.values(DayType))('has a demo price for every minute of a %s', (dayType) => {
    expect(() =>
      priceBooking('2026-12-14', 0, 24 * 60, dayType, DEMO_PRICE_BANDS[dayType]),
    ).not.toThrow();
  });
});

describe('depositAmount (BR-17)', () => {
  it.each([
    [130_000, 30, 39_000], // example of BR-17
    [100_000, 30, 30_000],
    [150_000, 30, 45_000],
    [45_500, 30, 14_000], // 13,650 rounded up to the next 1,000
    [30_000, 100, 30_000],
    [1_000, 30, 1_000], // never more than the total
  ])('total %i at %i%% → %i', (total, percent, expected) => {
    expect(depositAmount(total, percent)).toBe(expected);
  });
});
