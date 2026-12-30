/** Roles of the API (enum Role). The server decides access; the web app only adapts navigation. */
export const Role = {
  Customer: 'CUSTOMER',
  Staff: 'STAFF',
  Admin: 'ADMIN',
} as const;

export type Role = (typeof Role)[keyof typeof Role];

export const ROLE_LABEL: Readonly<Record<Role, string>> = {
  CUSTOMER: 'Khách hàng',
  STAFF: 'Nhân viên',
  ADMIN: 'Quản trị viên',
};

export function isRole(value: unknown): value is Role {
  return value === Role.Customer || value === Role.Staff || value === Role.Admin;
}

export const ADMIN_AREA_PATH = '/admin';

/** Pages of the admin area (M4, M5). Later modules add theirs here. */
export const AdminPath = {
  Overview: ADMIN_AREA_PATH,
  Users: '/admin/users',
  NewStaff: '/admin/users/new',
  Settings: '/admin/settings',
  Customers: '/admin/customers',
  Courts: '/admin/courts',
  NewCourt: '/admin/courts/new',
  Maintenance: '/admin/maintenance',
  Prices: '/admin/prices',
  Holidays: '/admin/holidays',
  Quote: '/admin/quote',
} as const;

/** The price quote for signed-in customers (M5); staff and admins use AdminPath.Quote. */
export const QUOTE_PATH = '/quote';

/** Online booking (M6): customers only, the API refuses other roles. */
export const BOOKING_PATH = '/booking';
export const MY_BOOKINGS_PATH = '/me/bookings';

const CUSTOMER_ONLY_PATHS: readonly string[] = [BOOKING_PATH, MY_BOOKINGS_PATH];

/**
 * Admin pages staff may not open; everything else in the admin area is for staff and admins
 * (staff see courts and maintenance read-only: the API refuses their changes anyway).
 */
const ADMIN_ONLY_PATHS: readonly string[] = [
  AdminPath.Users,
  AdminPath.Settings,
  AdminPath.NewCourt,
  AdminPath.Prices,
  AdminPath.Holidays,
];

function isUnder(path: string, base: string): boolean {
  return path === base || path.startsWith(`${base}/`);
}

/** Where a role lands after signing in: customers on the public site, staff in the admin area. */
export function homePathFor(role: Role): string {
  return role === Role.Customer ? '/' : ADMIN_AREA_PATH;
}

export function isAdminAreaPath(path: string): boolean {
  return isUnder(path, ADMIN_AREA_PATH);
}

/**
 * Navigation rule only: the API checks every request again with the role in the database.
 * Customers stay out of the admin area; staff see it without user management and settings, and
 * do not get the customer's booking pages (they book at the counter, a later module).
 */
export function canVisit(path: string, role: Role): boolean {
  const pathname = path.split(/[?#]/)[0] ?? path;
  if (CUSTOMER_ONLY_PATHS.some((base) => isUnder(pathname, base))) {
    return role === Role.Customer;
  }
  if (!isAdminAreaPath(pathname)) {
    return true;
  }
  if (role === Role.Customer) {
    return false;
  }
  return role === Role.Admin || !ADMIN_ONLY_PATHS.some((base) => isUnder(pathname, base));
}

function hasControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });
}

/** Pages a signed-in user has no reason to return to after signing in. */
const AUTH_PAGES = ['/login', '/register'];

/**
 * The `next` parameter of /login, if it is safe to follow: a path on this site only. Anything
 * else (another host, `//evil.example`, `/\evil.example`, `javascript:`) is ignored, so a link to
 * the login page cannot send a user to a foreign site after signing in (open redirect).
 */
export function safeNextPath(next: string | null | undefined): string | undefined {
  if (next === null || next === undefined || !next.startsWith('/') || next.startsWith('//')) {
    return undefined;
  }
  if (next.includes('\\') || hasControlCharacter(next)) {
    return undefined;
  }
  const url = new URL(next, 'https://courthub.invalid');
  if (url.origin !== 'https://courthub.invalid') {
    return undefined;
  }
  if (AUTH_PAGES.includes(url.pathname)) {
    return undefined;
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Where to go after signing in: the requested page if this role may see it, else its home. */
export function postSignInPath(next: string | null | undefined, role: Role): string {
  const requested = safeNextPath(next);
  return requested !== undefined && canVisit(requested, role) ? requested : homePathFor(role);
}

/** Link to the login page that brings the user back to `path` afterwards. */
export function loginPathFor(path: string): string {
  const next = safeNextPath(path);
  return next === undefined || next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`;
}
