import type { IncomingMessage } from 'node:http';
import { Prisma } from '../../generated/prisma/client';
import { sanitizeLogText, serializeError, serializeRequest } from './log-serializers';

describe('sanitizeLogText', () => {
  it.each([
    [
      'credentials inside a connection string',
      'connect failed: postgresql://courthub:Pa55word@db:5432/courthub',
      'postgresql://[REDACTED]@db:5432/courthub',
      'Pa55word',
    ],
    ['a password pair', 'login failed password=hunter2 for user', 'password=[REDACTED]', 'hunter2'],
    ['a quoted secret', 'config secret: "abc def"', 'secret: [REDACTED]', 'abc def'],
    ['a bearer token', 'header Bearer eyJhbGciOi.payload.sig', 'Bearer [REDACTED]', 'eyJhbG'],
    ['a token query parameter', 'GET /reset?token=12345&page=2', 'token=[REDACTED]', '12345'],
  ])('hides %s', (_case, input, expected, secret) => {
    const output = sanitizeLogText(input);

    expect(output).toContain(expected);
    expect(output).not.toContain(secret);
  });

  it('keeps ordinary text unchanged', () => {
    expect(sanitizeLogText('connect ECONNREFUSED 127.0.0.1:5433')).toBe(
      'connect ECONNREFUSED 127.0.0.1:5433',
    );
  });

  it('cuts very long messages', () => {
    expect(sanitizeLogText('x'.repeat(5_000))).toHaveLength(500);
  });
});

describe('serializeError', () => {
  it('keeps type, sanitized message, code and stack frames only', () => {
    const error = Object.assign(new Error('auth failed for postgresql://u:secret@h/db'), {
      code: 'ECONNREFUSED',
      config: { password: 'should-not-appear' },
    });

    const serialized = serializeError(error);

    expect(serialized).toMatchObject({
      type: 'Error',
      message: 'auth failed for postgresql://[REDACTED]@h/db',
      code: 'ECONNREFUSED',
    });
    expect(serialized.stack).toMatch(/^\s+at /);
    expect(JSON.stringify(serialized)).not.toMatch(/secret|should-not-appear/);
  });

  it('drops the message line from the stack', () => {
    const serialized = serializeError(new Error('row value 0912345678'));

    expect(serialized.stack).not.toContain('0912345678');
  });

  it('adds the PostgreSQL SQLSTATE without copying Prisma meta data', () => {
    const error = new Prisma.PrismaClientKnownRequestError('Raw query failed', {
      code: 'P2010',
      clientVersion: '7.10.1',
      meta: {
        driverAdapterError: { name: 'DriverAdapterError', cause: { originalCode: '23505' } },
        detail: 'Key (phone)=(0912345678) already exists.',
      },
    });

    const serialized = serializeError(error);

    expect(serialized).toMatchObject({ code: 'P2010', sqlState: '23505' });
    expect(JSON.stringify(serialized)).not.toContain('0912345678');
  });

  it('handles values that are not errors', () => {
    expect(serializeError('token=abc')).toEqual({ type: 'string', message: 'token=[REDACTED]' });
  });
});

describe('serializeRequest', () => {
  function request(url: string): IncomingMessage & { id: string } {
    return { id: 'req-1', method: 'GET', url, headers: {} } as IncomingMessage & { id: string };
  }

  it('logs the path without the query string and only the parameter names', () => {
    expect(serializeRequest(request('/api/v1/health?token=abc&page=2&page=3'))).toEqual({
      id: 'req-1',
      method: 'GET',
      path: '/api/v1/health',
      queryKeys: ['token', 'page'],
    });
  });

  it('omits queryKeys when there is no query string', () => {
    expect(serializeRequest(request('/api/v1/health'))).toEqual({
      id: 'req-1',
      method: 'GET',
      path: '/api/v1/health',
    });
  });

  it('never includes headers', () => {
    const req = Object.assign(request('/x'), {
      headers: { authorization: 'Bearer abc', cookie: 'sid=1' },
    });

    expect(JSON.stringify(serializeRequest(req))).not.toMatch(/Bearer|sid=1/);
  });
});
