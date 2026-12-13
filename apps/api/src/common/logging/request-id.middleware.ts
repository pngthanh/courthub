import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolveRequestId } from './request-id';

/**
 * Gives the request its id as the very first step.
 *
 * It is registered with `app.use()` in configureApp, so it runs before Nest's body parser. A
 * request rejected by the parser (malformed JSON, body too large) therefore still gets an
 * X-Request-Id header matching the `requestId` of its error body. pino-http reuses this id.
 */
export function requestIdMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
): void {
  req.id = resolveRequestId(req, res);
  next();
}
