import { AppException } from '../errors/app.exception';
import { ErrorCode } from '../errors/error-code';
import { ParseUuidPipe } from './parse-uuid.pipe';

describe('ParseUuidPipe', () => {
  const pipe = new ParseUuidPipe('User');

  it('returns a valid id in lower case', () => {
    expect(pipe.transform('6B3A2F1E-9D4C-4E8B-A1F2-3C4D5E6F7A8B')).toBe(
      '6b3a2f1e-9d4c-4e8b-a1f2-3c4d5e6f7a8b',
    );
  });

  it.each(['abc', '1', '6b3a2f1e-9d4c-4e8b-a1f2-3c4d5e6f7a8', "' OR 1=1 --", ''])(
    'answers 404 for %j instead of reaching the database',
    (value) => {
      expect.assertions(3);
      try {
        pipe.transform(value);
      } catch (error) {
        expect(error).toBeInstanceOf(AppException);
        expect((error as AppException).code).toBe(ErrorCode.NotFound);
        expect((error as AppException).getStatus()).toBe(404);
      }
    },
  );
});
