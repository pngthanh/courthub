import { type ReactNode, Suspense } from 'react';
import { RequireAuth } from '@/components/auth/require-auth';
import { PageLoading } from '@/components/layout/page-status';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { Role } from '@/lib/auth/roles';

const CUSTOMERS: readonly Role[] = [Role.Customer];

/**
 * Frame of the customer's booking pages (M6): header, footer, and the content only for a
 * signed-in customer. Visitors go to the login page and come back; staff and admins go to their
 * own area (the API refuses them anyway).
 */
export function CustomerPage({
  loadingLabel,
  children,
}: {
  loadingLabel: string;
  children: ReactNode;
}) {
  return (
    <>
      <Suspense fallback={<div className="h-16 border-b bg-card" aria-hidden="true" />}>
        <SiteHeader />
      </Suspense>
      <main id="main-content" className="flex flex-1 flex-col">
        <Suspense fallback={<PageLoading label={loadingLabel} />}>
          <RequireAuth roles={CUSTOMERS}>
            <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:py-10">{children}</div>
          </RequireAuth>
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
