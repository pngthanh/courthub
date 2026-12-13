import { type ArgumentsHost, BadRequestException, Logger } from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import { AllExceptionsFilter } from './all-exceptions.filter';

type ReplyMock = jest.Mock<undefined, [unknown, unknown, number]>;

interface FakeExchange {
  host: ArgumentsHost;
  reply: ReplyMock;
  setHeader: jest.Mock;
}

function fakeExchange(request: Record<string, unknown>): FakeExchange {
  const reply: ReplyMock = jest.fn<undefined, [unknown, unknown, number]>();
  const setHeader = jest.fn();
  const response = { setHeader };
  const host = {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  } as unknown as ArgumentsHost;
  return { host, reply, setHeader };
}

function createFilter(reply: ReplyMock): AllExceptionsFilter {
  return new AllExceptionsFilter({ httpAdapter: { reply } } as unknown as HttpAdapterHost);
}

describe('AllExceptionsFilter', () => {
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('uses the request id that is already on the request', () => {
    const { host, reply, setHeader } = fakeExchange({ id: 'req-1', headers: {}, log: {} });

    createFilter(reply).catch(new BadRequestException('bad'), host);

    expect(reply).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ requestId: 'req-1' }),
      400,
    );
    expect(setHeader).not.toHaveBeenCalled();
  });

  it('writes the same fallback id into the header and the body when the request has none', () => {
    const { host, reply, setHeader } = fakeExchange({ headers: {}, log: {} });

    createFilter(reply).catch(new BadRequestException('bad'), host);

    const body = reply.mock.calls[0]?.[1] as { requestId: string };
    expect(setHeader).toHaveBeenCalledWith('X-Request-Id', body.requestId);
  });

  it('logs a request that never reached the request logger', () => {
    const { host, reply } = fakeExchange({ id: 'req-2', headers: {}, method: 'POST', url: '/x' });

    createFilter(reply).catch(new BadRequestException('Malformed JSON'), host);

    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 400, code: 'BAD_REQUEST' }),
      'Request rejected before routing',
    );
  });

  it('does not log expected errors twice when pino-http already logs the request', () => {
    const { host, reply } = fakeExchange({ id: 'req-3', headers: {}, log: {} });

    createFilter(reply).catch(new BadRequestException('bad'), host);

    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('logs unexpected errors but answers with a generic body', () => {
    const { host, reply } = fakeExchange({ id: 'req-4', headers: {}, log: {} });

    createFilter(reply).catch(new Error('secret detail'), host);

    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'req-4' }),
      'Unhandled error while processing request',
    );
    expect(reply).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }),
      500,
    );
  });
});
