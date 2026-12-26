import { HttpStatus, Injectable, type PipeTransform } from '@nestjs/common';
import { AppException } from '../errors/app.exception';
import { ErrorCode } from '../errors/error-code';
import { isCalendarDate } from '../time/vietnam-time';

/**
 * Path parameter that must be a real calendar date (YYYY-MM-DD). Anything else answers 404 like
 * a date that has no row, so the database never sees text that is not a date.
 */
@Injectable()
export class ParseCalendarDatePipe implements PipeTransform<string, string> {
  constructor(private readonly resource: string) {}

  transform(value: string): string {
    if (!isCalendarDate(value)) {
      throw new AppException(
        ErrorCode.NotFound,
        `${this.resource} not found`,
        HttpStatus.NOT_FOUND,
      );
    }
    return value;
  }
}
