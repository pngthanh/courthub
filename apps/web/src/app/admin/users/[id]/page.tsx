import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RequireAuth } from '@/components/auth/require-auth';
import { PageLoading } from '@/components/layout/page-status';
import { UserDetailView } from '@/features/admin-users/user-detail-view';
import { Role } from '@/lib/auth/roles';

export const metadata: Metadata = {
  title: 'Chi tiết tài khoản',
};

const ADMIN_ONLY = [Role.Admin] as const;

/** The id is request data: it is read inside Suspense, as Cache Components require. */
async function UserDetail({ params }: Pick<PageProps<'/admin/users/[id]'>, 'params'>) {
  const { id } = await params;
  return <UserDetailView id={id} />;
}

export default function UserDetailPage({ params }: PageProps<'/admin/users/[id]'>) {
  return (
    <RequireAuth roles={ADMIN_ONLY}>
      <Suspense fallback={<PageLoading label="Đang tải thông tin tài khoản…" />}>
        <UserDetail params={params} />
      </Suspense>
    </RequireAuth>
  );
}
