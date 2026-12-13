import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = {
  title: 'Không tìm thấy trang',
};

export default function NotFound() {
  return (
    <main
      id="main-content"
      className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center"
    >
      <Logo />
      <div className="space-y-2">
        <p className="text-sm font-semibold text-primary">Lỗi 404</p>
        <h1 className="text-2xl font-bold tracking-tight">Không tìm thấy trang</h1>
        <p className="text-muted-foreground">
          Đường dẫn có thể đã thay đổi hoặc không còn tồn tại.
        </p>
      </div>
      <Button asChild>
        <Link href="/">Về trang chủ</Link>
      </Button>
    </main>
  );
}
