import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolveRequestId } from './request-id';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function fakeExchange(headerValue?: string | string[]): {
  req: IncomingMessage;
  res: ServerResponse;
  setHeader: jest.Mock;
} {
  const setHeader = jest.fn();
  const req = {
    headers: headerValue === undefined ? {} : { 'x-request-id': headerValue },
  } as unknown as IncomingMessage;
  const res = { setHeader } as unknown as ServerResponse;
  return { req, res, setHeader };
}

describe('resolveRequestId', () => {
  it('generates a UUID when the client sends none', () => {
    const { req, res, setHeader } = fakeExchange();

    const id = resolveRequestId(req, res);

    expect(id).toMatch(UUID_PATTERN);
    expect(setHeader).toHaveBeenCalledWith('X-Request-Id', id);
  });

  it('reuses a well-formed id from the caller', () => {
    const { req, res, setHeader } = fakeExchange('proxy-trace_42.a');

    expect(resolveRequestId(req, res)).toBe('proxy-trace_42.a');
    expect(setHeader).toHaveBeenCalledWith('X-Request-Id', 'proxy-trace_42.a');
  });

  it('uses the first value when the header is repeated', () => {
    const { req, res } = fakeExchange(['first-id', 'second-id']);

    expect(resolveRequestId(req, res)).toBe('first-id');
  });

  it.each([
    ['contains a line break', 'abc\ninjected log line'],
    ['contains spaces', 'hello world'],
    ['is too long', 'a'.repeat(65)],
    ['is empty', ''],
  ])('replaces an id that %s', (_reason, unsafe) => {
    const { req, res } = fakeExchange(unsafe);

    expect(resolveRequestId(req, res)).toMatch(UUID_PATTERN);
  });
});
