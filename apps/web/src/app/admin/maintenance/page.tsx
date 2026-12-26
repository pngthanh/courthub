import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageLoading } from '@/components/layout/page-status';
import { MaintenanceView } from '@/features/maintenance/maintenance-view';

export const metadata: Metadata = {
  title: 'Bảo trì sân',
};

/** Staff and admins (the admin layout checks the role); only admins schedule and cancel. */
export default function MaintenancePage() {
  return (
    <Suspense fallback={<PageLoading label="Đang tải lịch bảo trì…" />}>
      <MaintenanceView />
    </Suspense>
  );
}
