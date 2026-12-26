import {
  type ValidationArguments,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import {
  isCalendarDate,
  MAX_BUSINESS_YEAR,
  MIN_BUSINESS_YEAR,
} from '../../../common/time/vietnam-time';

/** A real calendar date written YYYY-MM-DD between 2000 and 2099 (2027-02-29 is refused). */
@ValidatorConstraint({ name: 'isCalendarDate' })
export class IsCalendarDate implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && isCalendarDate(value);
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must be a real date written YYYY-MM-DD between ${MIN_BUSINESS_YEAR} and ${MAX_BUSINESS_YEAR}`;
  }
}
