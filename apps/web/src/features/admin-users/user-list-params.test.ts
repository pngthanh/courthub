import { readUserListParams, userListHref } from './user-list-params';

describe('user list filters in the address', () => {
  it('reads known filters and ignores the rest', () => {
    expect(
      readUserListParams(new URLSearchParams('q=+an+&role=STAFF&status=LOCKED&page=3')),
    ).toEqual({
      q: 'an',
      role: 'STAFF',
      status: 'LOCKED',
      page: 3,
    });
    expect(readUserListParams(new URLSearchParams('role=OWNER&status=x&page=-1&q=%20'))).toEqual({
      q: undefined,
      role: undefined,
      status: undefined,
      page: 1,
    });
    expect(readUserListParams(new URLSearchParams('page=1.5')).page).toBe(1);
  });

  it('writes only what is set, page 1 left out', () => {
    expect(userListHref('/admin/users', {})).toBe('/admin/users');
    expect(userListHref('/admin/users', { q: ' Nguyễn ', role: 'ADMIN', page: 1 })).toBe(
      '/admin/users?q=Nguy%E1%BB%85n&role=ADMIN',
    );
    expect(userListHref('/admin/users', { status: 'ACTIVE', page: 2 })).toBe(
      '/admin/users?status=ACTIVE&page=2',
    );
  });
});
