import { canonicalJson, IDEMPOTENCY_KEY_PATTERN, requestHash } from './idempotency-keys';

describe('idempotency keys', () => {
  it('accepts 16–64 letters, digits, - and _ (a UUID), nothing else', () => {
    expect(IDEMPOTENCY_KEY_PATTERN.test('3f0c8f5e-2b1d-4b7a-9a43-7d0c2f1e9b6a')).toBe(true);
    expect(IDEMPOTENCY_KEY_PATTERN.test('a'.repeat(16))).toBe(true);
    expect(IDEMPOTENCY_KEY_PATTERN.test('a'.repeat(64))).toBe(true);
    for (const bad of [
      '',
      'short',
      'a'.repeat(15),
      'a'.repeat(65),
      'has space in it 123',
      'ký-tự-có-dấu-1234',
    ]) {
      expect(IDEMPOTENCY_KEY_PATTERN.test(bad)).toBe(false);
    }
  });

  it('writes canonical JSON whatever the key order', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { y: 1, x: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[2,{"x":2,"y":1}]},"b":1}',
    );
    expect(canonicalJson({ a: undefined, b: 'x' })).toBe('{"b":"x"}');
  });

  it('hashes method, path and body as lower-case SHA-256 hex', () => {
    const body = { courtId: 'c', date: '2027-01-06' };
    const hash = requestHash('post', '/api/v1/bookings', body);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(requestHash('POST', '/api/v1/bookings', { date: '2027-01-06', courtId: 'c' })).toBe(
      hash,
    );
    expect(requestHash('POST', '/api/v1/bookings', { ...body, date: '2027-01-07' })).not.toBe(hash);
    expect(requestHash('PUT', '/api/v1/bookings', body)).not.toBe(hash);
    expect(requestHash('POST', '/api/v1/other', body)).not.toBe(hash);
  });
});
