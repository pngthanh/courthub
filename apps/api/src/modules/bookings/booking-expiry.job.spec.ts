import { Logger } from '@nestjs/common';
import type { AppConfigService } from '../../config/app-config.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { BookingExpiryJob, type ExpiryRunResult } from './booking-expiry.job';

/** The timer around runOnce(); what a run does is covered by test/booking-expiry.e2e-spec.ts. */

const NOTHING: ExpiryRunResult = { expiredBookings: 0, deletedKeys: 0 };

function jobWithInterval(seconds: number): BookingExpiryJob {
  const config = { bookingExpiryIntervalSeconds: seconds } as AppConfigService;
  return new BookingExpiryJob({} as PrismaService, config);
}

function deferred(): {
  promise: Promise<ExpiryRunResult>;
  resolve: (value: ExpiryRunResult) => void;
} {
  let resolve: (value: ExpiryRunResult) => void = () => undefined;
  const promise = new Promise<ExpiryRunResult>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('BookingExpiryJob timer', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not start when the interval is 0', async () => {
    const job = jobWithInterval(0);
    const run = jest.spyOn(job, 'runOnce').mockResolvedValue(NOTHING);
    job.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(3_600_000);
    expect(run).not.toHaveBeenCalled();
    await job.onApplicationShutdown();
  });

  it('runs every interval and never starts a second run while one is going', async () => {
    const job = jobWithInterval(60);
    const slow = deferred();
    const run = jest
      .spyOn(job, 'runOnce')
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(NOTHING);
    job.onApplicationBootstrap();

    await jest.advanceTimersByTimeAsync(59_999);
    expect(run).toHaveBeenCalledTimes(0);
    await jest.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    // Two more ticks while the first run is still going: skipped.
    await jest.advanceTimersByTimeAsync(120_000);
    expect(run).toHaveBeenCalledTimes(1);

    slow.resolve({ expiredBookings: 3, deletedKeys: 0 });
    await jest.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(2);
    await job.onApplicationShutdown();
  });

  it('keeps going after a failed run', async () => {
    const job = jobWithInterval(60);
    const run = jest
      .spyOn(job, 'runOnce')
      .mockRejectedValueOnce(new Error('database unavailable'))
      .mockResolvedValue(NOTHING);
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    job.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(120_000);
    expect(run).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledTimes(1);
    await job.onApplicationShutdown();
  });

  it('waits on shutdown for the run in progress and starts no other', async () => {
    const job = jobWithInterval(60);
    const slow = deferred();
    const run = jest
      .spyOn(job, 'runOnce')
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(NOTHING);
    job.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(60_000);

    let stopped = false;
    const shutdown = job.onApplicationShutdown().then(() => {
      stopped = true;
    });
    await jest.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);
    slow.resolve(NOTHING);
    await shutdown;
    expect(stopped).toBe(true);
    await jest.advanceTimersByTimeAsync(600_000);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
