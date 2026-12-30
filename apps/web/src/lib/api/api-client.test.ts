/**
 * @jest-environment node
 */
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { apiGet, apiRequest } from './api-client';
import { ApiError } from './api-error';
import { ResponseFormatError } from './response-format';

// Node's own fetch, kept before the tests below replace global.fetch with a mock.
const realFetch = globalThis.fetch.bind(globalThis);

/** Accepts anything: these tests are about transport and error mapping, not body shapes. */
const passThrough = (value: unknown): unknown => value;

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function captureApiError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected the request to fail');
}

describe('apiGet', () => {
  const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock;
  });

  it('calls the API through the /api/v1 proxy without caching', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { status: 'ok' }));

    await expect(apiGet('/health', passThrough)).resolves.toEqual({ status: 'ok' });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/health',
      expect.objectContaining({ method: 'GET', cache: 'no-store' }),
    );
  });

  it('sends extra headers such as Idempotency-Key, never in place of its own', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { id: 'b1' }));

    await apiRequest('/bookings', {
      method: 'POST',
      body: { courtId: 'c1' },
      parse: passThrough,
      accessToken: 'token-1',
      headers: { 'Idempotency-Key': 'k'.repeat(32), Accept: 'text/html' },
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/bookings',
      expect.objectContaining({
        headers: {
          'Idempotency-Key': 'k'.repeat(32),
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-1',
        },
      }),
    );
  });

  it('turns the API error format into an ApiError with the same code and request id', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(503, {
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'A required dependency is unavailable',
        details: { checks: { database: { status: 'down' } } },
        requestId: 'req-42',
        timestamp: '2027-01-05T10:00:00.000Z',
      }),
    );

    const error = await captureApiError(apiGet('/health', passThrough));

    expect(error).toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      requestId: 'req-42',
      details: { checks: { database: { status: 'down' } } },
    });
  });

  it('reports API_UNREACHABLE when the proxy answers 5xx without the API format', async () => {
    fetchMock.mockResolvedValue(new Response('Internal Server Error', { status: 500 }));

    const error = await captureApiError(apiGet('/health', passThrough));

    expect(error.code).toBe('API_UNREACHABLE');
  });

  it('reports NETWORK_ERROR when the request cannot be sent', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const error = await captureApiError(apiGet('/health', passThrough));

    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('reports UNEXPECTED_RESPONSE for a successful response that is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('<html></html>', { status: 200 }));

    const error = await captureApiError(apiGet('/health', passThrough));

    expect(error.code).toBe('UNEXPECTED_RESPONSE');
  });

  it('returns what the parser returns for a successful response', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { status: 'ok', extra: true }));
    const parse = jest.fn((value: unknown) => ({ parsed: value }));

    await expect(apiGet('/health', parse)).resolves.toEqual({
      parsed: { status: 'ok', extra: true },
    });
    expect(parse).toHaveBeenCalledWith({ status: 'ok', extra: true });
  });

  it('reports UNEXPECTED_RESPONSE when the parser rejects the body', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, {}));
    const parse = () => {
      throw new ResponseFormatError('uptimeSeconds must be a non-negative number');
    };

    const error = await captureApiError(apiGet('/health', parse));

    expect(error).toMatchObject({
      status: 200,
      code: 'UNEXPECTED_RESPONSE',
      message: 'uptimeSeconds must be a non-negative number',
    });
  });

  it('reports UNEXPECTED_RESPONSE for a JSON null body', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, null));
    const parse = (value: unknown) => {
      if (value === null) throw new ResponseFormatError('null');
      return value;
    };

    const error = await captureApiError(apiGet('/health', parse));

    expect(error.code).toBe('UNEXPECTED_RESPONSE');
  });

  it('also wraps an unexpected exception thrown by a parser', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, {}));
    const parse = () => {
      throw new TypeError('bug in a parser');
    };

    const error = await captureApiError(apiGet('/health', parse));

    expect(error).toMatchObject({
      code: 'UNEXPECTED_RESPONSE',
      message: 'Response could not be read',
    });
  });

  it('reports UNEXPECTED_RESPONSE for a 4xx that is not the API error format', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Not found</html>', { status: 404 }));

    const error = await captureApiError(apiGet('/health', passThrough));

    expect(error).toMatchObject({ status: 404, code: 'UNEXPECTED_RESPONSE' });
  });

  it('lets an AbortError raised while the body is read propagate unchanged', async () => {
    const abortError = new DOMException('The operation was aborted.', 'AbortError');
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      json: () => Promise.reject(abortError),
    } as unknown as Response);

    await expect(apiGet('/health', passThrough)).rejects.toBe(abortError);
  });

  it('passes the abort reason chosen by the caller through when it cancels', async () => {
    const controller = new AbortController();
    const reason = new Error('page closed');
    fetchMock.mockImplementation((_input, init) => {
      controller.abort(reason);
      return Promise.reject(init?.signal?.reason);
    });

    await expect(apiGet('/health', passThrough, { signal: controller.signal })).rejects.toBe(
      reason,
    );
  });

  it('lets an aborted request propagate as an AbortError', async () => {
    fetchMock.mockRejectedValue(new DOMException('The operation was aborted.', 'AbortError'));

    await expect(apiGet('/health', passThrough)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('apiGet reading the body from a real HTTP server', () => {
  let server: Server;
  let baseUrl: string;
  /** What the server does after it has sent the status line, the headers and part of the body. */
  let afterPartialBody: (res: ServerResponse) => void;

  beforeAll(async () => {
    server = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"status":"ok","checks":');
      afterPartialBody(res);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  function fetchFromServer(onHeaders: () => void): void {
    global.fetch = jest.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const response = await realFetch(`${baseUrl}${String(input)}`, init);
      onHeaders();
      return response;
    });
  }

  it('propagates AbortError when the request is cancelled after the headers arrived', async () => {
    const controller = new AbortController();
    afterPartialBody = () => undefined; // the rest of the body never comes
    fetchFromServer(() => controller.abort());

    const result = apiGet('/api/v1/health', passThrough, { signal: controller.signal });

    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    await expect(result).rejects.not.toBeInstanceOf(ApiError);
  });

  it('still reports UNEXPECTED_RESPONSE when the server cuts the body off', async () => {
    let pending: ServerResponse | undefined;
    afterPartialBody = (res) => {
      pending = res;
    };
    // The connection breaks only after the client has the headers, while it reads the body.
    fetchFromServer(() => pending?.destroy());

    const error = await captureApiError(apiGet('/api/v1/health', passThrough));

    expect(error).toMatchObject({ status: 200, code: 'UNEXPECTED_RESPONSE' });
  });
});
