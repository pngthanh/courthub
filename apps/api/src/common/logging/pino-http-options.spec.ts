import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { Writable } from 'node:stream';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { LogLevel } from '../../config/env.validation';
import { createPinoHttpOptions } from './pino-http-options';
import { requestIdMiddleware } from './request-id.middleware';

/**
 * Builds a real pino-http logger with the application's settings, writes its output into memory
 * and checks the exact text that would reach the log files.
 */
function createLoggedServer() {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
      callback();
    },
  });
  const logger = pinoHttp(
    createPinoHttpOptions({ level: LogLevel.Info, pretty: false }),
    destination,
  );

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    requestIdMiddleware(req, res, () => {
      logger(req, res);
      req.log.error(
        { err: new Error('could not connect to postgresql://courthub:Pa55word@db:5432/courthub') },
        'database failure while handling the request',
      );
      res.statusCode = 503;
      res.end('{}');
    });
  });
  return { server, lines };
}

describe('pino-http options (log output)', () => {
  it('keeps the request id, method, path and status but no secrets', async () => {
    const { server, lines } = createLoggedServer();

    const response = await request(server)
      .get('/api/v1/health?token=reset-token-123&page=2')
      .set('Authorization', 'Bearer access-token-456')
      .set('Cookie', 'refresh_token=cookie-789')
      .set('X-Request-Id', 'trace-42');

    const output = lines.join('\n');
    expect(response.headers['x-request-id']).toBe('trace-42');
    expect(output).not.toMatch(/reset-token-123|access-token-456|cookie-789|Pa55word/);

    const entries = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    // pino-http writes one line per request when the response ends ("request errored" for 5xx).
    const requestLine = entries.find((entry) => 'res' in entry);
    expect(requestLine).toMatchObject({
      level: 50,
      req: { id: 'trace-42', method: 'GET', path: '/api/v1/health', queryKeys: ['token', 'page'] },
      res: { statusCode: 503 },
    });

    const errorLine = entries.find(
      (entry) => entry.msg === 'database failure while handling the request',
    );
    expect(errorLine).toMatchObject({
      req: { id: 'trace-42' },
      err: { type: 'Error', message: expect.stringContaining('[REDACTED]') as string },
    });
  });
});
