import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ErrorCode } from './error-code';

/** Shape of every error response body. Documented once and referenced by all endpoints. */
export class ErrorResponseDto {
  @ApiProperty({ example: 404 })
  statusCode!: number;

  @ApiProperty({ enum: Object.values(ErrorCode), example: ErrorCode.NotFound })
  code!: string;

  @ApiProperty({ example: 'Cannot GET /api/v1/unknown' })
  message!: string;

  @ApiPropertyOptional({
    description: 'Structured information about the error, e.g. invalid fields',
    example: [{ field: 'email', messages: ['email must be an email'] }],
  })
  details?: unknown;

  @ApiProperty({
    description: 'Same value as the X-Request-Id response header; quote it when reporting a bug',
    example: '3f0c8f5e-2b1d-4b7a-9a43-7d0c2f1e9b6a',
  })
  requestId!: string;

  @ApiProperty({
    format: 'date-time',
    description: 'UTC time with milliseconds, always in the form produced by Date.toISOString()',
    example: '2027-01-05T10:00:00.000Z',
  })
  timestamp!: string;
}
