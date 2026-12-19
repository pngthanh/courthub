import { canVisit, homePathFor, loginPathFor, postSignInPath, Role, safeNextPath } from './roles';

describe('safeNextPath (open redirect protection)', () => {
  it.each([
    ['/account', '/account'],
    ['/admin/bookings?date=2027-01-05#top', '/admin/bookings?date=2027-01-05#top'],
    ['/', '/'],
  ])('keeps the path %s', (next, expected) => {
    expect(safeNextPath(next)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    '',
    'account',
    'https://evil.example/account',
    '//evil.example/account',
    '/\\evil.example',
    '\\\\evil.example',
    'javascript:alert(1)',
    '/account\nSet-Cookie: x',
    '/login',
    '/register?next=/admin',
  ])('ignores %j', (next) => {
    expect(safeNextPath(next)).toBeUndefined();
  });
});

describe('navigation by role', () => {
  it('sends customers to the site and staff to the admin area', () => {
    expect(homePathFor(Role.Customer)).toBe('/');
    expect(homePathFor(Role.Staff)).toBe('/admin');
    expect(homePathFor(Role.Admin)).toBe('/admin');
  });

  it('keeps customers out of the admin area only', () => {
    expect(canVisit('/admin', Role.Customer)).toBe(false);
    expect(canVisit('/admin/users', Role.Customer)).toBe(false);
    expect(canVisit('/administrator-guide', Role.Customer)).toBe(true);
    expect(canVisit('/account', Role.Customer)).toBe(true);
    expect(canVisit('/admin', Role.Staff)).toBe(true);
  });

  it('keeps staff out of user management and settings (M4), not out of the lookup', () => {
    expect(canVisit('/admin/users', Role.Staff)).toBe(false);
    expect(canVisit('/admin/users/new', Role.Staff)).toBe(false);
    expect(canVisit('/admin/settings?tab=1', Role.Staff)).toBe(false);
    expect(canVisit('/admin/customers', Role.Staff)).toBe(true);
    expect(canVisit('/admin/users-guide', Role.Staff)).toBe(true);
    expect(canVisit('/admin/users', Role.Admin)).toBe(true);
    expect(canVisit('/admin/settings', Role.Admin)).toBe(true);
  });

  it.each([
    ['/account', Role.Customer, '/account'],
    ['/admin', Role.Customer, '/'],
    ['/admin', Role.Staff, '/admin'],
    ['/admin/settings', Role.Staff, '/admin'],
    ['/admin/settings', Role.Admin, '/admin/settings'],
    [null, Role.Admin, '/admin'],
    ['//evil.example', Role.Customer, '/'],
  ] as const)('after sign-in, next=%j as %s goes to %s', (next, role, expected) => {
    expect(postSignInPath(next, role)).toBe(expected);
  });

  it('builds login links that come back to the page', () => {
    expect(loginPathFor('/account')).toBe('/login?next=%2Faccount');
    expect(loginPathFor('/')).toBe('/login');
    expect(loginPathFor('/login')).toBe('/login');
  });
});
