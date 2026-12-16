import type { TransactionClient } from './run-in-transaction';

/**
 * The "decision time" of a transaction (section 10 of the design): read once, after every lock
 * is taken, and used for every time comparison and every timestamp the transaction writes.
 *
 * `now()` would return the start of the transaction, which can be seconds old after waiting for
 * a lock; `clock_timestamp()` is the database clock at this moment. Using the database clock
 * everywhere also keeps the API servers' clocks out of business decisions.
 */
export async function readDecisionTime(tx: TransactionClient): Promise<Date> {
  const rows = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  const now = rows[0]?.now;
  if (!(now instanceof Date)) {
    throw new Error('clock_timestamp() returned no value');
  }
  return now;
}
