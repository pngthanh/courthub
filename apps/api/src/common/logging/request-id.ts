import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const REQUEST_ID_HEADER = 'x-request-id';

/** Only short ids made of safe characters are reused, so a client cannot inject text into logs. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Gives every request an id that appears in the X-Request-Id response header, in every log
 * line of that request and in error bodies.
 *
 * A well-formed id sent by the caller (for example by a reverse proxy) is reused so one request
 * can be followed across systems; otherwise a random UUID is generated.
 */
export function resolveRequestId(req: IncomingMessage, res: ServerResponse): string {
  const header = req.headers[REQUEST_ID_HEADER];
  const candidate = Array.isArray(header) ? header[0] : header;
  const requestId =
    candidate !== undefined && SAFE_REQUEST_ID.test(candidate) ? candidate : randomUUID();

  res.setHeader('X-Request-Id', requestId);
  return requestId;
}
