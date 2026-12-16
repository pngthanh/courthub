import { HttpStatus } from '@nestjs/common';
import { ErrorCode } from '../errors/error-code';
import { ApiErrorResponses } from './api-error-response';

class Probe {
  @ApiErrorResponses(
    {
      error: { status: HttpStatus.UNAUTHORIZED, code: ErrorCode.Unauthorized, message: 'A' },
      summary: 'first',
    },
    {
      error: { status: HttpStatus.UNAUTHORIZED, code: ErrorCode.TokenRevoked, message: 'B' },
      summary: 'second',
    },
    {
      error: { status: HttpStatus.CONFLICT, code: ErrorCode.EmailTaken, message: 'C' },
      summary: 'third',
      details: { fields: ['email'] },
    },
  )
  handler(): void {
    // decorated stub
  }
}

/** Metadata key under which @nestjs/swagger stores @ApiResponse (DECORATORS.API_RESPONSE). */
const API_RESPONSE_METADATA = 'swagger/apiResponse';

describe('ApiErrorResponses', () => {
  const responses = Reflect.getMetadata(API_RESPONSE_METADATA, Probe.prototype.handler) as Record<
    string,
    {
      description: string;
      examples: Record<string, { summary: string; value: Record<string, unknown> }>;
    }
  >;

  it('groups the examples by status', () => {
    expect(Object.keys(responses).sort()).toEqual(['401', '409']);
    expect(Object.keys(responses['401']?.examples ?? {})).toHaveLength(2);
    expect(responses['401']?.description).toBe('first · second');
  });

  it('builds complete error bodies in the common format', () => {
    const [example] = Object.values(responses['409']?.examples ?? {});
    expect(example?.value).toEqual({
      statusCode: 409,
      code: 'EMAIL_TAKEN',
      message: 'C',
      details: { fields: ['email'] },
      requestId: expect.any(String) as string,
      timestamp: expect.any(String) as string,
    });
  });
});
