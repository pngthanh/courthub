import { LogLevel, NodeEnv, validateEnv } from './env.validation';

const VALID_URL = 'postgresql://courthub:secret@localhost:5432/courthub?schema=public';
const JWT_SECRET = 'k3y-for-unit-tests-only-0123456789abcdef';

/** Variables without a default: the API does not start unless all of them are valid. */
const REQUIRED = {
  DATABASE_URL: VALID_URL,
  JWT_ACCESS_SECRET: JWT_SECRET,
  APP_ORIGINS: 'http://localhost:3000',
};

describe('validateEnv', () => {
  it('applies defaults when only the required variables are given', () => {
    const env = validateEnv(REQUIRED);

    expect(env).toMatchObject({
      NODE_ENV: NodeEnv.Development,
      PORT: 4000,
      DATABASE_URL: VALID_URL,
      LOG_LEVEL: LogLevel.Info,
      LOG_PRETTY: false,
      TRUST_PROXY: 'loopback',
    });
    expect(env.SWAGGER_ENABLED).toBeUndefined();
  });

  it('converts string values from the environment', () => {
    const env = validateEnv({
      ...REQUIRED,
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
    const env = validateEnv({ ...REQUIRED, PATH: '/usr/bin' });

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
    expect(() => validateEnv({ ...REQUIRED, PORT: port })).toThrow(/PORT/);
  });

  it('rejects a misspelled boolean instead of treating it as false', () => {
    expect(() => validateEnv({ ...REQUIRED, SWAGGER_ENABLED: 'ture' })).toThrow(/SWAGGER_ENABLED/);
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv({ ...REQUIRED, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });

  it('lists every invalid variable at once', () => {
    const error = captureError(() => validateEnv({ PORT: 'x', LOG_LEVEL: 'verbose' }));

    expect(error.message).toContain('PORT');
    expect(error.message).toContain('DATABASE_URL');
    expect(error.message).toContain('LOG_LEVEL');
    expect(error.message).toContain('JWT_ACCESS_SECRET');
    expect(error.message).toContain('APP_ORIGINS');
  });

  describe('authentication settings', () => {
    it('refuses to start without JWT_ACCESS_SECRET or APP_ORIGINS', () => {
      expect(() => validateEnv({ DATABASE_URL: VALID_URL, APP_ORIGINS: 'http://a.test' })).toThrow(
        /JWT_ACCESS_SECRET/,
      );
      expect(() => validateEnv({ DATABASE_URL: VALID_URL, JWT_ACCESS_SECRET: JWT_SECRET })).toThrow(
        /APP_ORIGINS/,
      );
    });

    it('rejects a short JWT secret without printing it', () => {
      const error = captureError(() =>
        validateEnv({ ...REQUIRED, JWT_ACCESS_SECRET: 'short-k3y' }),
      );

      expect(error.message).toContain('JWT_ACCESS_SECRET must be at least 32 characters long');
      expect(error.message).not.toContain('short-k3y');
    });

    it('rejects the example JWT secret from .env.example', () => {
      expect(() =>
        validateEnv({
          ...REQUIRED,
          JWT_ACCESS_SECRET: 'replace-with-a-random-string-of-at-least-32-characters',
        }),
      ).toThrow(/JWT_ACCESS_SECRET still has the example value/);
    });

    it('rejects an origin with a path', () => {
      expect(() =>
        validateEnv({ ...REQUIRED, APP_ORIGINS: 'http://localhost:3000/login' }),
      ).toThrow(/APP_ORIGINS .*write the origin only/);
    });

    it('rejects TRUST_PROXY=true', () => {
      expect(() => validateEnv({ ...REQUIRED, TRUST_PROXY: 'true' })).toThrow(
        /TRUST_PROXY must not be "true"/,
      );
    });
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
