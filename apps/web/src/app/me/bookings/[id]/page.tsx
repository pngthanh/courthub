import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CustomerPage } from '@/components/layout/customer-page';
import { PageLoading } from '@/components/layout/page-status';
import { BookingDetailView } from '@/features/bookings/booking-detail-view';

export const metadata: Metadata = {
  title: 'Chi tiết lượt đặt',
};

/** The id is request data: it is read inside Suspense, as Cache Components require. */
async function Detail({ params }: Pick<PageProps<'/me/bookings/[id]'>, 'params'>) {
  const { id } = await params;
  return <BookingDetailView id={id} />;
}

export default function MyBookingPage({ params }: PageProps<'/me/bookings/[id]'>) {
  return (
    <CustomerPage loadingLabel="Đang tải lượt đặt…">
      <Suspense fallback={<PageLoading label="Đang tải lượt đặt…" />}>
        <Detail params={params} />
      </Suspense>
    </CustomerPage>
  );
}
