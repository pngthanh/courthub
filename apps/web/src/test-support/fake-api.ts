/**
 * A stand-in for the CourtHub API in browser tests: replaces global fetch, answers per
 * "METHOD /path" and records every call. jsdom has neither fetch nor Response, so responses are
 * small objects with the parts the API client reads (status, ok, headers.get, json).
 */

export interface RecordedCall {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: unknown;
  /** The request's AbortSignal, to check that a request the page no longer needs was cancelled. */
  signal: AbortSignal | undefined;
}

export interface FakeReply {
  status: number;
  body?: unknown;
}

type Handler = (call: RecordedCall) => FakeReply | Promise<FakeReply>;

function fakeResponse({ status, body }: FakeReply) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'content-type' && body !== undefined
          ? 'application/json; charset=utf-8'
          : null,
    },
    json: () => Promise.resolve(body),
  };
}

export function apiError(status: number, code: string, details?: unknown): FakeReply {
  return {
    status,
    body: {
      statusCode: status,
      code,
      message: `${code} (test)`,
      ...(details === undefined ? {} : { details }),
      requestId: 'req-test',
      timestamp: '2027-01-05T10:00:00.000Z',
    },
  };
}

export const CUSTOMER = {
  id: '6f1c2a7e-0d6b-4c55-9a64-0b1f3f0a2b11',
  email: 'an@example.com',
  fullName: 'Nguyễn Văn An',
  phone: '0912345678',
  role: 'CUSTOMER',
  createdAt: '2027-01-01T08:00:00.000Z',
} as const;

export const STAFF = {
  ...CUSTOMER,
  id: '7a2b3c4d-0d6b-4c55-9a64-0b1f3f0a2b12',
  email: 'staff@example.com',
  fullName: 'Lê Thị Nhân',
  role: 'STAFF',
} as const;

export const ADMIN = {
  ...CUSTOMER,
  id: '8b3c4d5e-0d6b-4c55-9a64-0b1f3f0a2b13',
  email: 'admin@example.com',
  fullName: 'Trần Quản Trị',
  phone: '0900000001',
  role: 'ADMIN',
} as const;

/** A reply that the test releases later, to observe the app while a request is pending. */
export function deferredReply(): {
  promise: Promise<FakeReply>;
  resolve: (reply: FakeReply) => void;
} {
  let resolve: (reply: FakeReply) => void = () => undefined;
  const promise = new Promise<FakeReply>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

let tokenCounter = 0;

/** A session body as login, register, refresh and password change return it. */
export function sessionReply(user: object = CUSTOMER, status = 200): FakeReply {
  tokenCounter += 1;
  return {
    status,
    body: {
      accessToken: `access-token-${tokenCounter}`,
      tokenType: 'Bearer',
      expiresIn: 900,
      user,
    },
  };
}

export class FakeApi {
  readonly calls: RecordedCall[] = [];
  private readonly handlers = new Map<string, Handler>();

  constructor() {
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const call: RecordedCall = {
        method: init?.method ?? 'GET',
        path: url.replace(/^\/api\/v1/, ''),
        headers: { ...(init?.headers as Record<string, string> | undefined) },
        body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
        signal: init?.signal ?? undefined,
      };
      this.calls.push(call);
      // Like fetch: a request whose signal is aborted (the page left that date, a time limit) fails
      // with an AbortError instead of answering, even if the fake answer would come later.
      const aborted = new Promise<never>((_resolve, reject) => {
        const abort = () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        };
        if (call.signal?.aborted === true) {
          abort();
        }
        call.signal?.addEventListener('abort', abort);
      });
      // An exact route ("GET /admin/users?page=2") wins over the route without its query string.
      const handler =
        this.handlers.get(`${call.method} ${call.path}`) ??
        this.handlers.get(`${call.method} ${call.path.split('?')[0] ?? ''}`);
      if (handler === undefined) {
        return fakeResponse(apiError(404, 'NOT_FOUND')) as unknown as Response;
      }
      const reply = await Promise.race([Promise.resolve(handler(call)), aborted]);
      return fakeResponse(reply) as unknown as Response;
    }) as typeof fetch;
  }

  /** Answers `route` ("POST /auth/login") with `reply` (or the reply of a function). */
  on(route: string, reply: FakeReply | Handler): this {
    this.handlers.set(route, typeof reply === 'function' ? reply : () => reply);
    return this;
  }

  callsTo(route: string): RecordedCall[] {
    return this.calls.filter((call) => `${call.method} ${call.path}` === route);
  }
}
