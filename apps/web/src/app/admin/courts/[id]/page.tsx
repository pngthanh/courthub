import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageLoading } from '@/components/layout/page-status';
import { CourtDetailView } from '@/features/courts/court-detail-view';

export const metadata: Metadata = {
  title: 'Chi tiết sân',
};

/** The id is request data: it is read inside Suspense, as Cache Components require. */
async function CourtDetail({ params }: Pick<PageProps<'/admin/courts/[id]'>, 'params'>) {
  const { id } = await params;
  return <CourtDetailView id={id} />;
}

/** Staff read the court; admins also edit it (the view shows the forms by role). */
export default function CourtDetailPage({ params }: PageProps<'/admin/courts/[id]'>) {
  return (
    <Suspense fallback={<PageLoading label="Đang tải thông tin sân…" />}>
      <CourtDetail params={params} />
    </Suspense>
  );
}
