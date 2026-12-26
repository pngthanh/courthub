import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageLoading } from '@/components/layout/page-status';
import { CourtListView } from '@/features/courts/court-list-view';

export const metadata: Metadata = {
  title: 'Sân',
};

/** Staff and admins (the admin layout checks the role); only admins see the changes. */
export default function AdminCourtsPage() {
  return (
    // The filters live in the address; reading them needs a Suspense boundary.
    <Suspense fallback={<PageLoading label="Đang tải danh sách sân…" />}>
      <CourtListView />
    </Suspense>
  );
}
