'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarX2, Loader2, RefreshCw, RotateCcw, TriangleAlert } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type Control, type FieldPath, useForm } from 'react-hook-form';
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
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { SubmitButton } from '@/components/ui/submit-button';
import { ApiError, ClientErrorCode } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { formatDateTime, formatMinuteOfDay, formatTimeRange } from '@/lib/format';
import { applyServerErrors } from '@/lib/forms/server-errors';
import { useFocusAfterSubmit } from '@/lib/forms/use-focus-after-submit';
import { zodResolver } from '@/lib/forms/zod-resolver';
import {
  BOOKING_STATUS_LABEL,
  DAY_TYPE_LABEL,
  type FacilitySettings,
  fetchSettings,
  type OpeningHoursConflict,
  openingHoursConflictOf,
  type SettingsChanges,
  uncoveredDayTypesOf,
  updateSettings,
} from './settings-api';
import {
  changedValues,
  CLOSE_OPTIONS,
  DURATION_OPTIONS,
  LIMITS,
  OPEN_OPTIONS,
  type SettingsFormValues,
  type SettingsOutput,
  settingsSchema,
  toFormValues,
} from './settings-schema';

export const SETTINGS_QUERY_KEY = ['admin', 'settings'] as const;

const FIELDS: readonly FieldPath<SettingsFormValues>[] = [
  'name',
  'address',
  'phone',
  'openMinute',
  'closeMinute',
  'minDurationMinutes',
  'maxDurationMinutes',
  'minLeadMinutes',
  'maxAdvanceDays',
  'maxPendingPerCustomer',
  'depositPercent',
  'holdMinutes',
  'cancelCutoffHours',
  'earlyCheckInMinutes',
  'noShowGraceMinutes',
];

function errorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : ClientErrorCode.UnknownError;
}

/** A group of related settings: a fieldset with a visible legend and a short explanation. */
function Group({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="m-0 grid min-w-0 gap-4 border-0 border-t p-0 pt-6 first:border-t-0 first:pt-0">
      <div className="space-y-1">
        <legend className="text-base font-semibold">{title}</legend>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function NumberField({
  name,
  label,
  unit,
  control,
}: {
  name: keyof typeof LIMITS;
  label: string;
  unit: string;
  control: Control<SettingsFormValues, unknown, SettingsOutput>;
}) {
  const { min, max } = LIMITS[name];
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            {/* A text field with the numeric keypad: a number input changes its value on a scroll
                of the mouse wheel and accepts "e" or "-", and the rules are checked anyway. */}
            <Input type="text" inputMode="numeric" autoComplete="off" maxLength={4} {...field} />
          </FormControl>
          <FormDescription>
            Từ {min} đến {max}
            {unit === '%' ? '%' : ` ${unit}`}.
          </FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function SelectField({
  name,
  label,
  description,
  options,
  control,
}: {
  name: keyof typeof LIMITS;
  label: string;
  description: string;
  options: readonly { value: string; label: string }[];
  control: Control<SettingsFormValues, unknown, SettingsOutput>;
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <NativeSelect {...field}>
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
          </FormControl>
          <FormDescription>{description}</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** OPENING_HOURS_CONFLICT: the bookings to move or cancel before the hours can change. */
function ConflictList({ conflict }: { conflict: OpeningHoursConflict }) {
  const hidden = conflict.total - conflict.bookings.length;
  return (
    <Alert variant="danger" role="alert" data-testid="opening-hours-conflict">
      <CalendarX2 aria-hidden="true" />
      <AlertTitle>Chưa đổi được giờ mở cửa</AlertTitle>
      <AlertDescription>
        <p>
          {conflict.total} lịch đặt sắp tới sẽ nằm ngoài giờ mở cửa mới. Hãy dời hoặc hủy các lịch
          này trước, rồi lưu lại. Cấu hình hiện tại chưa thay đổi.
        </p>
        <ul className="mt-2 grid w-full gap-2">
          {conflict.bookings.map((booking) => (
            <li
              key={booking.id}
              className="grid gap-1 rounded-md border border-destructive/20 bg-card px-3 py-2 text-foreground sm:grid-cols-[7rem_1fr_auto] sm:items-center sm:gap-3"
            >
              <span className="font-mono text-sm font-semibold">{booking.code}</span>
              <span className="text-sm">
                {booking.courtName} · {formatTimeRange(booking.startAt, booking.endAt)}
              </span>
              <Badge variant="neutral">
                {BOOKING_STATUS_LABEL[booking.status] ?? booking.status}
              </Badge>
            </li>
          ))}
        </ul>
        {hidden > 0 && <p>Và {hidden} lịch khác.</p>}
      </AlertDescription>
    </Alert>
  );
}

function SettingsForm({
  settings,
  onReload,
  reloading,
}: {
  settings: FacilitySettings;
  onReload: () => void;
  reloading: boolean;
}) {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [stale, setStale] = useState(false);
  const [conflict, setConflict] = useState<OpeningHoursConflict>();
  const [confirming, setConfirming] = useState<SettingsChanges>();
  // The messages sit above a long form: after a save the page scrolls back to them and the
  // keyboard focus lands there, so the result is seen as well as announced.
  const messages = useRef<HTMLDivElement>(null);
  const [showMessages, setShowMessages] = useState(0);
  useEffect(() => {
    if (showMessages > 0) {
      messages.current?.focus();
    }
  }, [showMessages]);

  const form = useForm({
    resolver: zodResolver(settingsSchema),
    defaultValues: toFormValues(settings),
    mode: 'onTouched',
  });
  const { isDirty } = form.formState;
  const focusAfterSubmit = useFocusAfterSubmit(form);

  const save = useMutation({
    mutationFn: (changes: SettingsChanges) => updateSettings(changes),
    onSuccess: (saved) => {
      queryClient.setQueryData(SETTINGS_QUERY_KEY, saved);
      form.reset(toFormValues(saved));
      setConfirming(undefined);
      setNotice('Đã lưu cấu hình cơ sở.');
      setShowMessages((count) => count + 1);
    },
    onError: (error) => {
      setConfirming(undefined);
      const bookings = openingHoursConflictOf(error);
      if (bookings !== undefined) {
        setConflict(bookings);
        setShowMessages((count) => count + 1);
        return;
      }
      const dayTypes = uncoveredDayTypesOf(error);
      if (dayTypes !== undefined) {
        setFormError(
          `Bảng giá của ${dayTypes.map((type) => DAY_TYPE_LABEL[type] ?? type).join(', ')} chưa có giá cho toàn bộ giờ mở cửa mới. Hãy bổ sung bảng giá trước, rồi đổi giờ mở cửa.`,
        );
        setShowMessages((count) => count + 1);
        return;
      }
      if (errorCode(error) === 'CONFLICT') {
        setStale(true);
        setShowMessages((count) => count + 1);
        return;
      }
      const result = applyServerErrors(error, { setError: form.setError, fields: FIELDS });
      setFormError(result.formMessage);
      if (result.firstField === undefined) {
        setShowMessages((count) => count + 1);
      } else {
        focusAfterSubmit(result.firstField);
      }
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    setNotice(undefined);
    setFormError(undefined);
    setConflict(undefined);
    setStale(false);
    const changes: SettingsChanges = {
      ...changedValues(settings, values),
      expectedUpdatedAt: settings.updatedAt,
    };
    const hoursChanged = changes.openMinute !== undefined || changes.closeMinute !== undefined;
    if (hoursChanged) {
      // Opening hours decide what customers can book: ask once more before saving them.
      setConfirming(changes);
    } else {
      save.mutate(changes);
    }
  });

  const pending = save.isPending;
  const nextOpen = confirming?.openMinute ?? settings.openMinute;
  const nextClose = confirming?.closeMinute ?? settings.closeMinute;

  return (
    <Form {...form}>
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="grid gap-6">
        <div
          ref={messages}
          tabIndex={-1}
          className="grid scroll-mt-24 gap-4 outline-none empty:hidden"
        >
          <FormAlert message={notice} variant="success" />
          <FormAlert message={formError} />
          {conflict !== undefined && <ConflictList conflict={conflict} />}
          {stale && (
            <Alert variant="warning" role="alert">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>Cấu hình vừa được người khác lưu</AlertTitle>
              <AlertDescription>
                <p>
                  Để không ghi đè thay đổi của họ, thay đổi của bạn chưa được lưu. Tải cấu hình mới
                  nhất rồi nhập lại thay đổi của bạn.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={reloading}
                  onClick={() => {
                    setStale(false);
                    onReload();
                  }}
                >
                  <RefreshCw aria-hidden="true" />
                  Tải cấu hình mới nhất
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </div>

        <fieldset disabled={pending} className="m-0 grid min-w-0 gap-6 border-0 p-0">
          <legend className="sr-only">Cấu hình cơ sở</legend>
          <Group title="Thông tin cơ sở" description="Hiển thị cho khách trên trang đặt sân.">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Tên cơ sở</FormLabel>
                  <FormControl>
                    <Input maxLength={100} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Số điện thoại liên hệ</FormLabel>
                  <FormControl>
                    <Input type="tel" maxLength={20} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="address"
              render={({ field }) => (
                <FormItem className="sm:col-span-2">
                  <FormLabel>Địa chỉ</FormLabel>
                  <FormControl>
                    <Input maxLength={255} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </Group>

          <Group
            title="Giờ mở cửa"
            description="Theo giờ Việt Nam, bước 30 phút. Không áp dụng lại cho lịch đã đặt: nếu lịch sắp tới nằm ngoài giờ mới, hệ thống sẽ từ chối và liệt kê các lịch đó."
          >
            <SelectField
              control={form.control}
              name="openMinute"
              label="Giờ mở cửa"
              description="Giờ sớm nhất một lịch được bắt đầu."
              options={OPEN_OPTIONS}
            />
            <SelectField
              control={form.control}
              name="closeMinute"
              label="Giờ đóng cửa"
              description="Giờ muộn nhất một lịch được kết thúc; 24:00 là nửa đêm."
              options={CLOSE_OPTIONS}
            />
          </Group>

          <Group
            title="Quy tắc đặt sân"
            description="Áp dụng cho các lịch đặt mới; lịch đã đặt giữ nguyên quy tắc lúc đặt."
          >
            <SelectField
              control={form.control}
              name="minDurationMinutes"
              label="Thời lượng tối thiểu"
              description="Một lịch ngắn nhất."
              options={DURATION_OPTIONS}
            />
            <SelectField
              control={form.control}
              name="maxDurationMinutes"
              label="Thời lượng tối đa"
              description="Một lịch dài nhất."
              options={DURATION_OPTIONS}
            />
            <NumberField
              control={form.control}
              name="minLeadMinutes"
              label="Đặt trước tối thiểu (phút)"
              unit="phút"
            />
            <NumberField
              control={form.control}
              name="maxAdvanceDays"
              label="Được đặt trước tối đa (ngày)"
              unit="ngày"
            />
            <NumberField
              control={form.control}
              name="maxPendingPerCustomer"
              label="Số lịch chờ cọc mỗi khách"
              unit="lịch"
            />
          </Group>

          <Group title="Đặt cọc và hủy lịch" description="Áp dụng cho các lịch đặt mới.">
            <NumberField
              control={form.control}
              name="depositPercent"
              label="Tỷ lệ đặt cọc (%)"
              unit="%"
            />
            <NumberField
              control={form.control}
              name="holdMinutes"
              label="Thời gian giữ chỗ chờ cọc (phút)"
              unit="phút"
            />
            <NumberField
              control={form.control}
              name="cancelCutoffHours"
              label="Khách tự hủy trước giờ chơi (giờ)"
              unit="giờ"
            />
          </Group>

          <Group title="Nhận sân" description="Dùng khi nhân viên check-in tại quầy.">
            <NumberField
              control={form.control}
              name="earlyCheckInMinutes"
              label="Nhận sân sớm tối đa (phút)"
              unit="phút"
            />
            <NumberField
              control={form.control}
              name="noShowGraceMinutes"
              label="Chờ khách đến trước khi tính vắng (phút)"
              unit="phút"
            />
          </Group>
        </fieldset>

        <div className="flex flex-col-reverse gap-2 border-t pt-6 sm:flex-row sm:items-center sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={!isDirty || pending}
            onClick={() => {
              form.reset(toFormValues(settings));
              setFormError(undefined);
              setConflict(undefined);
            }}
          >
            <RotateCcw aria-hidden="true" />
            Hoàn tác thay đổi
          </Button>
          <SubmitButton pending={pending} pendingLabel="Đang lưu…" disabled={!isDirty}>
            Lưu cấu hình
          </SubmitButton>
        </div>
      </form>

      <AlertDialog
        open={confirming !== undefined}
        onOpenChange={(open) => {
          if (!open && !pending) {
            setConfirming(undefined);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Đổi giờ mở cửa thành {formatMinuteOfDay(nextOpen)}–{formatMinuteOfDay(nextClose)}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Khách chỉ đặt được lịch trong giờ mới. Hệ thống kiểm tra các lịch sắp tới và bảng giá
              trước khi lưu; nếu có lịch nằm ngoài giờ mới, cấu hình sẽ không thay đổi.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Hủy</AlertDialogCancel>
            <Button
              disabled={pending}
              aria-disabled={pending}
              onClick={() => {
                if (confirming !== undefined) {
                  save.mutate(confirming);
                }
              }}
            >
              {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {pending ? 'Đang lưu…' : 'Lưu giờ mới'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Form>
  );
}

function SettingsSkeleton() {
  return (
    <div role="status" className="grid gap-4">
      <span className="sr-only">Đang tải cấu hình…</span>
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ))}
    </div>
  );
}

/** /admin/settings (UC-23, API-46/47): the facility settings, for admins. */
export function SettingsView() {
  const query = useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: ({ signal }) => fetchSettings(signal),
    // A background refresh must not replace values the admin is typing.
    refetchOnWindowFocus: false,
  });
  // Reloading after a concurrent save mounts a fresh form with the newest values.
  const [generation, setGeneration] = useState(0);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Cấu hình cơ sở</h1>
        <p className="text-muted-foreground">
          Giờ mở cửa và quy tắc đặt sân. Múi giờ cố định: Asia/Ho_Chi_Minh (giờ Việt Nam).
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Thiết lập chung</CardTitle>
          <CardDescription>
            {query.data === undefined
              ? 'Đang tải…'
              : query.data.updatedBy === null
                ? 'Đang dùng cấu hình ban đầu.'
                : `Cập nhật lần cuối lúc ${formatDateTime(query.data.updatedAt)} bởi ${query.data.updatedBy.fullName}.`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {query.isPending ? (
            <SettingsSkeleton />
          ) : query.isError ? (
            <Alert variant="danger">
              <AlertTitle>Chưa tải được cấu hình</AlertTitle>
              <AlertDescription>
                <p>
                  {errorCode(query.error) === 'NOT_FOUND'
                    ? 'Cơ sở dữ liệu chưa có cấu hình. Hãy chạy lệnh seed theo hướng dẫn cài đặt.'
                    : getErrorMessage(errorCode(query.error))}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void query.refetch()}
                  disabled={query.isFetching}
                >
                  <RefreshCw aria-hidden="true" />
                  Thử lại
                </Button>
              </AlertDescription>
            </Alert>
          ) : (
            <SettingsForm
              key={generation}
              settings={query.data}
              reloading={query.isFetching}
              onReload={() => {
                void query.refetch().then(() => {
                  setGeneration((value) => value + 1);
                });
              }}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
