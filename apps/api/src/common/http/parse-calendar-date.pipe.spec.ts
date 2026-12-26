import { AppException } from '../errors/app.exception';
import { ParseCalendarDatePipe } from './parse-calendar-date.pipe';

describe('ParseCalendarDatePipe', () => {
  const pipe = new ParseCalendarDatePipe('Holiday');

  it('passes a real date through', () => {
    expect(pipe.transform('2028-02-29')).toBe('2028-02-29');
  });

  it.each(['2027-02-29', '2027-13-01', 'today', "2027-01-01' OR '1'='1"])(
    'answers 404 for %j',
    (value) => {
      expect(() => pipe.transform(value)).toThrow(AppException);
      try {
        pipe.transform(value);
      } catch (error) {
        expect((error as AppException).getStatus()).toBe(404);
      }
    },
  );
});
