import type { Metadata } from 'next';
import { RequireAuth } from '@/components/auth/require-auth';
import { PricesView } from '@/features/pricing/prices-view';
import { Role } from '@/lib/auth/roles';

export const metadata: Metadata = {
  title: 'Bảng giá',
};

const ADMIN_ONLY = [Role.Admin] as const;

export default function PricesPage() {
  return (
    <RequireAuth roles={ADMIN_ONLY}>
      <PricesView />
    </RequireAuth>
  );
}
