import type { Metadata } from 'next';
import { RequireAuth } from '@/components/auth/require-auth';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { AdminOverview } from '@/features/admin/admin-overview';
import { Role } from '@/lib/auth/roles';

export const metadata: Metadata = {
  title: 'Quản trị',
};

const STAFF_ROLES = [Role.Staff, Role.Admin] as const;

export default function AdminPage() {
  return (
    <>
      <SiteHeader />
      <main id="main-content" className="flex flex-1 flex-col">
        <RequireAuth roles={STAFF_ROLES}>
          <AdminOverview />
        </RequireAuth>
      </main>
      <SiteFooter />
    </>
  );
}
