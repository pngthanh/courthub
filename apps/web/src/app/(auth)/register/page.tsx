import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthCard, AuthFormSkeleton } from '@/components/auth/auth-card';
import { RegisterForm } from '@/features/auth/register-form';

export const metadata: Metadata = {
  title: 'Đăng ký',
};

export default function RegisterPage() {
  return (
    <AuthCard
      title="Tạo tài khoản"
      description="Đăng ký miễn phí để đặt sân trực tuyến và quản lý lịch chơi."
    >
      <Suspense fallback={<AuthFormSkeleton fields={5} />}>
        <RegisterForm />
      </Suspense>
    </AuthCard>
  );
}
