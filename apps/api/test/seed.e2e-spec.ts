import { argon2id, hash, verify } from 'argon2';
import type { Client } from 'pg';
import { buildDemoBookings } from '../src/database/seed/demo-bookings';
import { DEMO_COURTS, DEMO_HOLIDAYS, DEMO_USERS } from '../src/database/seed/demo-data';
import { addDays, atLocal, localDateOf } from '../src/database/seed/demo-time';
import { seedDatabase, type SeedOptions } from '../src/database/seed/seed';
import type { PrismaClient } from '../src/generated/prisma/client';
import { createMigratedSchema, type MigratedSchema } from './support/migrated-schema';
import { insertRow } from './support/sql-fixtures';

/**
 * The seed against a migrated schema of a real PostgreSQL: everything it writes passes the
 * database rules, it can run again without changing anything, and it never overwrites data.
 */

const DEMO_PASSWORD = 'Demo-Pass-2027';

const options: SeedOptions = {
  demoPassword: DEMO_PASSWORD,
  hashPassword: (password) => hash(password, { type: argon2id }),
};

interface Workspace {
  schema: MigratedSchema;
  prisma: PrismaClient;
  db: Client;
}

async function openWorkspace(): Promise<Workspace> {
  const schema = await createMigratedSchema();
  return { schema, prisma: schema.createPrismaClient(), db: await schema.connect() };
}

async function closeWorkspace(workspace: Workspace | undefined): Promise<void> {
  if (workspace === undefined) {
    return;
  }
  await workspace.prisma.$disconnect();
  await workspace.db.end();
  await workspace.schema.dispose();
}

/** Row count of every table the seed writes to. */
async function rowCounts(db: Client): Promise<Record<string, number>> {
  const tables = [
    'facility_settings',
    'users',
    'courts',
    'price_rules',
    'holidays',
    'bookings',
    'payments',
    'booking_status_histories',
  ];
  const counts: Record<string, number> = {};
  for (const table of tables) {
    const result = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${table}"`);
    counts[table] = result.rows[0]?.n ?? -1;
  }
  return counts;
}

describe('seedDatabase on an empty database (e2e)', () => {
  let workspace: Workspace;

  beforeAll(async () => {
    workspace = await openWorkspace();
  });

  afterAll(async () => {
    await closeWorkspace(workspace);
  });

  it('loads settings, accounts, courts, prices, holidays and 8 sample bookings', async () => {
    const summary = await seedDatabase(workspace.prisma, options);

    expect(summary).toEqual(
      expect.objectContaining({
        facilitySettings: 'created',
        users: { created: Object.values(DEMO_USERS).map((user) => user.email), kept: [] },
        courts: { created: 6, kept: 0 },
        priceRules: { created: ['WEEKDAY', 'WEEKEND', 'HOLIDAY'], kept: [] },
        holidays: { created: DEMO_HOLIDAYS.length, kept: 0 },
        bookings: {
          created: ['DEMO01', 'DEMO02', 'DEMO03', 'DEMO04', 'DEMO05', 'DEMO06', 'DEMO07', 'DEMO08'],
          kept: [],
          skipped: [],
        },
      }),
    );
    const plans = buildDemoBookings(summary.now);
    expect(await rowCounts(workspace.db)).toEqual({
      facility_settings: 1,
      users: 3,
      courts: DEMO_COURTS.length,
      price_rules: 4,
      holidays: DEMO_HOLIDAYS.length,
      bookings: 8,
      payments: plans.reduce((sum, plan) => sum + plan.payments.length, 0),
      booking_status_histories: plans.reduce((sum, plan) => sum + plan.history.length, 0),
    });
  });

  it('stores one Argon2id hash per account, never the password', async () => {
    const users = await workspace.db.query<{ email: string; role: string; password_hash: string }>(
      'SELECT email, role, password_hash FROM users ORDER BY email',
    );

    expect(users.rows.map((user) => [user.email, user.role])).toEqual([
      ['admin@courthub.test', 'ADMIN'],
      ['customer@courthub.test', 'CUSTOMER'],
      ['staff@courthub.test', 'STAFF'],
    ]);
    const hashes = users.rows.map((user) => user.password_hash);
    expect(new Set(hashes).size).toBe(3); // a salt of its own for each account
    for (const passwordHash of hashes) {
      expect(passwordHash).toMatch(/^\$argon2id\$v=19\$/);
      expect(passwordHash).not.toContain(DEMO_PASSWORD);
      await expect(verify(passwordHash, DEMO_PASSWORD)).resolves.toBe(true);
    }
  });

  it('covers all 7 booking statuses', async () => {
    const statuses = await workspace.db.query<{ status: string }>(
      'SELECT DISTINCT status::text AS status FROM bookings ORDER BY 1',
    );

    expect(statuses.rows.map((row) => row.status)).toEqual([
      'CANCELLED',
      'CHECKED_IN',
      'COMPLETED',
      'CONFIRMED',
      'EXPIRED',
      'NO_SHOW',
      'PENDING_DEPOSIT',
    ]);
  });

  it('keeps every amount paid equal to its payments (collections − refunds)', async () => {
    const mismatches = await workspace.db.query(`
      SELECT b.code
        FROM bookings b
        LEFT JOIN payments p ON p.booking_id = b.id
       GROUP BY b.id
      HAVING b.paid_amount <> coalesce(sum(CASE
               WHEN p.kind IN ('DEPOSIT', 'COLLECTION') THEN p.amount
               ELSE -p.amount END), 0)`);

    expect(mismatches.rows).toEqual([]);
  });

  it('gives every booking a history from creation to its current status', async () => {
    const broken = await workspace.db.query(`
      SELECT b.code
        FROM bookings b
        JOIN LATERAL (
          SELECT array_agg(h.to_status ORDER BY h.id) AS path,
                 (array_agg(h.from_status ORDER BY h.id))[1] AS first_from,
                 (array_agg(h.reason_code ORDER BY h.id))[1] AS first_reason
            FROM booking_status_histories h
           WHERE h.booking_id = b.id
        ) h ON true
       WHERE h.path[array_length(h.path, 1)] <> b.status
          OR h.first_from IS NOT NULL
          OR h.first_reason <> 'BOOKING_CREATED'`);

    expect(broken.rows).toEqual([]);
  });

  it('changes nothing when it runs again', async () => {
    const before = await rowCounts(workspace.db);

    const summary = await seedDatabase(workspace.prisma, options);

    expect(summary).toEqual(
      expect.objectContaining({
        facilitySettings: 'kept',
        users: { created: [], kept: Object.values(DEMO_USERS).map((user) => user.email) },
        courts: { created: 0, kept: 6 },
        priceRules: { created: [], kept: ['WEEKDAY', 'WEEKEND', 'HOLIDAY'] },
        holidays: { created: 0, kept: DEMO_HOLIDAYS.length },
      }),
    );
    expect(summary.bookings.created).toEqual([]);
    expect(summary.bookings.kept).toHaveLength(8);
    expect(await rowCounts(workspace.db)).toEqual(before);
  });

  it('never overwrites what was changed after seeding', async () => {
    await workspace.db.query(
      "UPDATE facility_settings SET name = 'Sân Của Tôi', hold_minutes = 15",
    );
    await workspace.db.query(
      "UPDATE price_rules SET price_per_hour = 80000 WHERE day_type = 'WEEKEND'",
    );
    await workspace.db.query(
      "UPDATE users SET password_hash = 'changed-by-the-owner' WHERE email = 'admin@courthub.test'",
    );

    await seedDatabase(workspace.prisma, { ...options, demoPassword: 'Another-Pass-1' });

    const settings = await workspace.db.query('SELECT name, hold_minutes FROM facility_settings');
    const weekend = await workspace.db.query(
      "SELECT price_per_hour FROM price_rules WHERE day_type = 'WEEKEND'",
    );
    const admin = await workspace.db.query(
      "SELECT password_hash FROM users WHERE email = 'admin@courthub.test'",
    );
    expect(settings.rows).toEqual([{ name: 'Sân Của Tôi', hold_minutes: 15 }]);
    expect(weekend.rows).toEqual([{ price_per_hour: 80_000 }]);
    expect(admin.rows).toEqual([{ password_hash: 'changed-by-the-owner' }]);
  });

  it('keeps what an Admin changed in M5: courts, a reshaped price list and holidays', async () => {
    const [removed, renamed] = DEMO_HOLIDAYS;
    if (removed === undefined || renamed === undefined) {
      throw new Error('The demo data needs at least two holidays');
    }
    const firstCourt = DEMO_COURTS[0]?.code ?? '';
    await workspace.db.query(
      `UPDATE courts SET name = 'Sân VIP', sort_order = 99, status = 'INACTIVE' WHERE code = $1`,
      [firstCourt],
    );
    await workspace.db.query(`DELETE FROM price_rules WHERE day_type = 'HOLIDAY'`);
    await workspace.db.query(
      `INSERT INTO price_rules (day_type, start_minute, end_minute, price_per_hour)
       VALUES ('HOLIDAY', 0, 720, 120000), ('HOLIDAY', 720, 1440, 150000)`,
    );
    await workspace.db.query('DELETE FROM holidays WHERE date = $1::date', [removed.date]);
    await workspace.db.query(`UPDATE holidays SET name = 'Tên mới' WHERE date = $1::date`, [
      renamed.date,
    ]);
    const before = await rowCounts(workspace.db);

    const summary = await seedDatabase(workspace.prisma, options);

    expect(summary.holidays).toEqual({ created: 0, kept: DEMO_HOLIDAYS.length - 1 });
    expect(await rowCounts(workspace.db)).toEqual(before);
    const court = await workspace.db.query(
      'SELECT name, sort_order, status FROM courts WHERE code = $1',
      [firstCourt],
    );
    expect(court.rows).toEqual([{ name: 'Sân VIP', sort_order: 99, status: 'INACTIVE' }]);
    const holiday = await workspace.db.query(
      `SELECT start_minute, end_minute, price_per_hour FROM price_rules
       WHERE day_type = 'HOLIDAY' ORDER BY start_minute`,
    );
    expect(holiday.rows).toEqual([
      { start_minute: 0, end_minute: 720, price_per_hour: 120_000 },
      { start_minute: 720, end_minute: 1440, price_per_hour: 150_000 },
    ]);
    const holidays = await workspace.db.query(
      `SELECT to_char(date, 'YYYY-MM-DD') AS date, name FROM holidays WHERE date IN ($1::date, $2::date)`,
      [removed.date, renamed.date],
    );
    // A removed holiday stays removed: holidays are only loaded into an empty table.
    expect(holidays.rows).toEqual([{ date: renamed.date, name: 'Tên mới' }]);
  });
});

describe('seedDatabase next to existing data (e2e)', () => {
  let workspace: Workspace | undefined;

  afterEach(async () => {
    await closeWorkspace(workspace);
    workspace = undefined;
  });

  it('leaves out a sample booking whose time is already taken and keeps the rest', async () => {
    workspace = await openWorkspace();
    const { db, prisma } = workspace;
    const owner = await insertRow(db, 'users', {
      email: 'owner@club.test',
      phone: '0987654321',
      password_hash: 'x',
      full_name: 'Owner',
    });
    const court = await insertRow(db, 'courts', { code: 'C01', name: 'Sân A', sort_order: 1 });
    // A real booking that holds court C01 for two whole days from tomorrow 05:00, which covers
    // the CONFIRMED sample (tomorrow evening on C01) even if the date changes during the test.
    const now = (await db.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]?.now;
    const tomorrow = addDays(localDateOf(now ?? new Date()), 1);
    const startAt = atLocal(tomorrow, 5 * 60);
    await insertRow(db, 'bookings', {
      code: 'REAL0001',
      court_id: court.id,
      customer_id: owner.id,
      contact_name: 'Owner',
      contact_phone: '0987654321',
      start_at: startAt,
      end_at: atLocal(addDays(tomorrow, 2), 5 * 60),
      status: 'CONFIRMED',
      source: 'COUNTER',
      total_amount: 1_000_000,
      deposit_amount: 0,
      paid_amount: 0,
      pricing_snapshot: '{}',
      cancel_deadline_at: startAt,
      refund_percent: 100,
      created_by: owner.id,
    });
    const blocked = buildDemoBookings(now ?? new Date()).find((plan) => plan.code === 'DEMO05');
    expect(blocked?.courtCode).toBe('C01');

    const summary = await seedDatabase(prisma, options);

    expect(summary.courts).toEqual({ created: 5, kept: 1 });
    expect(summary.bookings.skipped).toEqual([
      { code: 'DEMO05', reason: 'court C01 is already booked at that time' },
    ]);
    expect(summary.bookings.created).toHaveLength(7);
    // Nothing of the skipped booking was written: no booking row, no payment, no history.
    const leftovers = await db.query("SELECT 1 FROM bookings WHERE code = 'DEMO05'");
    expect(leftovers.rowCount).toBe(0);
    const courtName = await db.query("SELECT name FROM courts WHERE code = 'C01'");
    expect(courtName.rows).toEqual([{ name: 'Sân A' }]);
  });

  it('stops with a clear message when a demo phone number belongs to another account', async () => {
    workspace = await openWorkspace();
    await insertRow(workspace.db, 'users', {
      email: 'someone@club.test',
      phone: DEMO_USERS.staff.phone,
      password_hash: 'x',
      full_name: 'Someone',
    });

    await expect(seedDatabase(workspace.prisma, options)).rejects.toThrow(
      `Cannot create the demo account ${DEMO_USERS.staff.email}: phone number ` +
        `${DEMO_USERS.staff.phone} already belongs to another account.`,
    );
  });
});
