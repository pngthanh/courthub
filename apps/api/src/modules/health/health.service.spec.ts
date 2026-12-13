import { Logger } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import type { PrismaService } from '../../prisma/prisma.service';
import { DATABASE_CHECK_TIMEOUT_MS, HealthService, STALE_HEALTH_QUERY_MS } from './health.service';

/** A query result that stays pending until `settle` is called. */
function controllable(): { promise: Promise<unknown[]>; succeed: () => void; fail: () => void } {
  let succeed: () => void = () => undefined;
  let fail: () => void = () => undefined;
  const promise = new Promise<unknown[]>((resolve, reject) => {
    succeed = () => {
      resolve([]);
    };
    fail = () => {
      reject(new Error('Connection terminated unexpectedly'));
    };
  });
  return { promise, succeed, fail };
}

/** Starts one health check and lets fake time run until it has answered. */
async function checkAt(service: HealthService): Promise<unknown> {
  const result = service.check().catch((caught: unknown) => caught);
  await jest.advanceTimersByTimeAsync(DATABASE_CHECK_TIMEOUT_MS);
  return result;
}

function createService(queryRaw: jest.Mock): HealthService {
  const prisma = { $queryRaw: queryRaw } as unknown as PrismaService;
  return new HealthService(prisma);
}

describe('HealthService', () => {
  beforeEach(() => {
    // The failing checks log on purpose; keep the test output clean.
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('reports ok with the database latency when the query succeeds', async () => {
    const service = createService(jest.fn().mockResolvedValue([{ '?column?': 1 }]));

    const report = await service.check();

    expect(report.status).toBe('ok');
    expect(report.checks.database.status).toBe('up');
    expect(report.checks.database.latencyMs).toEqual(expect.any(Number));
    expect(Number.isNaN(Date.parse(report.timestamp))).toBe(false);
  });

  it('throws 503 SERVICE_UNAVAILABLE with the failing check when the query fails', async () => {
    const service = createService(jest.fn().mockRejectedValue(new Error('ECONNREFUSED')));

    const error: unknown = await service.check().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppException);
    expect(error).toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      details: { checks: { database: { status: 'down' } } },
    });
    expect((error as AppException).getStatus()).toBe(503);
  });

  it('runs one database query for checks that arrive while it is in progress', async () => {
    let finish: () => void = () => undefined;
    const pending = new Promise<unknown[]>((resolve) => {
      finish = () => {
        resolve([]);
      };
    });
    const queryRaw = jest.fn().mockReturnValue(pending);
    const service = createService(queryRaw);

    const checks = [service.check(), service.check(), service.check()];
    finish();

    await expect(Promise.all(checks)).resolves.toHaveLength(3);
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('keeps at most one query open while the database hangs, then starts a fresh one', async () => {
    jest.useFakeTimers();
    let release: () => void = () => undefined;
    const hanging = new Promise<unknown[]>((resolve) => {
      release = () => {
        resolve([]);
      };
    });
    const queryRaw = jest.fn().mockReturnValueOnce(hanging).mockResolvedValue([]);
    const service = createService(queryRaw);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = service.check().catch((caught: unknown) => caught);
      await jest.advanceTimersByTimeAsync(DATABASE_CHECK_TIMEOUT_MS);
      await expect(result).resolves.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    }
    expect(queryRaw).toHaveBeenCalledTimes(1);

    release();
    await jest.advanceTimersByTimeAsync(0);
    await expect(service.check()).resolves.toMatchObject({ status: 'ok' });
    expect(queryRaw).toHaveBeenCalledTimes(2);
  });

  it('replaces a query that has hung for the stale limit, so health recovers', async () => {
    jest.useFakeTimers();
    const lost = controllable();
    const queryRaw = jest.fn().mockReturnValueOnce(lost.promise).mockResolvedValue([]);
    const service = createService(queryRaw);

    await expect(checkAt(service)).resolves.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    await jest.advanceTimersByTimeAsync(STALE_HEALTH_QUERY_MS - 2 * DATABASE_CHECK_TIMEOUT_MS);
    // Still younger than the limit: joined, no new query.
    await expect(checkAt(service)).resolves.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(queryRaw).toHaveBeenCalledTimes(1);

    // Now older than the limit: given up, and a new query answers.
    await expect(checkAt(service)).resolves.toMatchObject({ status: 'ok' });
    expect(queryRaw).toHaveBeenCalledTimes(2);
  });

  it('never holds more than two connections while queries keep hanging', async () => {
    jest.useFakeTimers();
    const queryRaw = jest.fn(() => new Promise<unknown[]>(() => undefined));
    const service = createService(queryRaw);

    // One check every second for two minutes.
    for (let second = 0; second < 120; second += 1) {
      void service.check().catch(() => undefined);
      await jest.advanceTimersByTimeAsync(1_000);
    }

    expect(queryRaw).toHaveBeenCalledTimes(2);
  });

  it('can replace again once a given-up query has settled', async () => {
    jest.useFakeTimers();
    const first = controllable();
    const second = controllable();
    const queryRaw = jest
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
      .mockResolvedValue([]);
    const service = createService(queryRaw);

    await checkAt(service);
    await jest.advanceTimersByTimeAsync(STALE_HEALTH_QUERY_MS);
    await checkAt(service); // gives up the first query, starts the second (which hangs too)
    await jest.advanceTimersByTimeAsync(STALE_HEALTH_QUERY_MS);
    await checkAt(service); // limit reached: joins the second
    expect(queryRaw).toHaveBeenCalledTimes(2);

    first.fail(); // the lost connection finally errors out and frees its slot
    await jest.advanceTimersByTimeAsync(0);
    await expect(checkAt(service)).resolves.toMatchObject({ status: 'ok' });
    expect(queryRaw).toHaveBeenCalledTimes(3);
  });

  it('does not leave an unhandled rejection when a given-up query fails later', async () => {
    jest.useFakeTimers();
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const lost = controllable();
      const queryRaw = jest.fn().mockReturnValueOnce(lost.promise).mockResolvedValue([]);
      const service = createService(queryRaw);

      await checkAt(service);
      await jest.advanceTimersByTimeAsync(STALE_HEALTH_QUERY_MS);
      await checkAt(service);
      lost.fail();
      await jest.advanceTimersByTimeAsync(0);
      jest.useRealTimers();
      await new Promise((resolve) => setImmediate(resolve));

      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('treats a hanging database as down after the timeout', async () => {
    jest.useFakeTimers();
    const service = createService(jest.fn().mockReturnValue(new Promise(() => undefined)));

    const result = service.check().catch((caught: unknown) => caught);
    await jest.advanceTimersByTimeAsync(DATABASE_CHECK_TIMEOUT_MS);

    await expect(result).resolves.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
  });
});
