import { HttpStatus, Injectable, type PipeTransform } from '@nestjs/common';
import { AppException } from '../errors/app.exception';
import { ErrorCode } from '../errors/error-code';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Accepts a UUID path parameter. Anything else answers 404 like an id that does not exist:
 * a malformed id identifies no resource, and the database never receives a value it would
 * reject with a cast error.
 */
@Injectable()
export class ParseUuidPipe implements PipeTransform<unknown, string> {
  constructor(private readonly resource: string) {}

  transform(value: unknown): string {
    if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
      throw new AppException(
        ErrorCode.NotFound,
        `${this.resource} not found`,
        HttpStatus.NOT_FOUND,
      );
    }
    return value.toLowerCase();
  }
}
