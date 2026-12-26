import { containsPattern } from './like-pattern';

describe('containsPattern', () => {
  it('escapes LIKE wildcards and the escape character', () => {
    expect(containsPattern('C_1')).toBe('%C\\_1%');
    expect(containsPattern('50%')).toBe('%50\\%%');
    expect(containsPattern('a\\b')).toBe('%a\\\\b%');
    expect(containsPattern('Sân 1')).toBe('%Sân 1%');
  });
});
