import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { IsISO8601, Matches } from 'class-validator';

/**
 * An instant written with its offset ("…+07:00" or "…Z"). A time without an offset would be read
 * in the server's time zone, which must never decide business times.
 */
const WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export function InstantField(example: string): PropertyDecorator {
  return applyDecorators(
    ApiProperty({ example, format: 'date-time' }),
    Matches(WITH_OFFSET, {
      message: ({ property }) => `${property} must be a date and time with an offset (Z or +07:00)`,
    }),
    IsISO8601({ strict: true, strictSeparator: true }),
  );
}
