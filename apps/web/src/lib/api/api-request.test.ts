/**
 * @jest-environment node
 */
import { apiRequest } from './api-client';
import { ApiError } from './api-error';
import { parseNoContent } from './response-format';

const passThrough = (value: unknown): unknown => value;

describe('apiRequest', () => {
  const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock;
  });

  function lastInit(): RequestInit {
    return fetchMock.mock.calls[0]?.[1] ?? {};
  }

  it('sends a JSON body, same-origin credentials and no cache', async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: true }, { status: 201 }));
    await apiRequest('/auth/register', {
      method: 'POST',
      body: { email: 'an@example.com' },
      parse: passThrough,
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/auth/register');
    expect(lastInit()).toMatchObject({
      method: 'POST',
      body: '{"email":"an@example.com"}',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    });
  });

  it('adds the bearer token only when given one, and no Content-Type without a body', async () => {
    fetchMock.mockResolvedValue(Response.json({}));
    await apiRequest('/me', { parse: passThrough, accessToken: 'abc' });
    expect(lastInit().headers).toEqual({ Accept: 'application/json', Authorization: 'Bearer abc' });
  });

  it('reads 204 No Content as undefined', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(
      apiRequest('/auth/logout', { method: 'POST', parse: parseNoContent }),
    ).resolves.toBeUndefined();
  });

  it('maps the API error format, details included', async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        {
          statusCode: 409,
          code: 'EMAIL_TAKEN',
          message: 'Email is already registered',
          details: { fields: ['email'] },
          requestId: 'r-1',
          timestamp: '2027-01-05T10:00:00.000Z',
        },
        { status: 409 },
      ),
    );
    await expect(
      apiRequest('/auth/register', { method: 'POST', body: {}, parse: passThrough }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'EMAIL_TAKEN',
      details: { fields: ['email'] },
      requestId: 'r-1',
    });
  });

  it('reports a body that does not pass the parser as UNEXPECTED_RESPONSE', async () => {
    fetchMock.mockResolvedValue(Response.json({ unexpected: true }));
    const failure = apiRequest('/auth/logout', { method: 'POST', parse: parseNoContent });
    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE' });
  });
});
