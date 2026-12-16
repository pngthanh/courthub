import { clearedRefreshCookieOptions, readCookie, refreshCookieOptions } from './refresh-cookie';

describe('refresh cookie options (NFR-04)', () => {
  it('is HttpOnly, SameSite=Strict, limited to /api/v1/auth and lives 7 days', () => {
    expect(refreshCookieOptions(false)).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'strict',
      path: '/api/v1/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  });

  it('is Secure when asked (production)', () => {
    expect(refreshCookieOptions(true).secure).toBe(true);
  });

  it('is cleared with the same name, path and flags', () => {
    expect(clearedRefreshCookieOptions(true)).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/api/v1/auth',
    });
  });
});

describe('readCookie', () => {
  it.each([
    [undefined, undefined],
    ['', undefined],
    ['courthub_refresh=abc', 'abc'],
    ['theme=dark; courthub_refresh=abc; other=1', 'abc'],
    ['courthub_refresh="quoted"', 'quoted'],
    ['courthub_refresh=a%2Fb', 'a/b'],
    ['courthub_refresh=%E0%A4%A', undefined],
    ['xcourthub_refresh=abc', undefined],
    ['courthub_refresh', undefined],
    ['courthub_refresh=', ''],
  ])('reads %j as %j', (header, expected) => {
    expect(readCookie(header, 'courthub_refresh')).toBe(expected);
  });

  it('takes the first of two cookies with the same name', () => {
    expect(readCookie('courthub_refresh=first; courthub_refresh=second', 'courthub_refresh')).toBe(
      'first',
    );
  });
});
