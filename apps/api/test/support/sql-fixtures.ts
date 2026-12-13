import { DatabaseError, type Client } from 'pg';

/**
 * Small helpers for tests that talk to PostgreSQL in plain SQL (node-postgres), so a test shows
 * exactly the statement the database accepts or rejects, with its SQLSTATE and constraint name.
 */

export type Row = Record<string, unknown>;

/** INSERT … RETURNING *. Column names come from the test code, never from user input. */
export async function insertRow(db: Client, table: string, row: Row): Promise<Row> {
  const columns = Object.keys(row);
  const placeholders = columns.map((_, index) => `$${index + 1}`);
  const result = await db.query<Row>(
    `INSERT INTO "${table}" (${columns.map((column) => `"${column}"`).join(', ')}) ` +
      `VALUES (${placeholders.join(', ')}) RETURNING *`,
    Object.values(row),
  );
  const inserted = result.rows[0];
  if (inserted === undefined) {
    throw new Error(`INSERT into ${table} returned no row`);
  }
  return inserted;
}

export interface Rejection {
  code: string | undefined;
  constraint: string | undefined;
}

/**
 * Runs `statement` inside a savepoint and returns how PostgreSQL rejected it. The savepoint keeps
 * the surrounding test transaction usable after the error. Fails when the statement succeeds.
 */
export async function rejectionOf(
  db: Client,
  statement: () => Promise<unknown>,
): Promise<Rejection> {
  await db.query('SAVEPOINT expect_rejection');
  try {
    await statement();
  } catch (error) {
    await db.query('ROLLBACK TO SAVEPOINT expect_rejection');
    if (error instanceof DatabaseError) {
      return { code: error.code, constraint: error.constraint };
    }
    throw error;
  }
  await db.query('RELEASE SAVEPOINT expect_rejection');
  throw new Error('Expected PostgreSQL to reject the statement, but it succeeded');
}

/** SQLSTATE codes checked by the tests. */
export const SqlState = {
  CheckViolation: '23514',
  ExclusionViolation: '23P01',
  UniqueViolation: '23505',
  ForeignKeyViolation: '23503',
  /** Raised by the append-only trigger on payments. */
  RestrictViolation: '23001',
} as const;
