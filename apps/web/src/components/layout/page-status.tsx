import { Loader2, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Full-page loading state; the text is announced to screen readers as a status. */
export function PageLoading({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-24 text-muted-foreground"
    >
      <Loader2 className="size-6 animate-spin" aria-hidden="true" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

/** Shown when the session could not be checked because the API did not answer. */
export function SessionUnavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-4 py-24 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-warning-subtle text-warning-subtle-foreground">
        <TriangleAlert className="size-6" aria-hidden="true" />
      </span>
      <div className="space-y-1">
        <h1 className="text-xl font-semibold">Chưa kiểm tra được phiên đăng nhập</h1>
        <p className="text-sm text-muted-foreground">
          Máy chủ CourtHub đang không phản hồi. Vui lòng kiểm tra kết nối rồi thử lại.
        </p>
      </div>
      <Button onClick={onRetry}>Thử lại</Button>
    </div>
  );
}
