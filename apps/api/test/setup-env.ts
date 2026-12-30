import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { assertSafeTestDatabaseUrl } from './support/test-database';

// Runs before each e2e test file. Jest gives every test file its own copy of process.env, so the
// values are written into that copy here (process.loadEnvFile would only change the real one).

// Tests should not print one log line per request. Set before .env is read so these win: neither
// this loader nor @nestjs/config overrides a variable that already exists.
process.env.LOG_LEVEL ??= 'silent';
process.env.LOG_PRETTY ??= 'false';
process.env.SWAGGER_ENABLED ??= 'true';
// The booking expiry job runs by hand in the tests (its timing would make them flaky).
process.env.BOOKING_EXPIRY_INTERVAL_SECONDS ??= '0';

// Locally the settings come from apps/api/.env; in CI they are real environment variables.
if (existsSync('.env')) {
  for (const [key, value] of Object.entries(parseEnv(readFileSync('.env', 'utf8')))) {
    process.env[key] ??= value;
  }
}

// Fails here, before any test file opens a connection, when TEST_DATABASE_URL is missing, is not
// a *_test database, or is the development database. Then the application under test is pointed
// at the test database: nothing in the e2e run can reach the database in DATABASE_URL.
process.env.DATABASE_URL = assertSafeTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
);
