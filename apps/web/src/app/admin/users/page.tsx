import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RequireAuth } from '@/components/auth/require-auth';
import { PageLoading } from '@/components/layout/page-status';
import { UserListView } from '@/features/admin-users/user-list-view';
import { Role } from '@/lib/auth/roles';

export const metadata: Metadata = {
  title: 'Người dùng',
};

const ADMIN_ONLY = [Role.Admin] as const;

export default function AdminUsersPage() {
  return (
    <RequireAuth roles={ADMIN_ONLY}>
      {/* The filters live in the address; reading them needs a Suspense boundary. */}
      <Suspense fallback={<PageLoading label="Đang tải danh sách người dùng…" />}>
        <UserListView />
      </Suspense>
    </RequireAuth>
  );
}
