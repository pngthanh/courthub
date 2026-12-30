import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';

/**
 * Stand-in for the booking module (M6) in tests: it writes a CONFIRMED counter booking following
 * the lock contract M5 documents, one step at a time, so a test can stop it while it holds a lock.
 *
 *   BEGIN
 *   SELECT … FROM facility_settings WHERE id = 1 FOR SHARE   (settings first)
 *   SELECT status FROM courts WHERE id = $1 FOR UPDATE       (then the court)
 *   check: court ACTIVE, no maintenance window overlaps, then INSERT (bookings_no_overlap last)
 *   COMMIT
 *
 * Written in M5, before the booking API existed. The M5 suites keep it because it can stop
 * between two steps; booking-concurrency.e2e-spec.ts races the real POST /bookings against the
 * same endpoints.
 */
export class ContractBookingWriter {
  private constructor(private readonly db: Client) {}

  static async begin(db: Client): Promise<ContractBookingWriter> {
    await db.query('BEGIN');
    await db.query("SET LOCAL lock_timeout = '10s'");
    await db.query('SELECT id FROM facility_settings WHERE id = 1 FOR SHARE');
    return new ContractBookingWriter(db);
  }

  /** Waits for the court row like the booking module would. */
  async lockCourt(courtId: string): Promise<void> {
    await this.db.query('SELECT id FROM courts WHERE id = $1 FOR UPDATE', [courtId]);
  }

  /**
   * Re-checks under the court lock and inserts. Returns why it refused, or 'created'. Leaves the
   * transaction open: call commit() or rollback().
   */
  async checkAndInsert(input: {
    courtId: string;
    createdById: string;
    startAt: Date;
    endAt: Date;
  }): Promise<'created' | 'court-inactive' | 'maintenance'> {
    const court = await this.db.query<{ status: string }>(
      'SELECT status FROM courts WHERE id = $1',
      [input.courtId],
    );
    if (court.rows[0]?.status !== 'ACTIVE') {
      return 'court-inactive';
    }
    const windows = await this.db.query(
      `SELECT 1 FROM court_maintenances
       WHERE court_id = $1 AND cancelled_at IS NULL AND start_at < $3 AND end_at > $2`,
      [input.courtId, input.startAt, input.endAt],
    );
    if ((windows.rowCount ?? 0) > 0) {
      return 'maintenance';
    }
    await this.db.query(
      `INSERT INTO bookings (code, court_id, contact_name, contact_phone, start_at, end_at, status,
         source, total_amount, deposit_amount, pricing_snapshot, cancel_deadline_at,
         refund_percent, created_by)
       VALUES ($1, $2, 'Khách quầy', '0911111111', $3, $4, 'CONFIRMED', 'COUNTER', 100000, 30000,
         '{"dayType":"WEEKDAY","segments":[]}', $3, 100, $5)`,
      [
        `M6${randomUUID().slice(0, 8).toUpperCase()}`,
        input.courtId,
        input.startAt,
        input.endAt,
        input.createdById,
      ],
    );
    return 'created';
  }

  commit(): Promise<unknown> {
    return this.db.query('COMMIT');
  }

  rollback(): Promise<unknown> {
    return this.db.query('ROLLBACK');
  }
}

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The first Vietnam date at least `minDaysAhead` days from today that falls on `weekday`
 * (0 = Sunday … 6 = Saturday). Tests use dates relative to today so they never go stale.
 */
export function nextVietnamDateOn(weekday: number, minDaysAhead = 2): string {
  for (let days = minDaysAhead; days < minDaysAhead + 7; days += 1) {
    const date = new Date(Date.now() + VIETNAM_OFFSET_MS + days * DAY_MS)
      .toISOString()
      .slice(0, 10);
    if (new Date(`${date}T00:00:00.000Z`).getUTCDay() === weekday) {
      return date;
    }
  }
  throw new Error('unreachable');
}
