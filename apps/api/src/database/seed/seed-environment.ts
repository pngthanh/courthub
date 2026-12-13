import { parsePostgresUrl } from '../../config/postgres-url';

/**
 * Settings of `pnpm db:seed`, read from the environment (apps/api/.env locally).
 *
 * Error messages name the variable but never repeat its value: DATABASE_URL contains the database
 * password and SEED_DEMO_PASSWORD is a password itself.
 */

export interface SeedEnvironment {
  databaseUrl: string;
  demoPassword: string;
}

export class SeedEnvironmentError extends Error {
  override readonly name = 'SeedEnvironmentError';
}

/** The value in apps/api/.env.example. Seeding with a published password is refused. */
export const EXAMPLE_DEMO_PASSWORD = 'change-me-demo-1';

const MIN_PASSWORD_LENGTH = 8;
// Argon2 accepts longer input, but a bound keeps a pasted mistake from going unnoticed.
const MAX_PASSWORD_LENGTH = 128;

/** Same rule as account passwords (BR-30): at least 8 characters with letters and digits. */
function describePasswordProblem(password: string): string | undefined {
  if (password === EXAMPLE_DEMO_PASSWORD) {
    return 'still has the example value from .env.example; choose your own demo password';
  }
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    return `must be ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} characters long`;
  }
  if (!/\p{L}/u.test(password) || !/\p{Nd}/u.test(password)) {
    return 'must contain both letters and digits';
  }
  return undefined;
}

export function readSeedEnvironment(env: NodeJS.ProcessEnv): SeedEnvironment {
  if (env.NODE_ENV === 'production') {
    throw new SeedEnvironmentError(
      'db:seed adds demo accounts and sample bookings, so it does not run with NODE_ENV=production.',
    );
  }

  const databaseUrl = env.DATABASE_URL ?? '';
  if (databaseUrl.trim() === '') {
    throw new SeedEnvironmentError('DATABASE_URL is not set (see apps/api/.env.example).');
  }
  const parsed = parsePostgresUrl(databaseUrl);
  if (!parsed.ok) {
    throw new SeedEnvironmentError(`DATABASE_URL ${parsed.reason}.`);
  }

  const demoPassword = env.SEED_DEMO_PASSWORD ?? '';
  if (demoPassword === '') {
    throw new SeedEnvironmentError(
      'SEED_DEMO_PASSWORD is not set. Add SEED_DEMO_PASSWORD=<a password you choose> to ' +
        'apps/api/.env: at least 8 characters with letters and digits. The demo accounts log in ' +
        'with it.',
    );
  }
  const problem = describePasswordProblem(demoPassword);
  if (problem !== undefined) {
    throw new SeedEnvironmentError(`SEED_DEMO_PASSWORD ${problem}.`);
  }

  return { databaseUrl, demoPassword };
}
