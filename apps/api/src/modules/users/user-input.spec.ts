import { normalizeEmail, normalizeName, PHONE_PATTERN, trimString } from './user-input';

describe('account input normalisation', () => {
  it('stores emails trimmed and in lower case', () => {
    expect(normalizeEmail({ value: '  An.Nguyen@Example.COM ' })).toBe('an.nguyen@example.com');
  });

  it('trims names, collapses spaces and composes diacritics (NFC)', () => {
    const decomposed = 'Nguyễn'; // "Nguyễn" typed as base letters + combining marks
    expect(normalizeName({ value: `  ${decomposed}   Văn\tAn ` })).toBe('Nguyễn Văn An');
    expect((normalizeName({ value: decomposed }) as string).length).toBe(6);
  });

  it('trims phone numbers and leaves non-strings for the validators to reject', () => {
    expect(trimString({ value: ' 0912345678 ' })).toBe('0912345678');
    expect(normalizeEmail({ value: 42 })).toBe(42);
    expect(normalizeName({ value: null })).toBeNull();
  });

  it.each([
    ['0912345678', true],
    ['091234567', false],
    ['84912345678', false],
    ['+84912345678', false],
    ['09123a5678', false],
  ])('phone %s valid: %s', (phone, valid) => {
    expect(PHONE_PATTERN.test(phone)).toBe(valid);
  });
});
