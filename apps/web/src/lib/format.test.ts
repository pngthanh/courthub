import { formatDuration, formatTime } from './format';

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
