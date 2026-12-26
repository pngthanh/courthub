import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RequireAuth } from '@/components/auth/require-auth';
import { PageLoading } from '@/components/layout/page-status';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { QuoteView } from '@/features/pricing/quote-view';

export const metadata: Metadata = {
  title: 'Xem giá thuê sân',
};

/**
 * The price quote for signed-in users (customers mostly; staff and admins also have it in the
 * admin area). Visitors are sent to the login page: the quote API needs a session.
 */
export default function QuotePage() {
  return (
    <>
      <Suspense fallback={<div className="h-16 border-b bg-card" aria-hidden="true" />}>
        <SiteHeader />
      </Suspense>
      <main id="main-content" className="flex flex-1 flex-col">
        <Suspense fallback={<PageLoading label="Đang tải trang…" />}>
          <RequireAuth>
            <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:py-10">
              <QuoteView />
            </div>
          </RequireAuth>
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
