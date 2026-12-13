import { LogLevel, NodeEnv, validateEnv } from './env.validation';

const VALID_URL = 'postgresql://courthub:secret@localhost:5432/courthub?schema=public';

describe('validateEnv', () => {
  it('applies defaults when only DATABASE_URL is given', () => {
    const env = validateEnv({ DATABASE_URL: VALID_URL });

    expect(env).toMatchObject({
      NODE_ENV: NodeEnv.Development,
      PORT: 4000,
      DATABASE_URL: VALID_URL,
      LOG_LEVEL: LogLevel.Info,
      LOG_PRETTY: false,
    });
    expect(env.SWAGGER_ENABLED).toBeUndefined();
  });

  it('converts string values from the environment', () => {
    const env = validateEnv({
      DATABASE_URL: VALID_URL,
      NODE_ENV: 'production',
      PORT: '8080',
      LOG_PRETTY: 'true',
      SWAGGER_ENABLED: '0',
    });

    expect(env.NODE_ENV).toBe(NodeEnv.Production);
    expect(env.PORT).toBe(8080);
    expect(env.LOG_PRETTY).toBe(true);
    expect(env.SWAGGER_ENABLED).toBe(false);
  });

  it('ignores unrelated variables such as PATH', () => {
    const env = validateEnv({ DATABASE_URL: VALID_URL, PATH: '/usr/bin' });

    expect(env).not.toHaveProperty('PATH');
  });

  it('refuses to start without DATABASE_URL and names the variable', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
  });

  it('rejects a connection string for another database engine', () => {
    expect(() => validateEnv({ DATABASE_URL: 'mysql://root@localhost/db' })).toThrow(
      /DATABASE_URL must start with postgresql:\/\//,
    );
  });

  it('rejects a malformed DATABASE_URL without printing its password', () => {
    const error = captureError(() =>
      validateEnv({ DATABASE_URL: 'postgresql://courthub:Pa55word!@localhost:99999/courthub' }),
    );

    expect(error.message).toContain('DATABASE_URL is not a valid URL');
    expect(error.message).not.toContain('Pa55word!');
  });

  it('reports a broken percent-escape as a configuration error, not a crash', () => {
    const error = captureError(() =>
      validateEnv({ DATABASE_URL: 'postgresql://courthub:Pa55word!@localhost/court%ZZhub' }),
    );

    expect(error.name).toBe('Error');
    expect(error.message).toContain(
      'DATABASE_URL must use valid percent-encoding (%XX for UTF-8 bytes) in the database name',
    );
    expect(error.message).not.toMatch(/Pa55word!|court%ZZhub/);
  });

  it('rejects a DATABASE_URL without a database name', () => {
    expect(() => validateEnv({ DATABASE_URL: 'postgresql://courthub:pw@localhost:5432/' })).toThrow(
      /DATABASE_URL must include exactly one database name/,
    );
  });

  it.each([['0'], ['70000'], ['abc'], ['80.5']])('rejects PORT=%s', (port) => {
    expect(() => validateEnv({ DATABASE_URL: VALID_URL, PORT: port })).toThrow(/PORT/);
  });

  it('rejects a misspelled boolean instead of treating it as false', () => {
    expect(() => validateEnv({ DATABASE_URL: VALID_URL, SWAGGER_ENABLED: 'ture' })).toThrow(
      /SWAGGER_ENABLED/,
    );
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv({ DATABASE_URL: VALID_URL, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });

  it('lists every invalid variable at once', () => {
    const error = captureError(() => validateEnv({ PORT: 'x', LOG_LEVEL: 'verbose' }));

    expect(error.message).toContain('PORT');
    expect(error.message).toContain('DATABASE_URL');
    expect(error.message).toContain('LOG_LEVEL');
  });
});

function captureError(action: () => unknown): Error {
  try {
    action();
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error('Expected the action to throw an Error');
}
