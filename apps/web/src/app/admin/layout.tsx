import { type ReactNode, Suspense } from 'react';
import { AdminNav } from '@/components/admin/admin-nav';
import { RequireAuth } from '@/components/auth/require-auth';
import { PageLoading } from '@/components/layout/page-status';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { Role } from '@/lib/auth/roles';

const STAFF_ROLES = [Role.Staff, Role.Admin] as const;

/**
 * Frame of every admin page: header, the admin navigation and the page. Staff and admins only;
 * pages for admins only narrow this further with their own RequireAuth.
 *
 * The header and the page read the address (usePathname). On a route with a dynamic segment
 * (/admin/users/[id]) the address is only known at request time, so with Cache Components both
 * sit inside Suspense; static admin pages are prerendered with their address and never show the
 * fallbacks.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Suspense fallback={<div className="h-16 border-b bg-card" aria-hidden="true" />}>
        <SiteHeader />
      </Suspense>
      <main id="main-content" className="flex flex-1 flex-col">
        <Suspense fallback={<PageLoading label="Đang tải trang…" />}>
          <RequireAuth roles={STAFF_ROLES}>
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:gap-8 lg:py-10">
              <AdminNav />
              <div className="min-w-0 flex-1">{children}</div>
            </div>
          </RequireAuth>
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
