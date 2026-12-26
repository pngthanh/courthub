'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Loader2,
  Power,
  PowerOff,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
  Wrench,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSession } from '@/components/providers/auth-provider';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { FormAlert } from '@/components/ui/form-alert';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { SubmitButton } from '@/components/ui/submit-button';
import { Textarea } from '@/components/ui/textarea';
import { ApiError, ClientErrorCode } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { AdminPath, Role } from '@/lib/auth/roles';
import { formatDateTime } from '@/lib/format';
import { applyServerErrors } from '@/lib/forms/server-errors';
import { useFocusAfterSubmit } from '@/lib/forms/use-focus-after-submit';
import { zodResolver } from '@/lib/forms/zod-resolver';
import { CourtStatusBadge } from './court-badges';
import {
  COURT_DESCRIPTION_MAX,
  COURT_NAME_MAX,
  courtChanges,
  courtChangesSchema,
  sameCourtInfo,
  SORT_ORDER_MAX,
  toCourtFormValues,
} from './court-schema';
import {
  changeCourtStatus,
  type Court,
  CourtStatus,
  type HoldingBookings,
  holdingBookingsOf,
  updateCourt,
} from './courts-api';
import { HoldingBookingList } from './holding-bookings';
import { COURTS_QUERY_KEY, courtQueryKey, useCourt } from './use-courts';

function errorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : ClientErrorCode.UnknownError;
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium break-words">{children}</dd>
    </div>
  );
}

function StaleAlert({ onReload, reloading }: { onReload: () => void; reloading: boolean }) {
  return (
    <Alert variant="warning" role="alert">
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>Sân vừa được người khác cập nhật</AlertTitle>
      <AlertDescription>
        <p>
          Để không ghi đè thay đổi của họ, thay đổi của bạn chưa được lưu. Tải thông tin mới nhất
          rồi nhập lại thay đổi của bạn.
        </p>
        <Button type="button" variant="outline" size="sm" disabled={reloading} onClick={onReload}>
          <RefreshCw aria-hidden="true" />
          Tải thông tin mới nhất
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/**
 * Name, description and display order. The code never changes (it is on bookings).
 *
 * The form keeps the version its values were loaded from. A newer one (a colleague's save found
 * by a background refresh) is shown at once if nothing was typed; otherwise what was typed stays
 * and the Admin is told. A save sends the loaded version, so it can never overwrite a newer one.
 */
function EditCourtForm({
  court,
  onSaved,
  onReload,
  reloading,
}: {
  court: Court;
  onSaved: (court: Court) => void;
  /** Loads the newest version; undefined when that fails. */
  onReload: () => Promise<Court | undefined>;
  reloading: boolean;
}) {
  const [formError, setFormError] = useState<string>();
  const [refused, setRefused] = useState(false);
  const [loaded, setLoaded] = useState(court);
  const form = useForm({
    resolver: zodResolver(courtChangesSchema),
    // `values`, not `defaultValues`: the fields follow `loaded` when it changes.
    values: toCourtFormValues(loaded),
    mode: 'onTouched',
  });
  const { isDirty, isSubmitting } = form.formState;
  const focusAfterSubmit = useFocusAfterSubmit(form);

  // Newer, not just different: right after a save the page may still hold the version before it.
  const newer = Date.parse(court.updatedAt) > Date.parse(loaded.updatedAt);
  if (newer && (!isDirty || sameCourtInfo(court, loaded))) {
    // Nothing typed, or only the status changed: no typed value is lost or overwrites anything.
    // (State adjusted while rendering, as React recommends for state derived from props.)
    setLoaded(court);
  }
  const stale = refused || (newer && isDirty);

  const load = (next: Court) => {
    setFormError(undefined);
    setRefused(false);
    setLoaded(next);
    form.reset(toCourtFormValues(next));
  };
  const reload = async () => {
    const latest = await onReload();
    if (latest === undefined) {
      setFormError('Chưa tải được thông tin mới nhất. Vui lòng thử lại.');
      return;
    }
    load(latest);
  };

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(undefined);
    setRefused(false);
    const changes = courtChanges(loaded, values);
    if (Object.keys(changes).length === 1) {
      // Only spaces changed: nothing to save.
      load(loaded);
      return;
    }
    try {
      const saved = await updateCourt(court.id, changes);
      load(saved);
      onSaved(saved);
    } catch (error) {
      if (errorCode(error) === 'CONFLICT') {
        setRefused(true);
        return;
      }
      const result = applyServerErrors(error, {
        setError: form.setError,
        fields: ['name', 'description', 'sortOrder'],
      });
      setFormError(result.formMessage);
      focusAfterSubmit(result.firstField);
    }
  });

  return (
    <Form {...form}>
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="grid gap-5">
        <FormAlert message={formError} />
        {stale && <StaleAlert reloading={reloading} onReload={() => void reload()} />}
        <fieldset disabled={isSubmitting} className="m-0 grid min-w-0 gap-4 border-0 p-0">
          <legend className="sr-only">Sửa thông tin sân</legend>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tên sân</FormLabel>
                  <FormControl>
                    <Input autoComplete="off" maxLength={COURT_NAME_MAX + 20} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="sortOrder"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Thứ tự hiển thị</FormLabel>
                  <FormControl>
                    <Input
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={6}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>0–{SORT_ORDER_MAX.toLocaleString('vi-VN')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
          <FormField
            control={form.control}
            name="description"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Mô tả (không bắt buộc)</FormLabel>
                <FormControl>
                  <Textarea rows={3} maxLength={COURT_DESCRIPTION_MAX + 20} {...field} />
                </FormControl>
                <FormDescription>Để trống để xóa mô tả.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </fieldset>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={!isDirty || isSubmitting}
            onClick={() => {
              load(loaded);
            }}
          >
            <RotateCcw aria-hidden="true" />
            Hoàn tác
          </Button>
          <SubmitButton pending={isSubmitting} pendingLabel="Đang lưu…" disabled={!isDirty}>
            Lưu thay đổi
          </SubmitButton>
        </div>
      </form>
    </Form>
  );
}

/** Deactivate (refused while bookings hold the court) or reactivate, after a confirmation. */
function StatusCard({ court, onChanged }: { court: Court; onChanged: (court: Court) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [holding, setHolding] = useState<HoldingBookings>();
  const active = court.status === CourtStatus.Active;
  const next = active ? CourtStatus.Inactive : CourtStatus.Active;

  const mutation = useMutation({
    mutationFn: () => changeCourtStatus(court.id, next),
    onSuccess: (saved) => {
      setConfirming(false);
      setHolding(undefined);
      onChanged(saved);
    },
    onError: (error) => {
      setConfirming(false);
      setHolding(holdingBookingsOf(error, 'COURT_HAS_BOOKINGS'));
    },
  });
  const pending = mutation.isPending;
  const failure =
    mutation.isError && holding === undefined
      ? getErrorMessage(errorCode(mutation.error))
      : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Trạng thái hoạt động</CardTitle>
        <CardDescription>
          Sân ngừng hoạt động không nhận lịch đặt mới và không bị xóa: lịch sử đặt sân vẫn được giữ.
          Để đóng sân trong một khoảng thời gian, hãy dùng lịch bảo trì.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <FormAlert message={failure} />
        {holding !== undefined && (
          <HoldingBookingList
            testId="court-has-bookings"
            title="Chưa ngừng hoạt động được sân"
            explanation={`${holding.total} lịch đặt hiện tại hoặc sắp tới đang giữ sân này. Hãy hủy hoặc chuyển các lịch đó sang sân khác trước. Trạng thái sân chưa thay đổi.`}
            holding={holding}
          />
        )}
        <div>
          <Button
            variant={active ? 'outline' : 'default'}
            onClick={() => {
              mutation.reset();
              setHolding(undefined);
              setConfirming(true);
            }}
          >
            {active ? <PowerOff aria-hidden="true" /> : <Power aria-hidden="true" />}
            {active ? 'Ngừng hoạt động' : 'Hoạt động trở lại'}
          </Button>
        </div>
      </CardContent>

      <AlertDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open && !pending) {
            setConfirming(false);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {active ? `Ngừng hoạt động ${court.name}?` : `Cho ${court.name} hoạt động trở lại?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {active
                ? 'Khách sẽ không đặt được sân này nữa. Hệ thống từ chối nếu sân còn lịch đặt hiện tại hoặc sắp tới.'
                : 'Khách sẽ đặt được sân này trở lại, trừ các khung giờ bảo trì.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Hủy</AlertDialogCancel>
            <Button
              disabled={pending}
              aria-disabled={pending}
              onClick={() => {
                mutation.mutate();
              }}
            >
              {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {pending ? 'Đang lưu…' : active ? 'Ngừng hoạt động' : 'Hoạt động trở lại'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function DetailSkeleton() {
  return (
    <div role="status" className="grid gap-4">
      <span className="sr-only">Đang tải thông tin sân…</span>
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

/** /admin/courts/[id]: a court; admins edit it and change its status, staff only read it. */
export function CourtDetailView({ id }: { id: string }) {
  const query = useCourt(id);
  const queryClient = useQueryClient();
  const { user } = useSession();
  const created = useSearchParams().get('created') === '1';
  const [notice, setNotice] = useState<string>();
  const isAdmin = user?.role === Role.Admin;

  const back = (
    <Button variant="ghost" size="sm" asChild className="-ml-3">
      <Link href={AdminPath.Courts}>
        <ArrowLeft aria-hidden="true" />
        Danh sách sân
      </Link>
    </Button>
  );

  if (query.isPending) {
    return (
      <div className="space-y-6">
        {back}
        <DetailSkeleton />
      </div>
    );
  }
  // Only a court never loaded: a refresh that fails keeps the page and the values being typed.
  if (query.data === undefined) {
    const code = errorCode(query.error);
    return (
      <div className="space-y-6">
        {back}
        <Alert variant="danger">
          <AlertTitle>
            {code === 'NOT_FOUND' ? 'Không tìm thấy sân' : 'Chưa tải được sân'}
          </AlertTitle>
          <AlertDescription>
            <p>
              {code === 'NOT_FOUND'
                ? 'Sân không tồn tại hoặc đường dẫn không đúng.'
                : getErrorMessage(code)}
            </p>
            {code !== 'NOT_FOUND' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void query.refetch()}
                disabled={query.isFetching}
              >
                <RefreshCw aria-hidden="true" />
                Thử lại
              </Button>
            )}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const court = query.data;
  const saved = (next: Court, message: string) => {
    queryClient.setQueryData(courtQueryKey(next.id), next);
    void queryClient.invalidateQueries({ queryKey: COURTS_QUERY_KEY, exact: false });
    setNotice(message);
  };
  const reload = async () => {
    setNotice(undefined);
    const result = await query.refetch();
    return result.isSuccess ? result.data : undefined;
  };

  return (
    <div className="space-y-6">
      {back}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold tracking-tight break-words sm:text-3xl">{court.name}</h1>
        <span className="font-mono text-sm text-muted-foreground">{court.code}</span>
        <CourtStatusBadge status={court.status} />
      </div>
      <FormAlert
        message={notice ?? (created ? `Đã tạo sân ${court.code}.` : undefined)}
        variant="success"
      />

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <Card>
          <CardHeader>
            <CardTitle>Thông tin sân</CardTitle>
            <CardDescription>Mã sân cố định sau khi tạo.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <DetailRow label="Mã sân">
                <span className="font-mono">{court.code}</span>
              </DetailRow>
              <DetailRow label="Mô tả">{court.description ?? '—'}</DetailRow>
              <DetailRow label="Thứ tự hiển thị">{court.sortOrder}</DetailRow>
              <DetailRow label="Ngày tạo">{formatDateTime(court.createdAt)}</DetailRow>
              <DetailRow label="Cập nhật lần cuối">{formatDateTime(court.updatedAt)}</DetailRow>
            </dl>
            <Button variant="outline" size="sm" asChild className="mt-4">
              <Link href={`${AdminPath.Maintenance}?courtId=${court.id}`}>
                <Wrench aria-hidden="true" />
                Lịch bảo trì của sân
              </Link>
            </Button>
          </CardContent>
        </Card>

        {isAdmin && (
          <div className="grid gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Sửa thông tin</CardTitle>
                <CardDescription>
                  Nếu người khác vừa lưu thay đổi, hệ thống sẽ không ghi đè mà yêu cầu bạn tải lại.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <EditCourtForm
                  court={court}
                  reloading={query.isFetching}
                  onReload={reload}
                  onSaved={(next) => {
                    saved(next, 'Đã lưu thông tin sân.');
                  }}
                />
              </CardContent>
            </Card>
            <StatusCard
              key={`status-${court.status}`}
              court={court}
              onChanged={(next) => {
                saved(
                  next,
                  next.status === CourtStatus.Active
                    ? 'Sân đã hoạt động trở lại.'
                    : 'Sân đã ngừng hoạt động.',
                );
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
