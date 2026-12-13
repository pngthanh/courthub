import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-code';
import { PrismaService } from '../../prisma/prisma.service';
import type { ComponentCheckDto, HealthResponseDto } from './dto/health-response.dto';

/**
 * How long a health request waits for the database before answering 503.
 *
 * This is a *response* timeout: it bounds how long the endpoint takes, but it cannot cancel a
 * query that is already running. Connection setup has its own limit (5 s, see PrismaService) and
 * no global query timeout is set in M1. How running health queries are limited is described at
 * pingDatabase.
 */
export const DATABASE_CHECK_TIMEOUT_MS = 2_000;

/**
 * After this long, a health query that has neither answered nor failed is treated as lost: its
 * connection most likely went silent (a network path that disappeared without a reset). This is
 * longer than connection setup (5 s) plus the response timeout, and far longer than `SELECT 1`
 * takes on a working server.
 */
export const STALE_HEALTH_QUERY_MS = 10_000;

/**
 * How many lost health queries may still hold a connection while a new one runs. With the running
 * query, health checks therefore never hold more than two pooled connections.
 */
export const MAX_ABANDONED_HEALTH_QUERIES = 1;

interface RunningHealthQuery {
  promise: Promise<void>;
  startedAt: number;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Timed out after ${timeoutMs} ms`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  /** The health query currently running, shared by every request that arrives meanwhile. */
  private running: RunningHealthQuery | undefined;

  /** Lost health queries that have not settled yet, each still holding a pooled connection. */
  private abandoned = 0;

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Returns the health report, or throws 503 SERVICE_UNAVAILABLE (with the failing checks in
   * `details`) so that monitors only need to look at the HTTP status.
   */
  async check(): Promise<HealthResponseDto> {
    const database = await this.checkDatabase();

    if (database.status !== 'up') {
      throw new AppException(
        ErrorCode.ServiceUnavailable,
        'A required dependency is unavailable',
        HttpStatus.SERVICE_UNAVAILABLE,
        { checks: { database } },
      );
    }

    return {
      status: 'ok',
      checks: { database },
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  private async checkDatabase(): Promise<ComponentCheckDto> {
    const startedAt = performance.now();
    try {
      await withTimeout(this.pingDatabase(), DATABASE_CHECK_TIMEOUT_MS);
      return { status: 'up', latencyMs: Math.round(performance.now() - startedAt) };
    } catch (error) {
      this.logger.warn({ err: error }, 'Database health check failed');
      return { status: 'down' };
    }
  }

  /**
   * Runs `SELECT 1`, or joins the health query already running.
   *
   * A query on a connection that stops answering stays pending until the connection fails, and it
   * holds a pooled connection meanwhile. Without a limit, every health request (monitors poll
   * often) would start another such query until the pool was empty and every request blocked.
   *
   * - While a query runs, new checks join it instead of starting another.
   * - A query unanswered for STALE_HEALTH_QUERY_MS is given up, and the next check starts a new one
   *   (on another connection), so a single silently lost connection does not keep health at 503
   *   after the database is reachable again.
   * - At most MAX_ABANDONED_HEALTH_QUERIES given-up queries may still be pending. Beyond that, checks
   *   keep joining the running query: health then holds at most two connections and reports 503
   *   until one of the queries settles.
   */
  private pingDatabase(): Promise<void> {
    const running = this.running;
    if (running !== undefined) {
      const stale = performance.now() - running.startedAt >= STALE_HEALTH_QUERY_MS;
      if (!stale || this.abandoned >= MAX_ABANDONED_HEALTH_QUERIES) {
        this.logger.debug('Joining the database health query already in progress');
        return running.promise;
      }
      this.abandon(running);
    }

    const query: RunningHealthQuery = {
      promise: this.prisma.$queryRaw`SELECT 1`.then(() => undefined),
      startedAt: performance.now(),
    };
    this.running = query;
    const clear = (): void => {
      if (this.running === query) {
        this.running = undefined;
      }
    };
    // Registered before any caller waits on the promise, so the slot is free when they resume.
    void query.promise.then(clear, clear);
    return query.promise;
  }

  private abandon(query: RunningHealthQuery): void {
    this.running = undefined;
    this.abandoned += 1;
    this.logger.warn(
      `Database health query unanswered for ${STALE_HEALTH_QUERY_MS} ms; starting a new one`,
    );
    const settled = (): void => {
      this.abandoned -= 1;
    };
    void query.promise.then(settled, settled);
  }
}
