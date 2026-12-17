import {
  EXAMPLE_JWT_ACCESS_SECRET,
  parseJwtSecret,
  parseOriginList,
  parseTrustProxy,
} from './security-settings';

describe('parseJwtSecret', () => {
  it('accepts a long random value', () => {
    expect(parseJwtSecret('a'.repeat(31) + 'Z')).toEqual({ ok: true, value: 'a'.repeat(31) + 'Z' });
  });

  it.each([
    ['the example value', EXAMPLE_JWT_ACCESS_SECRET, 'example value'],
    ['a short value', 'too-short', 'at least 32'],
    ['whitespace', `${'x'.repeat(20)} ${'y'.repeat(20)}`, 'whitespace'],
  ])('refuses %s without echoing it', (_label, value, reason) => {
    const result = parseJwtSecret(value);
    expect(result).toEqual({ ok: false, reason: expect.stringContaining(reason) as string });
    expect(JSON.stringify(result)).not.toContain(value);
  });
});

describe('parseOriginList', () => {
  it('splits, trims and removes duplicates', () => {
    expect(
      parseOriginList(' http://localhost:3000 , https://courthub.example,http://localhost:3000'),
    ).toEqual({
      ok: true,
      value: ['http://localhost:3000', 'https://courthub.example'],
    });
  });

  it.each([
    ['an empty list', ' , '],
    ['a path', 'http://localhost:3000/app'],
    ['a trailing slash', 'http://localhost:3000/'],
    ['another scheme', 'ftp://files.example'],
    ['something that is not a URL', 'localhost:3000'],
    ['credentials', 'http://user:pass@localhost:3000'],
  ])('refuses %s', (_label, value) => {
    expect(parseOriginList(value).ok).toBe(false);
  });
});

describe('parseTrustProxy', () => {
  it.each([
    ['false', false],
    ['FALSE', false],
    ['1', 1],
    ['loopback', ['loopback']],
    ['loopback, 10.0.0.0/8, ::1', ['loopback', '10.0.0.0/8', '::1']],
  ])('reads %s', (value, expected) => {
    expect(parseTrustProxy(value)).toEqual({ ok: true, value: expected });
  });

  it.each(['true', 'everything', '', 'loopback;rm'])('refuses %j', (value) => {
    expect(parseTrustProxy(value).ok).toBe(false);
  });
});
