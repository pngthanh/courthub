import {
  EXAMPLE_DEMO_PASSWORD,
  readSeedEnvironment,
  SeedEnvironmentError,
} from './seed-environment';

const DATABASE_URL = 'postgresql://courthub:Db-Secret-9@localhost:5434/courthub?schema=public';
const PASSWORD = 'Demo-Pass-2027';

function errorOf(env: NodeJS.ProcessEnv): Error {
  try {
    readSeedEnvironment(env);
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error('Expected readSeedEnvironment to throw');
}

describe('readSeedEnvironment', () => {
  it('returns the connection string and demo password', () => {
    expect(
      readSeedEnvironment({ NODE_ENV: 'development', DATABASE_URL, SEED_DEMO_PASSWORD: PASSWORD }),
    ).toEqual({ databaseUrl: DATABASE_URL, demoPassword: PASSWORD });
  });

  it('refuses to run in production', () => {
    const error = errorOf({ NODE_ENV: 'production', DATABASE_URL, SEED_DEMO_PASSWORD: PASSWORD });

    expect(error).toBeInstanceOf(SeedEnvironmentError);
    expect(error.message).toContain('NODE_ENV=production');
  });

  it('requires DATABASE_URL', () => {
    expect(errorOf({ SEED_DEMO_PASSWORD: PASSWORD }).message).toContain('DATABASE_URL is not set');
  });

  it('rejects a malformed DATABASE_URL without printing it', () => {
    const error = errorOf({
      DATABASE_URL: 'postgresql://courthub:Db-Secret-9@localhost:99999/courthub',
      SEED_DEMO_PASSWORD: PASSWORD,
    });

    expect(error.message).toContain('DATABASE_URL is not a valid URL');
    expect(error.message).not.toContain('Db-Secret-9');
  });

  it('explains how to set a missing SEED_DEMO_PASSWORD', () => {
    expect(errorOf({ DATABASE_URL }).message).toMatch(
      /SEED_DEMO_PASSWORD is not set\. Add SEED_DEMO_PASSWORD=.* to apps\/api\/\.env/,
    );
  });

  it.each([
    [EXAMPLE_DEMO_PASSWORD, 'example value'],
    ['Short1', '8–128 characters'],
    ['onlyletters', 'letters and digits'],
    ['1234567890', 'letters and digits'],
    [`a1${'x'.repeat(127)}`, '8–128 characters'],
  ])('rejects the demo password %p without printing it', (password, problem) => {
    const error = errorOf({ DATABASE_URL, SEED_DEMO_PASSWORD: password });

    expect(error).toBeInstanceOf(SeedEnvironmentError);
    expect(error.message).toContain(problem);
    expect(error.message).not.toContain(password);
  });

  it('accepts letters with Vietnamese diacritics', () => {
    expect(readSeedEnvironment({ DATABASE_URL, SEED_DEMO_PASSWORD: 'Sân-cầu-lông-1' })).toEqual(
      expect.objectContaining({ demoPassword: 'Sân-cầu-lông-1' }),
    );
  });
});
