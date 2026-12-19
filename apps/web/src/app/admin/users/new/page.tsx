import type { Metadata } from 'next';
import { RequireAuth } from '@/components/auth/require-auth';
import { CreateStaffForm } from '@/features/admin-users/create-staff-form';
import { Role } from '@/lib/auth/roles';

export const metadata: Metadata = {
  title: 'Tạo tài khoản nhân viên',
};

const ADMIN_ONLY = [Role.Admin] as const;

export default function NewStaffPage() {
  return (
    <RequireAuth roles={ADMIN_ONLY}>
      <CreateStaffForm />
    </RequireAuth>
  );
}
