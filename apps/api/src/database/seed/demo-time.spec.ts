import { addDays, addMinutes, atLocal, dayOfWeek, localDateOf, localMinuteOf } from './demo-time';

describe('demo-time (facility time zone, UTC+7)', () => {
  it.each([
    ['2026-12-13T16:59:59.999Z', '2026-12-13', 23 * 60 + 59],
    ['2026-12-13T17:00:00.000Z', '2026-12-14', 0],
    ['2026-12-31T17:30:00.000Z', '2027-01-01', 30],
    ['2027-02-28T22:00:00.000Z', '2027-03-01', 5 * 60],
  ])('reads %s as local date %s, minute %i', (iso, date, minute) => {
    const instant = new Date(iso);

    expect(localDateOf(instant)).toBe(date);
    expect(localMinuteOf(instant)).toBe(minute);
  });

  it('turns a local date and minute into the matching instant', () => {
    expect(atLocal('2026-12-14', 0).toISOString()).toBe('2026-12-13T17:00:00.000Z');
    expect(atLocal('2026-12-14', 17 * 60).toISOString()).toBe('2026-12-14T10:00:00.000Z');
    expect(atLocal('2026-12-14', 24 * 60).toISOString()).toBe('2026-12-14T17:00:00.000Z');
  });

  it('round-trips between instants and local fields', () => {
    const instant = atLocal('2027-04-30', 21 * 60 + 30);

    expect(localDateOf(instant)).toBe('2027-04-30');
    expect(localMinuteOf(instant)).toBe(21 * 60 + 30);
  });

  it.each([
    ['2026-12-31', 1, '2027-01-01'],
    ['2027-03-01', -1, '2027-02-28'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2026-12-13', -4, '2026-12-09'],
    ['2026-12-13', 0, '2026-12-13'],
  ])('adds days: %s %+i = %s', (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });

  it('knows the day of the week', () => {
    expect(dayOfWeek('2026-12-13')).toBe(0); // Sunday
    expect(dayOfWeek('2026-12-14')).toBe(1); // Monday
    expect(dayOfWeek('2027-02-06')).toBe(6); // Saturday
  });

  it.each(['2026-13-01', '2026-02-30', '13/12/2026', ''])('rejects the invalid date %p', (date) => {
    expect(() => addDays(date, 1)).toThrow(/date/);
  });

  it('moves an instant by minutes', () => {
    const start = new Date('2026-12-13T10:00:00.000Z');

    expect(addMinutes(start, -90).toISOString()).toBe('2026-12-13T08:30:00.000Z');
  });
});
