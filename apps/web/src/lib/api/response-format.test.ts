import { isIsoUtcTimestamp, isNonNegativeNumber, isRecord } from './response-format';

describe('isIsoUtcTimestamp', () => {
  it.each([
    [
      'a timestamp produced by Date.toISOString()',
      new Date(Date.UTC(2027, 0, 5, 10)).toISOString(),
    ],
    ['the example of the API documentation', '2027-01-05T10:00:00.000Z'],
    ['the last millisecond of a day', '2027-12-31T23:59:59.999Z'],
    ['29 February of a leap year', '2028-02-29T12:00:00.000Z'],
  ])('accepts %s', (_case, value) => {
    expect(isIsoUtcTimestamp(value)).toBe(true);
  });

  it.each<[string, unknown]>([
    ['a numeric string', '1'],
    ['a year only', '2026'],
    ['a date without a time', '2026-02-28'],
    ['a day that does not exist', '2026-02-30'],
    ['a day that does not exist, with a time', '2026-02-30T10:00:00.000Z'],
    ['29 February of a common year', '2027-02-29T00:00:00.000Z'],
    ['month 13', '2027-13-01T00:00:00.000Z'],
    ['hour 24', '2027-01-05T24:00:00.000Z'],
    ['minute 60', '2027-01-05T10:60:00.000Z'],
    ['a time without milliseconds', '2027-01-05T10:00:00Z'],
    ['a time without a time zone', '2027-01-05T10:00:00.000'],
    ['an offset instead of Z', '2027-01-05T17:00:00.000+07:00'],
    ['a space instead of T', '2027-01-05 10:00:00.000Z'],
    ['a lower-case z', '2027-01-05T10:00:00.000z'],
    ['an RFC 1123 date', 'Tue, 05 Jan 2027 10:00:00 GMT'],
    ['milliseconds since 1970 as a string', '1798538400000'],
    ['an empty string', ''],
    ['a number', 1_798_538_400_000],
    ['null', null],
    ['a Date object', new Date('2027-01-05T10:00:00.000Z')],
  ])('rejects %s', (_case, value) => {
    expect(isIsoUtcTimestamp(value)).toBe(false);
  });
});

describe('isRecord', () => {
  it('accepts plain objects only', () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord({})).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord('x')).toBe(false);
  });
});

describe('isNonNegativeNumber', () => {
  it('accepts finite numbers from zero up', () => {
    expect(isNonNegativeNumber(0)).toBe(true);
    expect(isNonNegativeNumber(12.5)).toBe(true);
    expect(isNonNegativeNumber(-1)).toBe(false);
    expect(isNonNegativeNumber(Number.NaN)).toBe(false);
    expect(isNonNegativeNumber(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isNonNegativeNumber('3')).toBe(false);
  });
});
