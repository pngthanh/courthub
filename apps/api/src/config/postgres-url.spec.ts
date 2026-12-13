import { parsePostgresUrl } from './postgres-url';

describe('parsePostgresUrl', () => {
  it('accepts the usual local connection string and reads its parts', () => {
    expect(
      parsePostgresUrl('postgresql://courthub:s3cret@localhost:5433/courthub?schema=public'),
    ).toEqual({
      ok: true,
      parts: { host: 'localhost', port: 5433, database: 'courthub', user: 'courthub' },
    });
  });

  it('uses port 5432 when none is given and accepts the postgres:// scheme', () => {
    const result = parsePostgresUrl('postgres://app@DB.example.com/courthub');

    expect(result).toEqual({
      ok: true,
      parts: { host: 'db.example.com', port: 5432, database: 'courthub', user: 'app' },
    });
  });

  it('decodes percent-encoded user and database names', () => {
    const result = parsePostgresUrl('postgresql://my%20user:p%40ss@localhost/court%2Dhub');

    expect(result).toMatchObject({ ok: true, parts: { user: 'my user', database: 'court-hub' } });
  });

  it.each([
    ['another database engine', 'mysql://root:pw@localhost:3306/courthub', 'postgresql://'],
    ['text that is not a URL', 'not a url', 'not a valid URL'],
    ['a port above 65535', 'postgresql://u:pw@localhost:70000/db', 'not a valid URL'],
    ['a non-numeric port', 'postgresql://u:pw@localhost:abc/db', 'not a valid URL'],
    ['port 0', 'postgresql://u:pw@localhost:0/db', 'port between 1 and 65535'],
    ['no host', 'postgresql:///courthub', 'host name'],
    ['no user', 'postgresql://localhost:5432/courthub', 'user name'],
    ['no database', 'postgresql://u:pw@localhost:5432/', 'database name'],
    ['no path at all', 'postgresql://u:pw@localhost:5432', 'database name'],
    ['a nested path', 'postgresql://u:pw@localhost:5432/a/b', 'database name'],
  ])('rejects %s', (_case, value, expected) => {
    const result = parsePostgresUrl(value);

    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.reason).toContain(expected);
  });

  it.each([
    [
      'an invalid escape in the database name',
      'postgresql://u:pw@localhost/demo%ZZ',
      'database name',
    ],
    [
      'a non-UTF-8 byte in the database name',
      'postgresql://u:pw@localhost/demo%FF',
      'database name',
    ],
    [
      'a truncated escape in the database name',
      'postgresql://u:pw@localhost/demo%2',
      'database name',
    ],
    ['an invalid escape in the user name', 'postgresql://us%ZZer:pw@localhost/demo', 'user name'],
    ['a non-UTF-8 byte in the user name', 'postgresql://us%C3er:pw@localhost/demo', 'user name'],
    ['an invalid escape in the password', 'postgresql://u:pw%ZZ@localhost/demo', 'password'],
  ])('returns a reason instead of throwing for %s', (_case, value, part) => {
    let result: ReturnType<typeof parsePostgresUrl> | undefined;

    expect(() => {
      result = parsePostgresUrl(value);
    }).not.toThrow();
    expect(result).toEqual({
      ok: false,
      reason: `must use valid percent-encoding (%XX for UTF-8 bytes) in the ${part}`,
    });
  });

  it('keeps accepting a valid percent-encoded password, whose value it never returns', () => {
    const result = parsePostgresUrl('postgresql://u:p%40ss%25word@localhost/demo_test');

    expect(result).toEqual({
      ok: true,
      parts: { host: 'localhost', port: 5432, database: 'demo_test', user: 'u' },
    });
  });

  it('does not repeat any part of a URL with a broken escape in the reason', () => {
    const result = parsePostgresUrl('postgresql://admin%ZZ:TopSecret42@localhost/prod%FF');

    expect(result.ok).toBe(false);
    const reason = result.ok ? '' : result.reason;
    expect(reason).not.toMatch(/TopSecret42|admin|prod|%ZZ|%FF/);
  });

  it('never repeats the URL or the password in the reason', () => {
    const result = parsePostgresUrl('postgresql://admin:TopSecret42@localhost:99999/prod');

    expect(result.ok).toBe(false);
    const reason = result.ok ? '' : result.reason;
    expect(reason).not.toContain('TopSecret42');
    expect(reason).not.toContain('admin');
    expect(reason).not.toContain('prod');
  });
});
