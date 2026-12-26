import { Logger } from '@nestjs/common';

/** Runs `work` and returns the messages that services logged at level "log" meanwhile. */
export async function loggedDuring(work: () => Promise<unknown>): Promise<unknown[]> {
  const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  try {
    await work();
    // Services log (context, message).
    return log.mock.calls.map((call: unknown[]) => call.at(-1));
  } finally {
    log.mockRestore();
  }
}
