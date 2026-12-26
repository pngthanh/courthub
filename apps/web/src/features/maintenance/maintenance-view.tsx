'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ban, CalendarClock, Loader2, RefreshCw, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ListPager } from '@/components/layout/list-pager';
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
import { Badge } from '@/components/ui/badge';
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
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { SubmitButton } from '@/components/ui/submit-button';
import { type Court, CourtStatus, holdingBookingsOf } from '@/features/courts/courts-api';
import { HoldingBookingList } from '@/features/courts/holding-bookings';
import { useAllCourts } from '@/features/courts/use-courts';
import { ApiError, ClientErrorCode } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { AdminPath, Role } from '@/lib/auth/roles';
import { formatDateTime } from '@/lib/format';
import { applyServerErrors } from '@/lib/forms/server-errors';
import { useFocusAfterSubmit } from '@/lib/forms/use-focus-after-submit';
import { zodResolver } from '@/lib/forms/zod-resolver';
import { useBookingHours } from '@/features/pricing/use-booking-hours';
import { formatWindow, isCalendarDate, MAX_YEAR, MIN_YEAR, slotOptions } from '@/lib/vietnam-time';
import {
  cancelMaintenance,
  createMaintenance,
  earliestStartOf,
  isMaintenanceState,
  MAINTENANCE_STATE_LABEL,
  MAINTENANCE_STATES,
  type Maintenance,
  type MaintenanceListParams,
  MaintenanceState,
  overlappingWindowsOf,
} from './maintenance-api';
import { maintenanceListHref, readMaintenanceListParams } from './maintenance-list-params';
import {
  type MaintenanceFormValues,
  maintenanceSchema,
  REASON_MAX,
  toNewMaintenance,
} from './maintenance-schema';
import { MAINTENANCES_QUERY_KEY, useMaintenanceList } from './use-maintenances';

const START_OPTIONS = slotOptions(0, 1410);
const END_OPTIONS = slotOptions(0, 1440);

const STATE_VARIANT: Readonly<Record<MaintenanceState, 'info' | 'warning' | 'neutral'>> = {
  SCHEDULED: 'info',
  IN_PROGRESS: 'warning',
  COMPLETED: 'neutral',
  CANCELLED: 'neutral',
};

function errorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : ClientErrorCode.UnknownError;
}

function StateBadge({ state }: { state: MaintenanceState }) {
  return <Badge variant={STATE_VARIANT[state]}>{MAINTENANCE_STATE_LABEL[state]}</Badge>;
}

function courtLabel(court: Pick<Court, 'code' | 'name'> & { status?: CourtStatus }): string {
  const inactive = court.status === CourtStatus.Inactive ? ' (ngừng hoạt động)' : '';
  return `${court.code} · ${court.name}${inactive}`;
}

function canCancel(window: Maintenance): boolean {
  return (
    window.state === MaintenanceState.Scheduled || window.state === MaintenanceState.InProgress
  );
}

/** Why a new window was refused, with what it collides with. */
interface Refusal {
  message?: string;
  overlaps?: { id: string; startAt: string; endAt: string }[];
  holding?: ReturnType<typeof holdingBookingsOf>;
}

function CreateMaintenanceForm({
  courts,
  today,
  defaultCourtId,
  onSubmitting,
  onCreated,
}: {
  courts: Court[];
  /** Today in Vietnam, by the server's clock: the default date of a new window. */
  today: string;
  defaultCourtId?: string;
  onSubmitting: () => void;
  onCreated: (created: Maintenance) => void;
}) {
  const [refusal, setRefusal] = useState<Refusal>({});
  const empty: MaintenanceFormValues = {
    courtId: defaultCourtId ?? '',
    startDate: today,
    startMinute: '',
    endDate: today,
    endMinute: '',
    reason: '',
  };
  const form = useForm({
    resolver: zodResolver(maintenanceSchema),
    defaultValues: empty,
    mode: 'onTouched',
  });
  const { isSubmitting } = form.formState;
  const focusAfterSubmit = useFocusAfterSubmit(form);

  const onSubmit = form.handleSubmit(async (values) => {
    setRefusal({});
    onSubmitting();
    try {
      const created = await createMaintenance(toNewMaintenance(values));
      form.reset({ ...empty, courtId: values.courtId });
      onCreated(created);
    } catch (error) {
      const overlaps = overlappingWindowsOf(error);
      if (overlaps !== undefined) {
        setRefusal({ overlaps });
        return;
      }
      const holding = holdingBookingsOf(error, 'MAINTENANCE_BOOKING_CONFLICT');
      if (holding !== undefined) {
        setRefusal({ holding });
        return;
      }
      const earliest = earliestStartOf(error);
      if (earliest !== undefined) {
        setRefusal({
          message: `Không thể tạo bảo trì bắt đầu trong quá khứ. Giờ bắt đầu sớm nhất lúc này là ${formatDateTime(earliest)}.`,
        });
        focusAfterSubmit('startMinute');
        return;
      }
      const result = applyServerErrors(error, {
        setError: form.setError,
        fields: ['courtId', 'reason'],
        codeFields: { NOT_FOUND: 'courtId' },
        codeMessages: { NOT_FOUND: 'Sân này không còn tồn tại. Hãy tải lại trang.' },
      });
      setRefusal({ message: result.formMessage });
      focusAfterSubmit(result.firstField);
    }
  });

  return (
    <Form {...form}>
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="grid gap-5">
        <FormAlert message={refusal.message} />
        {refusal.overlaps !== undefined && (
          <Alert variant="danger" role="alert" data-testid="maintenance-overlap">
            <CalendarClock aria-hidden="true" />
            <AlertTitle>Trùng với lịch bảo trì khác của sân</AlertTitle>
            <AlertDescription>
              <p>
                Sân đã có bảo trì trong khoảng thời gian này. Các khung liền kề (kết thúc đúng lúc
                khung kia bắt đầu) vẫn hợp lệ.
              </p>
              {refusal.overlaps.length > 0 && (
                <ul className="mt-1 list-disc pl-5">
                  {refusal.overlaps.map((window) => (
                    <li key={window.id}>{formatWindow(window.startAt, window.endAt)}</li>
                  ))}
                </ul>
              )}
            </AlertDescription>
          </Alert>
        )}
        {refusal.holding !== undefined && (
          <HoldingBookingList
            testId="maintenance-booking-conflict"
            title="Trùng với lịch đặt đang giữ sân"
            explanation={`${refusal.holding.total} lịch đặt đang giữ sân trong khoảng thời gian này. Hãy chọn giờ khác, hoặc hủy hay chuyển các lịch đó trước.`}
            holding={refusal.holding}
          />
        )}
        <fieldset disabled={isSubmitting} className="m-0 grid min-w-0 gap-4 border-0 p-0">
          <legend className="sr-only">Khung bảo trì mới</legend>
          <FormField
            control={form.control}
            name="courtId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Sân</FormLabel>
                <FormControl>
                  <NativeSelect {...field}>
                    <option value="">Chọn sân</option>
                    {courts.map((court) => (
                      <option key={court.id} value={court.id}>
                        {courtLabel(court)}
                      </option>
                    ))}
                  </NativeSelect>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="startDate"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Ngày bắt đầu</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="startMinute"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Giờ bắt đầu</FormLabel>
                  <FormControl>
                    <NativeSelect {...field}>
                      <option value="">Chọn giờ</option>
                      {START_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="endDate"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Ngày kết thúc</FormLabel>
                  <FormControl>
                    <Input type="date" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="endMinute"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Giờ kết thúc</FormLabel>
                  <FormControl>
                    <NativeSelect {...field}>
                      <option value="">Chọn giờ</option>
                      {END_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormControl>
                  <FormDescription>24:00 là nửa đêm cuối ngày kết thúc.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
          <FormField
            control={form.control}
            name="reason"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Lý do</FormLabel>
                <FormControl>
                  <Input autoComplete="off" maxLength={REASON_MAX + 20} {...field} />
                </FormControl>
                <FormDescription>
                  Chỉ nhân viên và quản trị viên xem được. Tối đa {REASON_MAX} ký tự.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </fieldset>
        <div className="flex justify-end">
          <SubmitButton pending={isSubmitting} pendingLabel="Đang lưu…">
            Lên lịch bảo trì
          </SubmitButton>
        </div>
      </form>
    </Form>
  );
}

/**
 * The date filter. While it has the focus it shows what is being typed; the list changes only
 * for a complete date (or an emptied field). Leaving it shows the date in the address again.
 */
function DateFilter({
  date,
  onChange,
}: {
  date: string | undefined;
  onChange: (date: string | undefined) => void;
}) {
  const [typed, setTyped] = useState<string>();
  return (
    <Input
      id="maintenance-date-filter"
      type="date"
      min={`${MIN_YEAR}-01-01`}
      max={`${MAX_YEAR}-12-31`}
      value={typed ?? date ?? ''}
      onChange={(event) => {
        const { value } = event.target;
        setTyped(value);
        if (value === '' || isCalendarDate(value)) {
          onChange(value === '' ? undefined : value);
        }
      }}
      onBlur={() => {
        setTyped(undefined);
      }}
    />
  );
}

function Filters({ params, courts }: { params: MaintenanceListParams; courts: Court[] }) {
  const router = useRouter();
  const go = (next: Partial<MaintenanceListParams>) => {
    router.push(maintenanceListHref(AdminPath.Maintenance, { ...params, ...next, page: 1 }));
  };
  const filtered =
    params.courtId !== undefined || params.date !== undefined || params.state !== undefined;

  return (
    <form
      role="search"
      aria-label="Lọc lịch bảo trì"
      onSubmit={(event) => {
        event.preventDefault();
      }}
      className="grid gap-3 sm:grid-cols-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end"
    >
      <div className="grid gap-2">
        <Label htmlFor="maintenance-court-filter">Lọc theo sân</Label>
        <NativeSelect
          id="maintenance-court-filter"
          value={params.courtId ?? ''}
          onChange={(event) => {
            go({ courtId: event.target.value === '' ? undefined : event.target.value });
          }}
        >
          <option value="">Tất cả sân</option>
          {courts.map((court) => (
            <option key={court.id} value={court.id}>
              {courtLabel(court)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="maintenance-date-filter">Lọc theo ngày</Label>
        <DateFilter
          date={params.date}
          onChange={(date) => {
            go({ date });
          }}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="maintenance-state-filter">Lọc theo trạng thái</Label>
        <NativeSelect
          id="maintenance-state-filter"
          value={params.state ?? ''}
          onChange={(event) => {
            const value = event.target.value;
            go({ state: isMaintenanceState(value) ? value : undefined });
          }}
        >
          <option value="">Tất cả trạng thái</option>
          {MAINTENANCE_STATES.map((state) => (
            <option key={state} value={state}>
              {MAINTENANCE_STATE_LABEL[state]}
            </option>
          ))}
        </NativeSelect>
      </div>
      {filtered && (
        <Button
          variant="ghost"
          asChild
          className="sm:col-span-3 sm:justify-self-start lg:col-span-1"
        >
          <Link href={AdminPath.Maintenance}>
            <X aria-hidden="true" />
            Xóa bộ lọc
          </Link>
        </Button>
      )}
    </form>
  );
}

function CancelButton({ window, onCancel }: { window: Maintenance; onCancel: () => void }) {
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={onCancel}
      aria-label={`Hủy bảo trì ${window.court.code} ${formatWindow(window.startAt, window.endAt)}`}
    >
      <Ban aria-hidden="true" />
      Hủy
    </Button>
  );
}

function MaintenanceTable({
  items,
  canManage,
  onCancel,
}: {
  items: Maintenance[];
  canManage: boolean;
  onCancel: (window: Maintenance) => void;
}) {
  return (
    <div className="hidden overflow-x-auto rounded-lg border bg-card md:block">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Lịch bảo trì</caption>
        <thead className="border-b bg-muted/60 text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">
              Sân
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Thời gian
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Lý do
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Trạng thái
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Người tạo
            </th>
            {canManage && (
              <th scope="col" className="px-4 py-3 font-medium">
                <span className="sr-only">Thao tác</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {items.map((window) => (
            <tr
              key={window.id}
              className="border-b last:border-b-0"
              data-maintenance-id={window.id}
            >
              <td className="px-4 py-3">
                <span className="font-mono font-semibold">{window.court.code}</span>
                <span className="block text-muted-foreground">{window.court.name}</span>
              </td>
              <td className="px-4 py-3 tabular-nums">
                {formatWindow(window.startAt, window.endAt)}
              </td>
              <td className="max-w-64 px-4 py-3 break-words">{window.reason}</td>
              <td className="px-4 py-3">
                <StateBadge state={window.state} />
                {window.cancelledAt !== null && (
                  <span className="block text-xs text-muted-foreground">
                    lúc {formatDateTime(window.cancelledAt)}
                  </span>
                )}
              </td>
              <td className="px-4 py-3">{window.createdBy.fullName}</td>
              {canManage && (
                <td className="px-4 py-3 text-right">
                  {canCancel(window) && (
                    <CancelButton
                      window={window}
                      onCancel={() => {
                        onCancel(window);
                      }}
                    />
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MaintenanceCards({
  items,
  canManage,
  onCancel,
}: {
  items: Maintenance[];
  canManage: boolean;
  onCancel: (window: Maintenance) => void;
}) {
  return (
    <ul className="grid gap-3 md:hidden" aria-label="Lịch bảo trì">
      {items.map((window) => (
        <li
          key={window.id}
          data-maintenance-id={window.id}
          className="grid gap-2 rounded-lg border bg-card p-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium">
                <span className="font-mono">{window.court.code}</span> · {window.court.name}
              </p>
              <p className="text-sm tabular-nums">{formatWindow(window.startAt, window.endAt)}</p>
            </div>
            <StateBadge state={window.state} />
          </div>
          <p className="text-sm break-words text-muted-foreground">{window.reason}</p>
          <p className="text-xs text-muted-foreground">
            Tạo bởi {window.createdBy.fullName}
            {window.cancelledAt !== null && ` · Hủy lúc ${formatDateTime(window.cancelledAt)}`}
          </p>
          {canManage && canCancel(window) && (
            <div>
              <CancelButton
                window={window}
                onCancel={() => {
                  onCancel(window);
                }}
              />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function Results({
  params,
  canManage,
  onCancel,
}: {
  params: MaintenanceListParams;
  canManage: boolean;
  onCancel: (window: Maintenance) => void;
}) {
  const list = useMaintenanceList(params);

  if (list.isPending) {
    return (
      <div role="status" className="grid gap-3">
        <span className="sr-only">Đang tải lịch bảo trì…</span>
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} className="h-14 w-full" />
        ))}
      </div>
    );
  }
  if (list.isError) {
    return (
      <Alert variant="danger">
        <AlertTitle>Chưa tải được lịch bảo trì</AlertTitle>
        <AlertDescription>
          <p>{getErrorMessage(errorCode(list.error))}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void list.refetch()}
            disabled={list.isFetching}
          >
            <RefreshCw aria-hidden="true" />
            Thử lại
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const { items, pagination } = list.data;
  const filtered =
    params.courtId !== undefined || params.date !== undefined || params.state !== undefined;

  return (
    <div className="grid gap-4" aria-busy={list.isPlaceholderData}>
      <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
        {list.isPlaceholderData
          ? 'Đang tải…'
          : `Tìm thấy ${pagination.totalItems.toLocaleString('vi-VN')} lịch bảo trì.`}
      </p>
      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card px-4 py-10 text-center">
          <p className="font-medium">
            {pagination.totalItems > 0
              ? 'Trang này không có lịch bảo trì nào.'
              : filtered
                ? 'Không có lịch bảo trì nào khớp với bộ lọc.'
                : 'Chưa có lịch bảo trì nào.'}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {pagination.totalItems > 0
              ? 'Bấm “Trang trước” để về trang cuối có dữ liệu.'
              : filtered
                ? 'Thử chọn ngày hoặc sân khác, hoặc xóa bộ lọc.'
                : 'Các khung bảo trì đã tạo, kể cả đã hủy, sẽ hiện ở đây.'}
          </p>
        </div>
      ) : (
        <>
          <MaintenanceTable items={items} canManage={canManage} onCancel={onCancel} />
          <MaintenanceCards items={items} canManage={canManage} onCancel={onCancel} />
        </>
      )}
      <ListPager
        page={params.page}
        totalPages={pagination.totalPages}
        hrefFor={(page) => maintenanceListHref(AdminPath.Maintenance, { ...params, page })}
      />
    </div>
  );
}

/**
 * /admin/maintenance: maintenance windows of every court, newest first. Admins schedule and
 * cancel windows; staff see them read-only. Cancelled windows stay in the history.
 */
export function MaintenanceView() {
  const search = useSearchParams();
  const params = readMaintenanceListParams(new URLSearchParams(search.toString()));
  const { user } = useSession();
  const canManage = user?.role === Role.Admin;
  const courts = useAllCourts();
  const hours = useBookingHours();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string>();
  const [cancelling, setCancelling] = useState<Maintenance>();

  const cancel = useMutation({
    mutationFn: (id: string) => cancelMaintenance(id),
    onSuccess: (cancelled) => {
      setCancelling(undefined);
      setNotice(
        `Đã hủy bảo trì ${cancelled.court.code} ${formatWindow(cancelled.startAt, cancelled.endAt)}.`,
      );
      void queryClient.invalidateQueries({ queryKey: MAINTENANCES_QUERY_KEY, exact: false });
    },
    onError: () => {
      setCancelling(undefined);
      void queryClient.invalidateQueries({ queryKey: MAINTENANCES_QUERY_KEY, exact: false });
    },
  });
  const courtList = courts.data?.items ?? [];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Bảo trì sân</h1>
        <p className="text-muted-foreground">
          Trong khung bảo trì, sân không nhận lịch đặt. Giờ theo giờ Việt Nam, bước 30 phút; khung
          [bắt đầu, kết thúc) nên hai khung liền kề không trùng nhau.
        </p>
      </div>

      <FormAlert message={notice} variant="success" />
      <FormAlert message={cancel.isError ? getErrorMessage(errorCode(cancel.error)) : undefined} />

      {canManage && (
        <Card>
          <CardHeader>
            <CardTitle>Lên lịch bảo trì</CardTitle>
            <CardDescription>
              Hệ thống từ chối khung trùng với bảo trì khác của sân hoặc với lịch đặt đang giữ sân.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {courts.isPending || hours.isPending ? (
              <Skeleton className="h-40 w-full" />
            ) : courts.data === undefined || hours.data === undefined ? (
              // Only data never loaded: a refresh that fails keeps the form being filled in.
              <FormAlert message={getErrorMessage(errorCode(courts.error ?? hours.error))} />
            ) : (
              <CreateMaintenanceForm
                courts={courtList}
                today={hours.data.today}
                defaultCourtId={params.courtId}
                onSubmitting={() => {
                  setNotice(undefined);
                }}
                onCreated={(created) => {
                  setNotice(
                    `Đã lên lịch bảo trì ${created.court.code} ${formatWindow(created.startAt, created.endAt)}.`,
                  );
                  void queryClient.invalidateQueries({
                    queryKey: MAINTENANCES_QUERY_KEY,
                    exact: false,
                  });
                }}
              />
            )}
          </CardContent>
        </Card>
      )}

      <Card className="py-4">
        <CardContent className="px-4">
          <Filters params={params} courts={courtList} />
        </CardContent>
      </Card>

      <Results
        params={params}
        canManage={canManage}
        onCancel={(window) => {
          setNotice(undefined);
          cancel.reset();
          setCancelling(window);
        }}
      />

      <AlertDialog
        open={cancelling !== undefined}
        onOpenChange={(open) => {
          if (!open && !cancel.isPending) {
            setCancelling(undefined);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hủy khung bảo trì này?</AlertDialogTitle>
            <AlertDialogDescription>
              {cancelling !== undefined &&
                `${courtLabel(cancelling.court)}, ${formatWindow(cancelling.startAt, cancelling.endAt)}. `}
              Sân sẽ nhận lịch đặt lại trong khoảng thời gian này. Khung đã hủy vẫn được giữ trong
              lịch sử.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancel.isPending}>Không hủy</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={cancel.isPending}
              aria-disabled={cancel.isPending}
              onClick={() => {
                if (cancelling !== undefined) {
                  cancel.mutate(cancelling.id);
                }
              }}
            >
              {cancel.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {cancel.isPending ? 'Đang hủy…' : 'Hủy bảo trì'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
