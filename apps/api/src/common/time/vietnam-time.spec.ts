import {
  addDays,
  atVietnamMinute,
  dayOfWeek,
  formatMinute,
  isCalendarDate,
  isOnSlotGrid,
  parseTimeOfDay,
  slotStartOf,
  vietnamDateOf,
  vietnamDayRange,
  vietnamMinuteOf,
} from './vietnam-time';

describe('Vietnam calendar dates', () => {
  it.each([
    ['2027-01-01', true],
    ['2028-02-29', true],
    ['2000-02-29', true],
    ['2027-02-29', false],
    ['2100-02-29', false],
    ['2027-04-31', false],
    ['2027-13-01', false],
    ['2027-1-01', false],
    ['27-01-01', false],
    ['2027-01-01T00:00', false],
    ['1999-12-31', false],
    ['', false],
  ])('%s is a calendar date: %s', (value, expected) => {
    expect(isCalendarDate(value)).toBe(expected);
  });

  it('turns a Vietnam date and minute into the UTC instant', () => {
    // 05:00 in Vietnam is 22:00 UTC of the day before.
    expect(atVietnamMinute('2027-01-05', 300).toISOString()).toBe('2027-01-04T22:00:00.000Z');
    // 24:00 is the next local midnight, 17:00 UTC.
    expect(atVietnamMinute('2027-01-05', 1440).toISOString()).toBe('2027-01-05T17:00:00.000Z');
    expect(vietnamDayRange('2027-01-05')).toEqual({
      start: new Date('2027-01-04T17:00:00.000Z'),
      end: new Date('2027-01-05T17:00:00.000Z'),
    });
    expect(() => atVietnamMinute('2027-01-05', 1441)).toThrow(RangeError);
    expect(() => atVietnamMinute('2027-02-30', 0)).toThrow(RangeError);
  });

  it('reads the Vietnam date and minute of an instant', () => {
    expect(vietnamDateOf(new Date('2027-01-04T17:00:00.000Z'))).toBe('2027-01-05');
    expect(vietnamDateOf(new Date('2027-01-04T16:59:59.999Z'))).toBe('2027-01-04');
    expect(vietnamMinuteOf(new Date('2027-01-04T22:30:00.000Z'))).toBe(330);
  });

  it('counts days and weekdays on the calendar date', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
    expect(dayOfWeek('2027-05-01')).toBe(6); // a Saturday
    expect(dayOfWeek('2027-05-02')).toBe(0);
  });

  it('reads and writes times of day, 24:00 included', () => {
    expect(parseTimeOfDay('00:00')).toBe(0);
    expect(parseTimeOfDay('15:30')).toBe(930);
    expect(parseTimeOfDay('24:00')).toBe(1440);
    for (const bad of ['24:30', '7:00', '07:60', '25:00', 'x']) {
      expect(parseTimeOfDay(bad)).toBeUndefined();
    }
    expect(formatMinute(1440)).toBe('24:00');
    expect(formatMinute(330)).toBe('05:30');
  });

  it('knows the half-hour grid', () => {
    expect(isOnSlotGrid(new Date('2027-01-05T03:30:00.000Z'))).toBe(true);
    expect(isOnSlotGrid(new Date('2027-01-05T03:30:00.400Z'))).toBe(false);
    expect(slotStartOf(new Date('2027-01-05T03:47:12.000Z')).toISOString()).toBe(
      '2027-01-05T03:30:00.000Z',
    );
  });
});
