import { argon2id, hash } from 'argon2';
import type { Client } from 'pg';
import { seedDatabase } from '../src/database/seed/seed';
import type { PrismaClient } from '../src/generated/prisma/client';
import {
  applyMigrations,
  createMigratedSchema,
  type MigratedSchema,
  readMigrations,
} from './support/migrated-schema';
import { insertRow, SqlState } from './support/sql-fixtures';

/**
 * Upgrading a database that already holds data, the way `pnpm db:migrate` upgrades a developer's
 * database: the earlier migrations are applied and data is added, then the later migrations run.
 * A later migration must keep every row, and when stored data breaks one of its new rules it must
 * fail as a whole and leave the database unchanged.
 */

const migrations = readMigrations();
const blankTextIndex = migrations.findIndex((migration) =>
  migration.name.endsWith('_reject_blank_text'),
);
const beforeBlankText = migrations.slice(0, blankTextIndex);
const fromBlankText = migrations.slice(blankTextIndex);

const TABLES = [
  'facility_settings',
  'users',
  'courts',
  'price_rules',
  'holidays',
  'bookings',
  'payments',
  'booking_status_histories',
];

async function rowCounts(db: Client): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of TABLES) {
    const result = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${table}"`);
    counts[table] = result.rows[0]?.n ?? -1;
  }
  return counts;
}

describe('Upgrading a database that holds data (e2e)', () => {
  let schema: MigratedSchema | undefined;
  let db: Client | undefined;
  let prisma: PrismaClient | undefined;

  async function open(): Promise<{ db: Client; prisma: PrismaClient }> {
    schema = await createMigratedSchema(beforeBlankText);
    db = await schema.connect();
    prisma = schema.createPrismaClient();
    return { db, prisma };
  }

  afterEach(async () => {
    await prisma?.$disconnect();
    await db?.end();
    await schema?.dispose();
    schema = undefined;
    db = undefined;
    prisma = undefined;
  });

  it('finds the blank-text migration after the core schema', () => {
    expect(blankTextIndex).toBeGreaterThan(0);
    expect(migrations[0]?.name).toMatch(/_create_core_schema$/);
  });

  it('keeps every seeded row when the blank-text rules are added', async () => {
    const { db, prisma } = await open();
    await seedDatabase(prisma, {
      demoPassword: 'Demo-Pass-2027',
      hashPassword: (password) => hash(password, { type: argon2id }),
    });
    const before = await rowCounts(db);

    await applyMigrations(db, fromBlankText);

    expect(await rowCounts(db)).toEqual(before);
    expect(before.bookings).toBe(8);
    // The new rule now applies to the rows that were already there.
    await expect(
      db.query(
        "UPDATE bookings SET cancel_category = 'OTHER', cancel_note = '   ' WHERE code = 'DEMO04'",
      ),
    ).rejects.toMatchObject({
      code: SqlState.CheckViolation,
      constraint: 'bookings_cancel_note_check',
    });
  });

  it('fails as a whole and changes nothing when a stored row has a blank reason', async () => {
    const { db } = await open();
    const user = await insertRow(db, 'users', {
      email: 'owner@club.test',
      phone: '0987654321',
      password_hash: 'x',
      full_name: 'Owner',
    });
    const court = await insertRow(db, 'courts', { code: 'C01', name: 'Sân 1', sort_order: 1 });
    // Accepted by the first migration, which only required the note to be present.
    await insertRow(db, 'bookings', {
      code: 'OLD00001',
      court_id: court.id,
      contact_name: 'Owner',
      contact_phone: '0987654321',
      start_at: '2030-01-07T03:00:00.000Z',
      end_at: '2030-01-07T04:00:00.000Z',
      status: 'CANCELLED',
      source: 'COUNTER',
      total_amount: 100_000,
      deposit_amount: 30_000,
      pricing_snapshot: '{}',
      cancel_deadline_at: '2030-01-06T03:00:00.000Z',
      refund_percent: 100,
      cancelled_at: '2030-01-02T00:00:00.000Z',
      cancel_category: 'OTHER',
      cancel_note: '   ',
      cancelled_by: user.id,
      created_by: user.id,
    });

    await expect(applyMigrations(db, fromBlankText)).rejects.toThrow(
      /_reject_blank_text failed: .*"bookings_cancel_note_check"/,
    );

    // Nothing of the failed migration stayed: the row, the old rule and no helper function.
    const note = await db.query("SELECT cancel_note FROM bookings WHERE code = 'OLD00001'");
    const rule = await db.query<{ definition: string }>(
      `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
        WHERE conname = 'bookings_cancel_note_check' AND connamespace = $1::regnamespace`,
      [schema?.name],
    );
    const helper = await db.query(
      'SELECT 1 FROM pg_proc WHERE proname = $1 AND pronamespace = $2::regnamespace',
      ['is_not_blank', schema?.name],
    );
    expect(note.rows).toEqual([{ cancel_note: '   ' }]);
    expect(rule.rows[0]?.definition).toContain('cancel_note IS NOT NULL');
    expect(helper.rowCount).toBe(0);
  });
});
