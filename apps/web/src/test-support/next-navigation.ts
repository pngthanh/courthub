/**
 * Controllable replacement for next/navigation in component tests:
 *
 *   jest.mock('next/navigation', () => jest.requireActual('@/test-support/next-navigation').mock);
 */
export const navigation = {
  pathname: '/',
  search: new URLSearchParams(),
  replace: jest.fn<void, [string]>(),
  push: jest.fn<void, [string]>(),
  reset(pathname = '/', search = '') {
    this.pathname = pathname;
    this.search = new URLSearchParams(search);
    this.replace.mockReset();
    this.push.mockReset();
  },
};

export const mock = {
  useRouter: () => ({
    replace: navigation.replace,
    push: navigation.push,
    back: jest.fn(),
    refresh: jest.fn(),
    prefetch: jest.fn(),
  }),
  usePathname: () => navigation.pathname,
  useSearchParams: () => navigation.search,
};
