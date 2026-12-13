'use client';

import { TriangleAlert } from 'lucide-react';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Shown when a page throws while rendering. The technical error is logged to the browser console
 * for developers; users only see a short Vietnamese explanation and a way to retry.
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main
      id="main-content"
      className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-danger-subtle text-danger-subtle-foreground">
        <TriangleAlert className="size-6" aria-hidden="true" />
      </span>
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight">Đã xảy ra lỗi</h1>
        <p className="text-muted-foreground">
          Trang chưa tải được. Vui lòng thử lại; nếu lỗi vẫn còn, hãy quay lại sau ít phút.
        </p>
        {error.digest !== undefined && (
          <p className="text-sm text-muted-foreground">
            Mã tham chiếu: <code className="font-mono">{error.digest}</code>
          </p>
        )}
      </div>
      <Button onClick={reset}>Thử lại</Button>
    </main>
  );
}
