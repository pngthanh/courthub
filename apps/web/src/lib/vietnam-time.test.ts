import {
  addDays,
  formatCalendarDate,
  formatWindow,
  isCalendarDate,
  minuteLabel,
  minuteOfLabel,
  minuteOfVietnamDay,
  slotOptions,
  vietnamDateOf,
  vietnamInstant,
  weekdayLabel,
} from './vietnam-time';

describe('vietnam-time', () => {
  it('accepts only real calendar dates', () => {
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(isCalendarDate('2027-02-29')).toBe(false);
    expect(isCalendarDate('2027-1-5')).toBe(false);
    expect(isCalendarDate('')).toBe(false);
  });

  it('accepts only the years the API accepts, not a year still being typed', () => {
    expect(isCalendarDate('2000-01-01')).toBe(true);
    expect(isCalendarDate('2099-12-31')).toBe(true);
    for (const date of ['1999-12-31', '2100-01-01', '0002-01-06', '0020-01-06', '0202-01-06']) {
      expect(isCalendarDate(date)).toBe(false);
    }
  });

  it('adds days across months and years', () => {
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('writes Vietnam instants with an explicit offset, 24:00 as the next midnight', () => {
    expect(vietnamInstant('2027-01-06', 930)).toBe('2027-01-06T15:30:00+07:00');
    expect(vietnamInstant('2027-01-06', 1440)).toBe('2027-01-07T00:00:00+07:00');
    expect(vietnamInstant('2027-12-31', 1440)).toBe('2028-01-01T00:00:00+07:00');
  });

  it('reads the Vietnam date of an instant (UTC day shift at 17:00 UTC)', () => {
    expect(vietnamDateOf('2027-01-05T16:59:00.000Z')).toBe('2027-01-05');
    expect(vietnamDateOf('2027-01-05T17:00:00.000Z')).toBe('2027-01-06');
  });

  it('counts minutes from Vietnam midnight, 24:00 included', () => {
    expect(minuteOfVietnamDay('2027-01-06T08:30:00.000Z', '2027-01-06')).toBe(930);
    expect(minuteOfVietnamDay('2027-01-06T17:00:00.000Z', '2027-01-06')).toBe(1440);
  });

  it.each([0, 330, 930, 1440])('reads the label of minute %i back', (minute) => {
    expect(minuteOfLabel(minuteLabel(minute))).toBe(minute);
  });

  it('lists half-hour slots', () => {
    expect(slotOptions(1380, 1440).map((option) => option.label)).toEqual([
      '23:00',
      '23:30',
      '24:00',
    ]);
  });

  it('formats windows on one day and across days', () => {
    expect(formatWindow('2027-01-06T08:30:00.000Z', '2027-01-06T09:30:00.000Z')).toBe(
      '06/01/2027, 15:30–16:30',
    );
    expect(formatWindow('2027-01-06T15:00:00.000Z', '2027-01-06T17:00:00.000Z')).toBe(
      '06/01/2027, 22:00–24:00',
    );
    expect(formatWindow('2027-01-06T15:00:00.000Z', '2027-01-06T23:00:00.000Z')).toBe(
      '22:00 06/01/2027 – 06:00 07/01/2027',
    );
  });

  it('names dates and weekdays in Vietnamese', () => {
    expect(formatCalendarDate('2027-01-06')).toBe('06/01/2027');
    expect(weekdayLabel('2027-01-06')).toBe('Thứ tư');
    expect(weekdayLabel('2027-01-09')).toBe('Thứ bảy');
  });
});
