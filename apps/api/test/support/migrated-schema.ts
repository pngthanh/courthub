import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { createRunSchema, type RunSchema } from './test-database';

/**
 * A run schema (see test-database.ts) with every migration of prisma/migrations applied, for the
 * tests of the database design and of the seed.
 *
 * The migration files are run as the Prisma CLI runs them: each file is sent to PostgreSQL as one
 * script (the simple query protocol accepts several statements), in folder-name order. The tables
 * land in the run schema because it comes first in the connection's search_path; the btree_gist
 * extension lives in `public`, which stays on the path.
 */

const MIGRATIONS_DIR = join(__dirname, '..', '..', 'prisma', 'migrations');

/** Two test runs at the same time must not both try to create the extension. */
const EXTENSION_LOCK_KEY = 7_340_211_026_002;

export interface Migration {
  name: string;
  sql: string;
}

/** The migration folders in the order Prisma applies them (their names start with a timestamp). */
export function readMigrations(): Migration[] {
  return readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => ({
      name,
      sql: readFileSync(join(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8'),
    }));
}

export interface MigratedSchema {
  name: string;
  /** A new connection that works in this schema. The caller closes it with `end()`. */
  connect: () => Promise<Client>;
  /** A Prisma client that works in this schema. The caller disconnects it. */
  createPrismaClient: () => PrismaClient;
  /** Drops this schema (and only this one) and closes the helper connection. */
  dispose: () => Promise<void>;
}

function testDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (url === undefined) {
    throw new Error('DATABASE_URL must be set by test/setup-env.ts');
  }
  return url;
}

export async function applyMigrations(client: Client, migrations: Migration[]): Promise<void> {
  await client.query('SELECT pg_advisory_lock($1)', [EXTENSION_LOCK_KEY]);
  try {
    await client.query('CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public');
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [EXTENSION_LOCK_KEY]);
  }

  for (const migration of migrations) {
    await client.query('BEGIN');
    try {
      await client.query(migration.sql);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Migration ${migration.name} failed: ${reason}`, { cause: error });
    }
  }
}

/**
 * Creates the run schema and applies `migrations` (all of them by default). Tests of the upgrade
 * path pass the first ones only, add data, then apply the rest with `applyMigrations`.
 */
export async function createMigratedSchema(
  migrations: Migration[] = readMigrations(),
): Promise<MigratedSchema> {
  const url = testDatabaseUrl();
  const admin = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  let runSchema: RunSchema | undefined;

  try {
    runSchema = await createRunSchema(admin);
    const { name } = runSchema;
    const searchPath = `-c search_path=${name},public`;

    const connect = async (): Promise<Client> => {
      const client = new Client({ connectionString: url, options: searchPath });
      await client.connect();
      return client;
    };

    const client = await connect();
    try {
      await applyMigrations(client, migrations);
    } finally {
      await client.end();
    }

    const schema = runSchema;
    return {
      name,
      connect,
      createPrismaClient: () =>
        new PrismaClient({
          adapter: new PrismaPg({ connectionString: url, options: searchPath }, { schema: name }),
        }),
      dispose: async () => {
        try {
          await schema.drop();
        } finally {
          await admin.$disconnect();
        }
      },
    };
  } catch (error) {
    await runSchema?.drop();
    await admin.$disconnect();
    throw error;
  }
}
