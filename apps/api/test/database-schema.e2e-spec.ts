import type { Client } from 'pg';
import {
  createMigratedSchema,
  type MigratedSchema,
  readMigrations,
} from './support/migrated-schema';
import { insertRow, rejectionOf, type Row, SqlState } from './support/sql-fixtures';

/**
 * The database rules of migration 20261213061428_create_core_schema, checked against a real
 * PostgreSQL with plain SQL: whatever path writes the data (API, job, script, psql), these rows
 * are refused by the database itself.
 *
 * - T-DB-01: rows that break a CHECK constraint are rejected, with the constraint's name.
 * - T-BK-04: two bookings that hold the same court at the same time are rejected (23P01), also
 *   when two transactions race.
 *
 * Most tests run inside a transaction that is rolled back afterwards, so they cannot affect each
 * other. The race tests commit, on a court of their own.
 */

const START = '2030-01-07T03:00:00.000Z'; // Monday 10:00 in Vietnam
const END = '2030-01-07T04:00:00.000Z';
const DEADLINE = '2030-01-06T03:00:00.000Z';
const CREATED = '2030-01-01T00:00:00.000Z';
const HOLD = '2030-01-01T00:10:00.000Z';

describe('Database schema (e2e)', () => {
  let schema: MigratedSchema;
  let db: Client;
  const ids = { customer: '', staff: '', courtA: '', courtB: '', courtRace: '' };
  let codeCounter = 0;

  /** A booking row that every rule accepts: CONFIRMED online, 10:00–11:00, deposit paid. */
  function booking(overrides: Row = {}): Row {
    codeCounter += 1;
    return {
      code: `T${String(codeCounter).padStart(5, '0')}`,
      court_id: ids.courtA,
      customer_id: ids.customer,
      contact_name: 'Khách Test',
      contact_phone: '0911111111',
      start_at: START,
      end_at: END,
      status: 'CONFIRMED',
      source: 'ONLINE',
      total_amount: 100_000,
      deposit_amount: 30_000,
      paid_amount: 30_000,
      pricing_snapshot: '{"segments":[]}',
      cancel_deadline_at: DEADLINE,
      refund_percent: 100,
      hold_expires_at: HOLD,
      created_by: ids.customer,
      created_at: CREATED,
      ...overrides,
    };
  }

  /** The single settings row with valid values. */
  function facilitySettings(overrides: Row = {}): Row {
    return {
      id: 1,
      name: 'Test',
      address: 'Test',
      phone: '0900000000',
      timezone: 'Asia/Ho_Chi_Minh',
      open_minute: 300,
      close_minute: 1380,
      min_duration_minutes: 60,
      max_duration_minutes: 180,
      min_lead_minutes: 30,
      max_advance_days: 14,
      max_pending_per_customer: 2,
      deposit_percent: 30,
      hold_minutes: 10,
      cancel_cutoff_hours: 24,
      early_check_in_minutes: 15,
      no_show_grace_minutes: 15,
      ...overrides,
    };
  }

  /** Overrides that make a valid booking in each status. */
  function inStatus(status: string): Row {
    switch (status) {
      case 'PENDING_DEPOSIT':
      case 'EXPIRED':
        return { status, paid_amount: 0 };
      case 'CHECKED_IN':
        return { status, checked_in_at: '2030-01-07T02:50:00.000Z' };
      case 'COMPLETED':
        return {
          status,
          paid_amount: 100_000,
          checked_in_at: '2030-01-07T02:50:00.000Z',
          checked_out_at: END,
        };
      case 'CANCELLED':
        return {
          status,
          cancelled_at: '2030-01-02T00:00:00.000Z',
          cancel_category: 'CUSTOMER_REQUEST',
          cancelled_by: ids.customer,
        };
      default:
        return { status };
    }
  }

  beforeAll(async () => {
    schema = await createMigratedSchema();
    db = await schema.connect();

    const user = async (email: string, phone: string, role: string) =>
      String(
        (
          await insertRow(db, 'users', {
            email,
            phone,
            password_hash: 'not-a-real-hash',
            full_name: email,
            role,
          })
        ).id,
      );
    ids.customer = await user('customer@schema.test', '0911111111', 'CUSTOMER');
    ids.staff = await user('staff@schema.test', '0922222222', 'STAFF');

    const court = async (code: string, sortOrder: number) =>
      String((await insertRow(db, 'courts', { code, name: code, sort_order: sortOrder })).id);
    ids.courtA = await court('A', 1);
    ids.courtB = await court('B', 2);
    ids.courtRace = await court('RACE', 3);
  });

  afterAll(async () => {
    // Undefined only when beforeAll failed; that failure is the one Jest reports.
    await (db as Client | undefined)?.end();
    await (schema as MigratedSchema | undefined)?.dispose();
  });

  describe('migration objects', () => {
    it('creates every hand-written constraint, partial index and trigger', async () => {
      const sql = readMigrations()
        .map((migration) => migration.sql)
        .join('\n');
      // Replays ADD and DROP in migration order: a rule replaced under the same name counts once.
      const expected = new Set<string>();
      for (const [, action, name, kind] of sql.matchAll(
        /(ADD|DROP) CONSTRAINT "([a-z_]+)"(\s+(?:CHECK|EXCLUDE))?/g,
      )) {
        if (action === 'DROP') {
          expected.delete(name ?? '');
        } else if (kind !== undefined) {
          expected.add(name ?? '');
        }
      }
      const expectedConstraints = [...expected];
      const expectedPartialIndexes = [
        ...sql.matchAll(/CREATE INDEX "([a-z_]+)" ON "[a-z_]+" \("[a-z_]+"\)\s+WHERE/g),
      ].map((match) => match[1]);

      const constraints = await db.query<{ name: string }>(
        `SELECT c.conname AS name FROM pg_constraint c
           JOIN pg_namespace n ON n.oid = c.connamespace
          WHERE n.nspname = $1 AND c.contype IN ('c', 'x')`,
        [schema.name],
      );
      const partialIndexes = await db.query<{ name: string }>(
        `SELECT i.indexname AS name FROM pg_indexes i
          WHERE i.schemaname = $1 AND i.indexdef LIKE '% WHERE %'
            AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conname = i.indexname)`,
        [schema.name],
      );
      const triggers = await db.query<{ name: string }>(
        `SELECT t.tgname AS name FROM pg_trigger t
           JOIN pg_class r ON r.oid = t.tgrelid
           JOIN pg_namespace n ON n.oid = r.relnamespace
          WHERE n.nspname = $1 AND NOT t.tgisinternal`,
        [schema.name],
      );

      expect(expectedConstraints.length).toBeGreaterThanOrEqual(66);
      expect(constraints.rows.map((row) => row.name).sort()).toEqual(expectedConstraints.sort());
      expect(partialIndexes.rows.map((row) => row.name).sort()).toEqual(
        expectedPartialIndexes.sort(),
      );
      expect(expectedPartialIndexes).toHaveLength(3);
      expect(triggers.rows.map((row) => row.name).sort()).toEqual([
        'payments_append_only',
        'payments_no_truncate',
      ]);
    });
  });

  describe('with a transaction per test', () => {
    beforeEach(async () => {
      await db.query('BEGIN');
    });

    afterEach(async () => {
      await db.query('ROLLBACK');
    });

    async function expectCheckViolation(table: string, row: Row, constraint: string) {
      await expect(rejectionOf(db, () => insertRow(db, table, row))).resolves.toEqual({
        code: SqlState.CheckViolation,
        constraint,
      });
    }

    it('accepts a valid booking in each of the 7 statuses', async () => {
      const statuses = [
        'PENDING_DEPOSIT',
        'CONFIRMED',
        'CHECKED_IN',
        'COMPLETED',
        'CANCELLED',
        'EXPIRED',
        'NO_SHOW',
      ];
      for (const [index, status] of statuses.entries()) {
        // A different day for each, so the occupying ones do not overlap.
        const day = `2030-02-0${index + 1}`;
        await insertRow(
          db,
          'bookings',
          booking({
            ...inStatus(status),
            start_at: `${day}T03:00:00.000Z`,
            end_at: `${day}T04:00:00.000Z`,
            ...(status === 'COMPLETED' ? { checked_in_at: `${day}T02:50:00.000Z` } : {}),
            ...(status === 'COMPLETED' ? { checked_out_at: `${day}T04:00:00.000Z` } : {}),
            ...(status === 'CHECKED_IN' ? { checked_in_at: `${day}T02:50:00.000Z` } : {}),
          }),
        );
      }
      const count = await db.query<{ n: string }>('SELECT count(*) AS n FROM bookings');
      expect(count.rows[0]?.n).toBe('7');
    });

    describe('T-DB-01: CHECK constraints on bookings', () => {
      it.each<[string, () => Row, string]>([
        ['end not after start', () => ({ end_at: START }), 'bookings_time_range_check'],
        [
          'start off the 30-minute grid',
          () => ({ start_at: '2030-01-07T03:15:00.000Z' }),
          'bookings_time_step_check',
        ],
        [
          'start 0.4 s after the grid (fractional seconds)',
          () => ({ start_at: '2030-01-07T03:00:00.400Z' }),
          'bookings_time_step_check',
        ],
        [
          'malformed contact phone',
          () => ({ contact_phone: '123' }),
          'bookings_contact_phone_format_check',
        ],
        [
          'online booking without customer',
          () => ({ customer_id: null }),
          'bookings_online_customer_check',
        ],
        [
          'total of zero',
          () => ({ total_amount: 0, deposit_amount: 0, paid_amount: 0 }),
          'bookings_total_amount_check',
        ],
        [
          'deposit above total',
          () => ({ deposit_amount: 120_000 }),
          'bookings_deposit_amount_check',
        ],
        ['paid above total', () => ({ paid_amount: 120_000 }), 'bookings_paid_amount_check'],
        ['negative paid amount', () => ({ paid_amount: -1_000 }), 'bookings_paid_amount_check'],
        [
          'COMPLETED but not fully paid',
          () => ({ ...inStatus('COMPLETED'), paid_amount: 30_000 }),
          'bookings_completed_paid_check',
        ],
        ['refund above 100%', () => ({ refund_percent: 101 }), 'bookings_refund_percent_check'],
        [
          'cancel deadline after start',
          () => ({ cancel_deadline_at: '2030-01-07T03:30:00.000Z' }),
          'bookings_cancel_deadline_check',
        ],
        [
          'PENDING_DEPOSIT without a hold',
          () => ({ ...inStatus('PENDING_DEPOSIT'), hold_expires_at: null }),
          'bookings_pending_hold_check',
        ],
        ['hold on a counter booking', () => ({ source: 'COUNTER' }), 'bookings_hold_source_check'],
        [
          'hold ending after the start',
          () => ({ hold_expires_at: '2030-01-07T03:30:00.000Z' }),
          'bookings_hold_before_start_check',
        ],
        [
          'CHECKED_IN without check-in time',
          () => ({ ...inStatus('CHECKED_IN'), checked_in_at: null }),
          'bookings_checked_in_at_check',
        ],
        [
          'check-in time on a CONFIRMED booking',
          () => ({ checked_in_at: '2030-01-07T02:50:00.000Z' }),
          'bookings_checked_in_at_check',
        ],
        [
          'COMPLETED without check-out time',
          () => ({ ...inStatus('COMPLETED'), checked_out_at: null }),
          'bookings_checked_out_at_check',
        ],
        [
          'check-out before check-in',
          () => ({ ...inStatus('COMPLETED'), checked_out_at: '2030-01-07T02:40:00.000Z' }),
          'bookings_checked_out_at_check',
        ],
        [
          'CANCELLED without a reason category',
          () => ({ ...inStatus('CANCELLED'), cancel_category: null }),
          'bookings_cancellation_check',
        ],
        [
          'CANCELLED without who cancelled',
          () => ({ ...inStatus('CANCELLED'), cancelled_by: null }),
          'bookings_cancellation_check',
        ],
        [
          'cancellation time on a CONFIRMED booking',
          () => ({ cancelled_at: '2030-01-02T00:00:00.000Z' }),
          'bookings_cancellation_check',
        ],
        [
          'category OTHER without a note',
          () => ({ ...inStatus('CANCELLED'), cancel_category: 'OTHER' }),
          'bookings_cancel_note_check',
        ],
      ])('rejects %s', async (_case, overrides, constraint) => {
        await expectCheckViolation('bookings', booking(overrides()), constraint);
      });

      it('accepts category OTHER with a note', async () => {
        await expect(
          insertRow(
            db,
            'bookings',
            booking({ ...inStatus('CANCELLED'), cancel_category: 'OTHER', cancel_note: 'Mưa' }),
          ),
        ).resolves.toEqual(expect.objectContaining({ status: 'CANCELLED' }));
      });
    });

    describe('T-DB-01: CHECK constraints on the other tables', () => {
      it.each<[string, Row, string]>([
        ['an upper-case email', { email: 'Upper@Schema.test' }, 'users_email_lowercase_check'],
        ['a phone not in 0xxxxxxxxx form', { phone: '9033333333' }, 'users_phone_format_check'],
        ['a negative token version', { token_version: -1 }, 'users_token_version_check'],
      ])('users: rejects %s', async (_case, overrides, constraint) => {
        await expectCheckViolation(
          'users',
          {
            email: 'new@schema.test',
            phone: '0933333333',
            password_hash: 'x',
            full_name: 'New',
            ...overrides,
          },
          constraint,
        );
      });

      it('users: rejects a second account with the same email or phone', async () => {
        const row = { password_hash: 'x', full_name: 'Copy' };
        await expect(
          rejectionOf(db, () =>
            insertRow(db, 'users', { ...row, email: 'customer@schema.test', phone: '0944444444' }),
          ),
        ).resolves.toEqual({ code: SqlState.UniqueViolation, constraint: 'users_email_key' });
        await expect(
          rejectionOf(db, () =>
            insertRow(db, 'users', { ...row, email: 'other@schema.test', phone: '0911111111' }),
          ),
        ).resolves.toEqual({ code: SqlState.UniqueViolation, constraint: 'users_phone_key' });
      });

      it.each<[string, Row, string]>([
        [
          'a hash that is not 64 hex digits',
          { token_hash: 'abc' },
          'refresh_tokens_token_hash_format_check',
        ],
        [
          'a revocation time without reason',
          { revoked_at: '2030-01-02T00:00:00.000Z' },
          'refresh_tokens_revoked_together_check',
        ],
        [
          'a token replaced by itself',
          {
            id: '00000000-0000-4000-8000-0000000000aa',
            replaced_by_id: '00000000-0000-4000-8000-0000000000aa',
          },
          'refresh_tokens_not_self_replaced_check',
        ],
      ])('refresh_tokens: rejects %s', async (_case, overrides, constraint) => {
        await expectCheckViolation(
          'refresh_tokens',
          {
            user_id: ids.customer,
            token_hash: 'a'.repeat(64),
            family_id: '00000000-0000-4000-8000-000000000001',
            expires_at: '2030-02-01T00:00:00.000Z',
            ...overrides,
          },
          constraint,
        );
      });

      it.each<[string, Row, string]>([
        ['a second settings row', { id: 2 }, 'facility_settings_single_row_check'],
        ['another time zone', { timezone: 'UTC' }, 'facility_settings_timezone_check'],
        [
          'opening hours off the grid',
          { open_minute: 315 },
          'facility_settings_opening_hours_check',
        ],
        ['closing before opening', { close_minute: 240 }, 'facility_settings_opening_hours_check'],
        [
          'a duration range upside down',
          { min_duration_minutes: 240 },
          'facility_settings_duration_check',
        ],
        ['a deposit below 10%', { deposit_percent: 5 }, 'facility_settings_deposit_percent_check'],
        [
          'a hold longer than 30 minutes',
          { hold_minutes: 45 },
          'facility_settings_hold_minutes_check',
        ],
        ['a lead time over a day', { min_lead_minutes: 1_441 }, 'facility_settings_min_lead_check'],
        [
          'no advance booking at all',
          { max_advance_days: 0 },
          'facility_settings_max_advance_check',
        ],
        [
          'more than 5 holds',
          { max_pending_per_customer: 6 },
          'facility_settings_max_pending_check',
        ],
        [
          'a cut-off over a week',
          { cancel_cutoff_hours: 169 },
          'facility_settings_cancel_cutoff_check',
        ],
        [
          'check-in an hour early',
          { early_check_in_minutes: 61 },
          'facility_settings_early_check_in_check',
        ],
        [
          'a no-show grace over an hour',
          { no_show_grace_minutes: 61 },
          'facility_settings_no_show_grace_check',
        ],
      ])('facility_settings: rejects %s', async (_case, overrides, constraint) => {
        await expectCheckViolation('facility_settings', facilitySettings(overrides), constraint);
      });

      it('courts: rejects a negative sort order', async () => {
        await expectCheckViolation(
          'courts',
          { code: 'NEG', name: 'Neg', sort_order: -1 },
          'courts_sort_order_check',
        );
      });

      it.each<[string, Row, string]>([
        [
          'a price that is not a multiple of 1,000',
          { price_per_hour: 1_500 },
          'price_rules_price_check',
        ],
        ['a price of zero', { price_per_hour: 0 }, 'price_rules_price_check'],
        ['a band past midnight', { end_minute: 1_450 }, 'price_rules_time_range_check'],
        ['a band off the grid', { start_minute: 15 }, 'price_rules_time_range_check'],
      ])('price_rules: rejects %s', async (_case, overrides, constraint) => {
        await expectCheckViolation(
          'price_rules',
          {
            day_type: 'WEEKDAY',
            start_minute: 0,
            end_minute: 960,
            price_per_hour: 60_000,
            ...overrides,
          },
          constraint,
        );
      });

      it.each<[string, Row, string]>([
        [
          'a range off the grid',
          { start_at: '2030-01-07T03:10:00.000Z' },
          'court_maintenances_time_step_check',
        ],
        ['an empty range', { end_at: START }, 'court_maintenances_time_range_check'],
      ])('court_maintenances: rejects %s', async (_case, overrides, constraint) => {
        await expectCheckViolation(
          'court_maintenances',
          {
            court_id: ids.courtA,
            start_at: START,
            end_at: END,
            reason: 'Thay lưới',
            created_by: ids.staff,
            ...overrides,
          },
          constraint,
        );
      });

      it.each<[string, Row, string]>([
        [
          'a system change with a user',
          { actor_type: 'SYSTEM' },
          'booking_status_histories_actor_check',
        ],
        [
          'a user change without the user',
          { changed_by: null },
          'booking_status_histories_actor_check',
        ],
        [
          'a change to the same status',
          { from_status: 'CONFIRMED', to_status: 'CONFIRMED' },
          'booking_status_histories_transition_check',
        ],
        [
          'a free-text reason code',
          { reason_code: 'paid online' },
          'booking_status_histories_reason_code_check',
        ],
      ])('booking_status_histories: rejects %s', async (_case, overrides, constraint) => {
        const target = await insertRow(db, 'bookings', booking());
        await expectCheckViolation(
          'booking_status_histories',
          {
            booking_id: target.id,
            from_status: 'PENDING_DEPOSIT',
            to_status: 'CONFIRMED',
            actor_type: 'USER',
            changed_by: ids.customer,
            reason_code: 'DEPOSIT_PAID',
            ...overrides,
          },
          constraint,
        );
      });

      it.each<[string, Row, string]>([
        [
          'a hash that is not 64 hex digits',
          { request_hash: 'x' },
          'idempotency_keys_request_hash_format_check',
        ],
        ['a status without a body', { response_status: 201 }, 'idempotency_keys_response_check'],
        [
          'a stored error response',
          { response_status: 500, response_body: '{}' },
          'idempotency_keys_response_check',
        ],
        [
          'an expiry not after creation',
          { expires_at: '2030-01-01T00:00:00.000Z' },
          'idempotency_keys_expiry_check',
        ],
      ])('idempotency_keys: rejects %s', async (_case, overrides, constraint) => {
        await expectCheckViolation(
          'idempotency_keys',
          {
            user_id: ids.customer,
            key: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
            request_hash: 'b'.repeat(64),
            created_at: '2030-01-01T00:00:00.000Z',
            expires_at: '2030-01-02T00:00:00.000Z',
            ...overrides,
          },
          constraint,
        );
      });
    });

    describe('M2-DB-001: required text is never blank', () => {
      /** Blank values: empty, and whitespace only (ASCII and Unicode spaces). */
      const BLANKS: [string, string][] = [
        ['an empty string', ''],
        ['spaces only', '   '],
        ['tabs and line breaks', '\t\r\n'],
        ['no-break and ideographic spaces', '\u00a0\u3000'],
      ];

      it.each(BLANKS)(
        'rejects a cancellation of category OTHER with %s as note',
        async (_case, note) => {
          await expectCheckViolation(
            'bookings',
            booking({ ...inStatus('CANCELLED'), cancel_category: 'OTHER', cancel_note: note }),
            'bookings_cancel_note_check',
          );
        },
      );

      it('keeps rejecting a cancellation of category OTHER without note', async () => {
        await expectCheckViolation(
          'bookings',
          booking({ ...inStatus('CANCELLED'), cancel_category: 'OTHER', cancel_note: null }),
          'bookings_cancel_note_check',
        );
      });

      it('accepts a note with text, as written (surrounding spaces included)', async () => {
        const row = await insertRow(
          db,
          'bookings',
          booking({
            ...inStatus('CANCELLED'),
            cancel_category: 'OTHER',
            cancel_note: '  Mưa lớn ',
          }),
        );

        expect(row.cancel_note).toBe('  Mưa lớn ');
      });

      it.each(BLANKS)('rejects a correction refund with %s as reason', async (_case, reason) => {
        const target = await insertRow(db, 'bookings', booking());
        const original = await insertRow(db, 'payments', {
          booking_id: target.id,
          kind: 'COLLECTION',
          method: 'CASH',
          amount: 30_000,
        });

        await expectCheckViolation(
          'payments',
          {
            booking_id: target.id,
            kind: 'CORRECTION_REFUND',
            method: 'CASH',
            amount: 30_000,
            reverses_payment_id: original.id,
            reason,
          },
          'payments_correction_reason_check',
        );
      });

      it('accepts a correction refund with a reason', async () => {
        const target = await insertRow(db, 'bookings', booking());
        const original = await insertRow(db, 'payments', {
          booking_id: target.id,
          kind: 'COLLECTION',
          method: 'CASH',
          amount: 30_000,
        });

        await expect(
          insertRow(db, 'payments', {
            booking_id: target.id,
            kind: 'CORRECTION_REFUND',
            method: 'CASH',
            amount: 30_000,
            reverses_payment_id: original.id,
            reason: 'Ghi nhầm phương thức',
          }),
        ).resolves.toEqual(expect.objectContaining({ kind: 'CORRECTION_REFUND' }));
      });

      /** A valid row of each table that has required text columns. */
      const validRows: Record<string, () => Row> = {
        users: () => ({
          email: 'blank@schema.test',
          phone: '0955555555',
          password_hash: 'x',
          full_name: 'Blank',
        }),
        facility_settings: () => facilitySettings(),
        courts: () => ({ code: 'BLK', name: 'Blank', sort_order: 9 }),
        court_maintenances: () => ({
          court_id: ids.courtA,
          start_at: START,
          end_at: END,
          reason: 'Thay lưới',
          created_by: ids.staff,
        }),
        holidays: () => ({ date: '2030-05-01', name: 'Lễ' }),
        bookings: () => booking(),
        idempotency_keys: () => ({
          user_id: ids.customer,
          key: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
          request_hash: 'b'.repeat(64),
          created_at: '2030-01-01T00:00:00.000Z',
          expires_at: '2030-01-02T00:00:00.000Z',
        }),
      };

      const REQUIRED_TEXT_COLUMNS: [string, string][] = [
        ['users', 'email'],
        ['users', 'password_hash'],
        ['users', 'full_name'],
        ['facility_settings', 'name'],
        ['facility_settings', 'address'],
        ['facility_settings', 'phone'],
        ['courts', 'code'],
        ['courts', 'name'],
        ['court_maintenances', 'reason'],
        ['holidays', 'name'],
        ['bookings', 'code'],
        ['bookings', 'contact_name'],
        ['idempotency_keys', 'key'],
      ];

      it.each(
        REQUIRED_TEXT_COLUMNS.flatMap(([table, column]) => [
          [table, column, ''],
          [table, column, ' \t '],
        ]),
      )('rejects %s.%s = %j', async (table, column, blank) => {
        const row = validRows[table]?.() ?? {};

        await expectCheckViolation(
          table,
          { ...row, [column]: blank },
          `${table}_${column}_not_blank_check`,
        );
      });

      it('accepts each of those rows with its valid text', async () => {
        for (const table of Object.keys(validRows)) {
          await expect(insertRow(db, table, validRows[table]?.() ?? {})).resolves.toBeDefined();
        }
      });

      it('treats as blank exactly the characters JavaScript trim() removes', async () => {
        // Every code point of the Basic Multilingual Plane (surrogates excepted) is checked once.
        const whitespace: number[] = [];
        for (let code = 1; code <= 0xffff; code += 1) {
          if ((code < 0xd800 || code > 0xdfff) && String.fromCharCode(code).trim() === '') {
            whitespace.push(code);
          }
        }
        const mismatches = await db.query<{ code: number }>(
          `SELECT code FROM generate_series(1, 65535) AS code
            WHERE code NOT BETWEEN 55296 AND 57343
              AND is_not_blank(chr(code)) = (code = ANY($1::int[]))`,
          [whitespace],
        );
        const samples = await db.query<Row>(
          `SELECT is_not_blank(NULL) AS "null", is_not_blank('  a  ') AS "padded",
                  is_not_blank(chr(128512)) AS "emoji", is_not_blank(chr(8203)) AS "zeroWidth"`,
        );

        expect(whitespace).toHaveLength(25);
        expect(mismatches.rows).toEqual([]);
        // A zero-width space is not whitespace for trim() either, so both treat it as text.
        expect(samples.rows).toEqual([{ null: false, padded: true, emoji: true, zeroWidth: true }]);
      });
    });

    describe('payments: an append-only ledger', () => {
      async function payment(bookingId: unknown, overrides: Row = {}): Promise<Row> {
        return insertRow(db, 'payments', {
          booking_id: bookingId,
          kind: 'DEPOSIT',
          method: 'SIMULATED_ONLINE',
          amount: 30_000,
          ...overrides,
        });
      }

      it.each<[string, Row, string]>([
        ['an amount of zero', { amount: 0 }, 'payments_amount_check'],
        [
          'a correction without the payment it corrects',
          { kind: 'CORRECTION_REFUND', reason: 'Nhầm' },
          'payments_correction_target_check',
        ],
      ])('rejects %s', async (_case, overrides, constraint) => {
        const target = await insertRow(db, 'bookings', booking());
        await expectCheckViolation(
          'payments',
          { booking_id: target.id, kind: 'DEPOSIT', method: 'CASH', amount: 30_000, ...overrides },
          constraint,
        );
      });

      it('rejects a correction that reverses itself', async () => {
        const target = await insertRow(db, 'bookings', booking());
        const id = '00000000-0000-4000-8000-0000000000bb';

        await expectCheckViolation(
          'payments',
          {
            id,
            booking_id: target.id,
            kind: 'CORRECTION_REFUND',
            method: 'CASH',
            amount: 1_000,
            reverses_payment_id: id,
            reason: 'Nhầm',
          },
          'payments_not_self_reversing_check',
        );
      });

      it('rejects a correction without reason and a deposit that points to another payment', async () => {
        const target = await insertRow(db, 'bookings', booking());
        const original = await payment(target.id, { kind: 'COLLECTION', method: 'CASH' });

        await expectCheckViolation(
          'payments',
          {
            booking_id: target.id,
            kind: 'CORRECTION_REFUND',
            method: 'CASH',
            amount: 30_000,
            reverses_payment_id: original.id,
          },
          'payments_correction_reason_check',
        );
        await expectCheckViolation(
          'payments',
          {
            booking_id: target.id,
            kind: 'DEPOSIT',
            method: 'CASH',
            amount: 30_000,
            reverses_payment_id: original.id,
          },
          'payments_correction_target_check',
        );
      });

      it('rejects UPDATE, DELETE and TRUNCATE (23001)', async () => {
        const target = await insertRow(db, 'bookings', booking());
        const row = await payment(target.id);

        for (const statement of [
          'UPDATE payments SET amount = 1000 WHERE id = $1',
          'DELETE FROM payments WHERE id = $1',
        ]) {
          await expect(rejectionOf(db, () => db.query(statement, [row.id]))).resolves.toEqual({
            code: SqlState.RestrictViolation,
            constraint: undefined,
          });
        }
        await expect(rejectionOf(db, () => db.query('TRUNCATE payments'))).resolves.toEqual({
          code: SqlState.RestrictViolation,
          constraint: undefined,
        });
        const left = await db.query('SELECT amount FROM payments WHERE id = $1', [row.id]);
        expect(left.rows).toEqual([{ amount: 30_000 }]);
      });

      it('keeps a booking that has payments from being deleted', async () => {
        const target = await insertRow(db, 'bookings', booking());
        await payment(target.id);

        await expect(
          rejectionOf(db, () => db.query('DELETE FROM bookings WHERE id = $1', [target.id])),
        ).resolves.toEqual({
          code: SqlState.ForeignKeyViolation,
          constraint: 'payments_booking_id_fkey',
        });
      });
    });

    describe('exclusion constraints', () => {
      async function expectOverlapRejected(table: string, row: Row, constraint: string) {
        await expect(rejectionOf(db, () => insertRow(db, table, row))).resolves.toEqual({
          code: SqlState.ExclusionViolation,
          constraint,
        });
      }

      it.each(['PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_IN'])(
        'T-BK-04: rejects a booking overlapping a %s booking on the same court',
        async (status) => {
          await insertRow(db, 'bookings', booking(inStatus(status)));

          await expectOverlapRejected(
            'bookings',
            booking({ start_at: '2030-01-07T03:30:00.000Z', end_at: '2030-01-07T04:30:00.000Z' }),
            'bookings_no_overlap',
          );
        },
      );

      it.each(['COMPLETED', 'CANCELLED', 'EXPIRED', 'NO_SHOW'])(
        'T-BK-04: lets a %s booking free its time',
        async (status) => {
          await insertRow(db, 'bookings', booking(inStatus(status)));

          await expect(insertRow(db, 'bookings', booking())).resolves.toEqual(
            expect.objectContaining({ status: 'CONFIRMED' }),
          );
        },
      );

      it('T-BK-04: accepts back-to-back bookings and the same time on another court', async () => {
        await insertRow(db, 'bookings', booking());

        await insertRow(
          db,
          'bookings',
          booking({ start_at: END, end_at: '2030-01-07T05:00:00.000Z' }),
        );
        await insertRow(
          db,
          'bookings',
          booking({ start_at: '2030-01-07T02:00:00.000Z', end_at: START }),
        );
        await insertRow(db, 'bookings', booking({ court_id: ids.courtB }));
        const count = await db.query<{ n: string }>('SELECT count(*) AS n FROM bookings');
        expect(count.rows[0]?.n).toBe('4');
      });

      it('T-BK-04: also applies when an UPDATE brings a cancelled booking back', async () => {
        const cancelled = await insertRow(db, 'bookings', booking(inStatus('CANCELLED')));
        await insertRow(db, 'bookings', booking());

        await expect(
          rejectionOf(db, () =>
            db.query(
              `UPDATE bookings SET status = 'CONFIRMED', cancelled_at = NULL,
                      cancel_category = NULL, cancelled_by = NULL
                WHERE id = $1`,
              [cancelled.id],
            ),
          ),
        ).resolves.toEqual({
          code: SqlState.ExclusionViolation,
          constraint: 'bookings_no_overlap',
        });
      });

      it('keeps active maintenance windows of one court apart', async () => {
        const window = {
          court_id: ids.courtA,
          start_at: START,
          end_at: '2030-01-07T05:00:00.000Z',
          reason: 'Thay lưới',
          created_by: ids.staff,
        };
        await insertRow(db, 'court_maintenances', window);

        await expectOverlapRejected(
          'court_maintenances',
          { ...window, start_at: END, end_at: '2030-01-07T06:00:00.000Z' },
          'court_maintenances_no_overlap',
        );
        // A cancelled window and another court do not conflict.
        await insertRow(db, 'court_maintenances', {
          ...window,
          cancelled_at: '2030-01-02T00:00:00.000Z',
        });
        await insertRow(db, 'court_maintenances', { ...window, court_id: ids.courtB });
      });

      it('keeps the price bands of one day type apart', async () => {
        const band = {
          day_type: 'WEEKDAY',
          start_minute: 0,
          end_minute: 960,
          price_per_hour: 60_000,
        };
        await insertRow(db, 'price_rules', band);

        await expectOverlapRejected(
          'price_rules',
          { ...band, start_minute: 900, end_minute: 1_440 },
          'price_rules_no_overlap',
        );
        // Adjacent bands, and the same band for another day type, are fine.
        await insertRow(db, 'price_rules', { ...band, start_minute: 960, end_minute: 1_440 });
        await insertRow(db, 'price_rules', { ...band, day_type: 'WEEKEND' });
      });
    });
  });

  describe('T-BK-04: two transactions booking the same slot at the same time', () => {
    /** Waits until PostgreSQL reports that the backend `pid` is blocked on a lock. */
    async function waitUntilBlocked(pid: number): Promise<void> {
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const result = await db.query<{ wait: string | null }>(
          'SELECT wait_event_type AS wait FROM pg_stat_activity WHERE pid = $1',
          [pid],
        );
        if (result.rows[0]?.wait === 'Lock') {
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error('The second transaction never waited for the first one');
    }

    async function race(firstOutcome: 'COMMIT' | 'ROLLBACK', day: string): Promise<unknown> {
      const first = await schema.connect();
      const second = await schema.connect();
      try {
        const slot = {
          court_id: ids.courtRace,
          start_at: `${day}T03:00:00.000Z`,
          end_at: `${day}T04:00:00.000Z`,
          cancel_deadline_at: `${day}T00:00:00.000Z`,
        };
        const secondPid = (await second.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
          .rows[0]?.pid;

        await first.query('BEGIN');
        await second.query('BEGIN');
        await insertRow(first, 'bookings', booking(slot));
        // The second insert has to wait: the first booking is not committed yet.
        const secondInsert = insertRow(second, 'bookings', booking(slot)).then(
          (row) => row,
          (error: unknown) => error,
        );
        await waitUntilBlocked(secondPid ?? -1);
        await first.query(firstOutcome);

        const outcome = await secondInsert;
        await second.query(outcome instanceof Error ? 'ROLLBACK' : 'COMMIT');
        return outcome;
      } finally {
        await first.end();
        await second.end();
      }
    }

    it('rejects the second one with 23P01 once the first commits', async () => {
      const outcome = await race('COMMIT', '2030-03-04');

      expect(outcome).toEqual(
        expect.objectContaining({
          code: SqlState.ExclusionViolation,
          constraint: 'bookings_no_overlap',
        }),
      );
      const rows = await db.query(
        "SELECT 1 FROM bookings WHERE court_id = $1 AND start_at = '2030-03-04T03:00:00Z'",
        [ids.courtRace],
      );
      expect(rows.rowCount).toBe(1);
    });

    it('lets the second one through when the first rolls back', async () => {
      const outcome = await race('ROLLBACK', '2030-03-05');

      expect(outcome).toEqual(expect.objectContaining({ status: 'CONFIRMED' }));
    });
  });
});
