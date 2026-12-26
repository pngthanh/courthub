import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RequireAuth } from '@/components/auth/require-auth';
import { PageLoading } from '@/components/layout/page-status';
import { HolidaysView } from '@/features/pricing/holidays-view';
import { Role } from '@/lib/auth/roles';

export const metadata: Metadata = {
  title: 'Ngày lễ',
};

const ADMIN_ONLY = [Role.Admin] as const;

export default function HolidaysPage() {
  return (
    <RequireAuth roles={ADMIN_ONLY}>
      {/* The year lives in the address; reading it needs a Suspense boundary. */}
      <Suspense fallback={<PageLoading label="Đang tải danh sách ngày lễ…" />}>
        <HolidaysView />
      </Suspense>
    </RequireAuth>
  );
}
