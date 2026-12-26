import type { Metadata } from 'next';
import { RequireAuth } from '@/components/auth/require-auth';
import { CreateCourtForm } from '@/features/courts/create-court-form';
import { Role } from '@/lib/auth/roles';

export const metadata: Metadata = {
  title: 'Thêm sân',
};

const ADMIN_ONLY = [Role.Admin] as const;

export default function NewCourtPage() {
  return (
    <RequireAuth roles={ADMIN_ONLY}>
      <CreateCourtForm />
    </RequireAuth>
  );
}
