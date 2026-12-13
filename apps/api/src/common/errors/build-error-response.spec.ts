import {
  BadRequestException,
  HttpException,
  HttpStatus,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AppException } from './app.exception';
import { buildErrorResponse } from './build-error-response';
import { ErrorCode } from './error-code';

const REQUEST_ID = 'req-123';
const NOW = new Date('2027-01-05T10:00:00.000Z');

describe('buildErrorResponse', () => {
  it('keeps the code, message and details of an AppException', () => {
    const exception = new AppException(
      ErrorCode.ValidationError,
      'Request validation failed',
      HttpStatus.BAD_REQUEST,
      [{ field: 'email', messages: ['email must be an email'] }],
    );

    expect(buildErrorResponse(exception, REQUEST_ID, NOW)).toEqual({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: [{ field: 'email', messages: ['email must be an email'] }],
      requestId: REQUEST_ID,
      timestamp: '2027-01-05T10:00:00.000Z',
    });
  });

  it('omits details when an AppException has none', () => {
    const body = buildErrorResponse(
      new AppException(ErrorCode.ServiceBusy, 'Busy', HttpStatus.SERVICE_UNAVAILABLE),
      REQUEST_ID,
      NOW,
    );

    expect(body).not.toHaveProperty('details');
    expect(body.statusCode).toBe(503);
  });

  it('derives the code of a framework exception from its status', () => {
    const body = buildErrorResponse(new NotFoundException('Cannot GET /x'), REQUEST_ID, NOW);

    expect(body).toMatchObject({ statusCode: 404, code: 'NOT_FOUND', message: 'Cannot GET /x' });
  });

  it('maps a deliberate 503 to SERVICE_UNAVAILABLE', () => {
    const body = buildErrorResponse(new ServiceUnavailableException(), REQUEST_ID, NOW);

    expect(body).toMatchObject({ statusCode: 503, code: 'SERVICE_UNAVAILABLE' });
  });

  it('moves an array of messages into details', () => {
    const exception = new BadRequestException(['name should not be empty', 'age must be a number']);

    const body = buildErrorResponse(exception, REQUEST_ID, NOW);

    expect(body.code).toBe('BAD_REQUEST');
    expect(body.details).toEqual(['name should not be empty', 'age must be a number']);
  });

  it('replaces the parser message of malformed JSON with a fixed sentence', () => {
    const parserError = Object.assign(new SyntaxError('Unexpected token } in JSON at position 3'), {
      status: 400,
      type: 'entity.parse.failed',
    });
    const exception = new BadRequestException(parserError.message, { cause: parserError });

    expect(buildErrorResponse(exception, REQUEST_ID, NOW)).toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: 'Malformed JSON in request body',
    });
  });

  it('keeps the status of a raw client error object', () => {
    const tooLarge = { status: 413, type: 'entity.too.large', message: 'request entity too large' };

    expect(buildErrorResponse(tooLarge, REQUEST_ID, NOW)).toMatchObject({
      statusCode: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request body is too large',
    });
  });

  it('hides everything about an unexpected error', () => {
    const leak = new Error('relation "users" does not exist at /srv/app/src/secret.ts:42');

    const body = buildErrorResponse(leak, REQUEST_ID, NOW);

    expect(body).toEqual({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
      requestId: REQUEST_ID,
      timestamp: '2027-01-05T10:00:00.000Z',
    });
    expect(JSON.stringify(body)).not.toMatch(/users|secret|stack/);
  });

  it('treats a thrown non-error value as an internal error', () => {
    expect(buildErrorResponse('boom', REQUEST_ID, NOW).code).toBe('INTERNAL_ERROR');
  });

  it('treats a server-side http error object as an internal error', () => {
    const body = buildErrorResponse({ status: 502, message: 'upstream' }, REQUEST_ID, NOW);

    expect(body).toMatchObject({ statusCode: 500, code: 'INTERNAL_ERROR' });
  });

  it('uses BAD_REQUEST for an unusual 4xx status', () => {
    const body = buildErrorResponse(new HttpException('Teapot', 418), REQUEST_ID, NOW);

    expect(body).toMatchObject({ statusCode: 418, code: 'BAD_REQUEST', message: 'Teapot' });
  });
});
