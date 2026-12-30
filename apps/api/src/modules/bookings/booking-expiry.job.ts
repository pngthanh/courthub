import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { readDecisionTime } from '../../common/database/decision-time';
import { runInTransaction } from '../../common/database/run-in-transaction';
import { deleteExpiredKeys } from '../../common/idempotency/idempotency-keys';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';
import { expireHolds } from './hold-expiry';

export interface ExpiryRunOptions {
  /** Rows per transaction. */
  batchSize?: number;
  /** Transactions per run at most, so one run never takes the database for long. */
  maxBatches?: number;
}

export interface ExpiryRunResult {
  expiredBookings: number;
  deletedKeys: number;
}

const DEFAULTS: Required<ExpiryRunOptions> = { batchSize: 100, maxBatches: 20 };

/**
 * Background job of the booking engine, in the API process (no extra infrastructure):
 * - PENDING_DEPOSIT bookings whose hold ran out become EXPIRED (history HOLD_EXPIRED, SYSTEM);
 * - idempotency keys past their TTL are deleted.
 *
 * Safe to repeat and to run in several API instances at once: each batch is one short
 * transaction that skips the rows another one holds (FOR UPDATE SKIP LOCKED) and re-checks the
 * status in the UPDATE. Nothing depends on it running on time: a booking expires the holds of
 * its own slot itself, and availability and the pending limit ignore ended holds. A run in
 * progress is awaited on shutdown; a run interrupted by a crash has committed whole batches only.
 */
@Injectable()
export class BookingExpiryJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(BookingExpiryJob.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
  ) {}

  onApplicationBootstrap(): void {
    const seconds = this.config.bookingExpiryIntervalSeconds;
    if (seconds === 0) {
      this.logger.log('Booking expiry job disabled (BOOKING_EXPIRY_INTERVAL_SECONDS=0)');
      return;
    }
    this.timer = setInterval(() => {
      this.tick();
    }, seconds * 1000);
    // The timer alone must not keep the process alive.
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    await this.running;
  }

  /** Starts a run unless one is still going (a slow run is never doubled in this process). */
  private tick(): void {
    if (this.running !== undefined || this.stopping) {
      return;
    }
    this.running = this.runOnce()
      .then((result) => {
        if (result.expiredBookings > 0 || result.deletedKeys > 0) {
          this.logger.log(result, 'Booking expiry job run');
        }
      })
      .catch((error: unknown) => {
        // The next tick tries again; nothing was half-written (each batch is a transaction).
        this.logger.error({ err: error }, 'Booking expiry job failed');
      })
      .finally(() => {
        this.running = undefined;
      });
  }

  async runOnce(options: ExpiryRunOptions = {}): Promise<ExpiryRunResult> {
    const { batchSize, maxBatches } = { ...DEFAULTS, ...options };
    const result: ExpiryRunResult = { expiredBookings: 0, deletedKeys: 0 };

    for (let batch = 0; batch < maxBatches && !this.stopping; batch += 1) {
      const expired = await runInTransaction(this.prisma, async (tx) =>
        expireHolds(tx, await readDecisionTime(tx), { kind: 'batch', limit: batchSize }),
      );
      result.expiredBookings += expired.length;
      if (expired.length < batchSize) {
        break;
      }
    }
    for (let batch = 0; batch < maxBatches && !this.stopping; batch += 1) {
      const deleted = await runInTransaction(this.prisma, (tx) => deleteExpiredKeys(tx, batchSize));
      result.deletedKeys += deleted;
      if (deleted < batchSize) {
        break;
      }
    }
    return result;
  }
}
