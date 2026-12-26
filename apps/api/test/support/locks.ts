import type { Client } from 'pg';

/**
 * Waits until `count` backends of this database wait for a lock: the requests under test have
 * reached the row lock that the test holds in its own transaction. The e2e suites run one at a
 * time (--runInBand), so no other test's backends are counted.
 *
 * `db` is usually the connection that holds the lock, inside its transaction. PostgreSQL keeps
 * the list of backends in pg_stat_activity as of the first read in a transaction (only the wait
 * columns stay live), so a request that opens a new connection afterwards would never be seen.
 * pg_stat_clear_snapshot() before each read takes a fresh list.
 */
export async function waitForLockWaiters(db: Client, count: number): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    await db.query('SELECT pg_stat_clear_snapshot()');
    const result = await db.query<{ waiting: number }>(
      `SELECT count(*)::int AS waiting FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if ((result.rows[0]?.waiting ?? 0) >= count) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`Expected ${count} requests to wait for a lock, but they never did`);
}
