import {
  formatDate,
  formatDateTime,
  formatDuration,
  formatMinuteOfDay,
  formatTime,
  formatTimeRange,
} from './format';

describe('formatTime', () => {
  it('shows the time in Vietnam whatever the device time zone is', () => {
    // 03:04:05 UTC is 10:04:05 in Vietnam (UTC+7).
    expect(formatTime('2027-01-05T03:04:05Z')).toBe('10:04:05');
  });
});

describe('formatDuration', () => {
  it.each([
    [0, '0 giây'],
    [45, '45 giây'],
    [60, '1 phút'],
    [3_599, '59 phút'],
    [3_600, '1 giờ'],
    [3_900, '1 giờ 5 phút'],
    [86_400, '1 ngày'],
    [90_000, '1 ngày 1 giờ'],
    [-5, '0 giây'],
  ])('%i seconds -> %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });
});

describe('Vietnam dates and times (M4)', () => {
  it('formats date and time in Vietnam time', () => {
    expect(formatDateTime('2027-01-05T03:04:05Z')).toBe('10:04 05/01/2027');
    // 18:00 UTC is already the next day in Vietnam.
    expect(formatDate('2027-01-05T18:00:00Z')).toBe('06/01/2027');
  });

  it.each([
    [0, '00:00'],
    [330, '05:30'],
    [1410, '23:30'],
    [1440, '24:00'],
  ])('minute %i -> %s', (minute, text) => {
    expect(formatMinuteOfDay(minute)).toBe(text);
  });

  it('writes a booking that ends at midnight as ending at 24:00 of its day', () => {
    // 23:00–24:00 on 05/01 in Vietnam is 16:00–17:00 UTC.
    expect(formatTimeRange('2027-01-05T16:00:00.000Z', '2027-01-05T17:00:00.000Z')).toBe(
      '05/01/2027, 23:00–24:00',
    );
    // 05:00 on 06/01 in Vietnam is 22:00 UTC on 05/01.
    expect(formatTimeRange('2027-01-05T22:00:00.000Z', '2027-01-05T23:30:00.000Z')).toBe(
      '06/01/2027, 05:00–06:30',
    );
  });
});
