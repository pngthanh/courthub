import type { Metadata } from 'next';
import { RequireAuth } from '@/components/auth/require-auth';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { AccountView } from '@/features/account/account-view';

export const metadata: Metadata = {
  title: 'Tài khoản của tôi',
};

export default function AccountPage() {
  return (
    <>
      <SiteHeader />
      <main id="main-content" className="flex flex-1 flex-col">
        <RequireAuth>
          <AccountView />
        </RequireAuth>
      </main>
      <SiteFooter />
    </>
  );
}
