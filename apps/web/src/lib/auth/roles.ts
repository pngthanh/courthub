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

/** Where a role lands after signing in: customers on the public site, staff in the admin area. */
export function homePathFor(role: Role): string {
  return role === Role.Customer ? '/' : ADMIN_AREA_PATH;
}

export function isAdminAreaPath(path: string): boolean {
  return path === ADMIN_AREA_PATH || path.startsWith(`${ADMIN_AREA_PATH}/`);
}

/** Navigation rule only: the API checks every request again with the role in the database. */
export function canVisit(path: string, role: Role): boolean {
  return !isAdminAreaPath(path) || role !== Role.Customer;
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
