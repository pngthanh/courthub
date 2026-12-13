import { randomBytes } from 'node:crypto';
import { type PostgresUrlParts, parsePostgresUrl } from '../../src/config/postgres-url';
import type { PrismaClient } from '../../src/generated/prisma/client';

/**
 * Safety rules for every end-to-end test that touches PostgreSQL.
 *
 * 1. The tests connect only to TEST_DATABASE_URL, never to the application's DATABASE_URL.
 * 2. That database must be named `*_test` and must not be the database DATABASE_URL points to.
 * 3. The name is checked again on the live connection (`current_database()`) before any DDL.
 * 4. Each run works in its own new schema and drops only that schema.
 *
 * Rules 1–2 run in test/setup-env.ts before any test file starts, so a wrong configuration fails
 * before a single connection is opened.
 */

export const TEST_DATABASE_SUFFIX = '_test';

export class UnsafeTestDatabaseError extends Error {
  override readonly name = 'UnsafeTestDatabaseError';
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function sameDatabase(a: PostgresUrlParts, b: PostgresUrlParts): boolean {
  const host = (value: string) => (LOOPBACK_HOSTS.has(value) ? 'loopback' : value);
  return host(a.host) === host(b.host) && a.port === b.port && a.database === b.database;
}

/**
 * Returns TEST_DATABASE_URL when the e2e tests may use it, otherwise throws.
 * Messages name the variable and the database, never the URL (it contains the password).
 */
export function assertSafeTestDatabaseUrl(
  testUrl: string | undefined,
  appUrl: string | undefined,
): string {
  if (testUrl === undefined || testUrl.trim() === '') {
    throw new UnsafeTestDatabaseError(
      'TEST_DATABASE_URL is not set. The e2e tests never use DATABASE_URL; point ' +
        'TEST_DATABASE_URL at a separate database whose name ends with "_test" ' +
        '(see apps/api/.env.example).',
    );
  }

  const parsed = parsePostgresUrl(testUrl);
  if (!parsed.ok) {
    throw new UnsafeTestDatabaseError(`TEST_DATABASE_URL ${parsed.reason}.`);
  }
  const test = parsed.parts;

  if (!test.database.endsWith(TEST_DATABASE_SUFFIX)) {
    throw new UnsafeTestDatabaseError(
      `TEST_DATABASE_URL must point to a database whose name ends with "${TEST_DATABASE_SUFFIX}" ` +
        `(found "${test.database}").`,
    );
  }

  if (appUrl !== undefined) {
    const app = parsePostgresUrl(appUrl);
    if (app.ok && sameDatabase(app.parts, test)) {
      throw new UnsafeTestDatabaseError(
        'TEST_DATABASE_URL and DATABASE_URL point to the same database; the e2e tests must ' +
          'use a database of their own.',
      );
    }
  }

  return testUrl;
}

const RUN_SCHEMA_PATTERN = /^e2e_[a-z0-9]+_[a-f0-9]{8}$/;

/** A new schema name for one test run, e.g. `e2e_mj3k9a2b_4f1c2b9e` (time + random part). */
export function createRunSchemaName(): string {
  return `e2e_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
}

export interface RunSchema {
  name: string;
  /** Drops this schema, and only this one. Safe to call more than once. */
  drop: () => Promise<void>;
}

/**
 * Creates the schema of the current run after confirming, on the live connection, that the
 * database really is a test database.
 */
export async function createRunSchema(
  prisma: Pick<PrismaClient, '$queryRaw' | '$executeRawUnsafe'>,
): Promise<RunSchema> {
  const rows = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
  const database = rows[0]?.name ?? '';
  if (!database.endsWith(TEST_DATABASE_SUFFIX)) {
    throw new UnsafeTestDatabaseError(
      `Refusing to create a schema in database "${database}": its name does not end with ` +
        `"${TEST_DATABASE_SUFFIX}".`,
    );
  }

  const name = createRunSchemaName();
  // Identifiers cannot be bound as query parameters, so the name is checked before it is used.
  if (!RUN_SCHEMA_PATTERN.test(name)) {
    throw new Error(`Generated schema name "${name}" is not a safe identifier`);
  }

  // No IF NOT EXISTS: a name that is already taken makes CREATE fail instead of reusing (and later
  // dropping) a schema this run does not own.
  await prisma.$executeRawUnsafe(`CREATE SCHEMA "${name}"`);

  let dropped = false;
  return {
    name,
    drop: async () => {
      if (dropped) {
        return;
      }
      dropped = true;
      await prisma.$executeRawUnsafe(`DROP SCHEMA "${name}" CASCADE`);
    },
  };
}
