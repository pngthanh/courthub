'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, Pencil, RefreshCw, Trash2, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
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
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { SubmitButton } from '@/components/ui/submit-button';
import { normalizeText } from '@/features/courts/court-schema';
import { ApiError, ClientErrorCode } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { AdminPath } from '@/lib/auth/roles';
import { applyServerErrors } from '@/lib/forms/server-errors';
import { useFocusAfterSubmit } from '@/lib/forms/use-focus-after-submit';
import { zodResolver } from '@/lib/forms/zod-resolver';
import {
  formatCalendarDate,
  isCalendarDate,
  MAX_YEAR,
  MIN_YEAR,
  weekdayLabel,
} from '@/lib/vietnam-time';
import {
  createHoliday,
  deleteHoliday,
  fetchHolidays,
  type Holiday,
  HOLIDAY_NAME_MAX,
  readHolidayYear,
  renameHoliday,
} from './holidays-api';
import { useBookingHours } from './use-booking-hours';

export const HOLIDAYS_QUERY_KEY = ['admin', 'holidays'] as const;

const holidayName = z
  .string()
  .transform(normalizeText)
  .pipe(
    z
      .string()
      .min(1, 'Vui lòng nhập tên ngày lễ.')
      .max(HOLIDAY_NAME_MAX, `Tên ngày lễ tối đa ${HOLIDAY_NAME_MAX} ký tự.`),
  );

const holidaySchema = z.object({
  date: z
    .string()
    .refine(isCalendarDate, `Vui lòng chọn ngày hợp lệ, từ năm ${MIN_YEAR} đến ${MAX_YEAR}.`),
  name: holidayName,
});

function errorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : ClientErrorCode.UnknownError;
}

function AddHolidayForm({ onAdded }: { onAdded: (holiday: Holiday) => void }) {
  const [formError, setFormError] = useState<string>();
  const form = useForm({
    resolver: zodResolver(holidaySchema),
    defaultValues: { date: '', name: '' },
    mode: 'onTouched',
  });
  const { isSubmitting } = form.formState;
  const focusAfterSubmit = useFocusAfterSubmit(form);

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(undefined);
    try {
      const created = await createHoliday(values);
      form.reset({ date: '', name: '' });
      onAdded(created);
    } catch (error) {
      const result = applyServerErrors(error, {
        setError: form.setError,
        fields: ['date', 'name'],
        codeFields: { HOLIDAY_EXISTS: 'date' },
      });
      setFormError(result.formMessage);
      focusAfterSubmit(result.firstField);
    }
  });

  return (
    <Form {...form}>
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="grid gap-4">
        <FormAlert message={formError} />
        <fieldset
          disabled={isSubmitting}
          className="m-0 grid min-w-0 gap-4 border-0 p-0 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-start"
        >
          <legend className="sr-only">Ngày lễ mới</legend>
          <FormField
            control={form.control}
            name="date"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Ngày</FormLabel>
                <FormControl>
                  <Input
                    type="date"
                    min={`${MIN_YEAR}-01-01`}
                    max={`${MAX_YEAR}-12-31`}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Tên ngày lễ</FormLabel>
                <FormControl>
                  <Input autoComplete="off" maxLength={HOLIDAY_NAME_MAX + 20} {...field} />
                </FormControl>
                <FormDescription>
                  Ví dụ: Quốc khánh. Tối đa {HOLIDAY_NAME_MAX} ký tự.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <SubmitButton pending={isSubmitting} pendingLabel="Đang thêm…" className="sm:mt-6">
            Thêm ngày lễ
          </SubmitButton>
        </fieldset>
      </form>
    </Form>
  );
}

/** Rename in place: the date is the identity of a holiday (delete and add to move it). */
function RenameForm({
  holiday,
  onDone,
  onCancel,
}: {
  holiday: Holiday;
  onDone: (holiday: Holiday) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(holiday.name);
  const [error, setError] = useState<string>();
  const rename = useMutation({
    mutationFn: (next: string) => renameHoliday(holiday.date, next),
    onSuccess: onDone,
    onError: (failure) => {
      setError(getErrorMessage(errorCode(failure)));
    },
  });
  const inputId = `rename-${holiday.date}`;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = holidayName.safeParse(name);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (parsed.data === holiday.name) {
      onCancel();
      return;
    }
    rename.mutate(parsed.data);
  };

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-2">
      <Label htmlFor={inputId} className="sr-only">
        Tên mới cho ngày {formatCalendarDate(holiday.date)}
      </Label>
      <div className="flex flex-wrap gap-2">
        <Input
          id={inputId}
          value={name}
          maxLength={HOLIDAY_NAME_MAX + 20}
          disabled={rename.isPending}
          aria-invalid={error !== undefined}
          aria-describedby={error === undefined ? undefined : `${inputId}-error`}
          className="min-w-0 flex-1"
          autoFocus
          onChange={(event) => {
            setName(event.target.value);
            setError(undefined);
          }}
        />
        <Button type="submit" size="sm" disabled={rename.isPending}>
          {rename.isPending ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <Check aria-hidden="true" />
          )}
          Lưu tên
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={rename.isPending}
          onClick={onCancel}
        >
          <X aria-hidden="true" />
          Hủy
        </Button>
      </div>
      {error !== undefined && (
        <p id={`${inputId}-error`} className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function HolidayRow({
  holiday,
  editing,
  onEdit,
  onRenamed,
  onCancelEdit,
  onDelete,
}: {
  holiday: Holiday;
  editing: boolean;
  onEdit: () => void;
  onRenamed: (holiday: Holiday) => void;
  onCancelEdit: () => void;
  onDelete: () => void;
}) {
  const dateLabel = formatCalendarDate(holiday.date);
  return (
    <li
      className="grid gap-3 rounded-lg border bg-card p-4 md:grid-cols-[11rem_minmax(0,1fr)_auto] md:items-center"
      data-holiday-date={holiday.date}
    >
      <div>
        <p className="font-medium tabular-nums">{dateLabel}</p>
        <p className="text-sm text-muted-foreground">{weekdayLabel(holiday.date)}</p>
      </div>
      {editing ? (
        <RenameForm holiday={holiday} onDone={onRenamed} onCancel={onCancelEdit} />
      ) : (
        <p className="break-words">{holiday.name}</p>
      )}
      {!editing && (
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onEdit} aria-label={`Đổi tên ${dateLabel}`}>
            <Pencil aria-hidden="true" />
            Đổi tên
          </Button>
          <Button variant="outline" size="sm" onClick={onDelete} aria-label={`Xóa ${dateLabel}`}>
            <Trash2 aria-hidden="true" />
            Xóa
          </Button>
        </div>
      )}
    </li>
  );
}

/**
 * /admin/holidays: holidays by year. A holiday is priced with the holiday list, even on a
 * weekend. Changes never touch bookings already made (they keep their price snapshot).
 */
export function HolidaysView() {
  const router = useRouter();
  const search = useSearchParams();
  const queryClient = useQueryClient();
  const requestedYear = readHolidayYear(new URLSearchParams(search.toString()));
  const query = useQuery({
    queryKey: [...HOLIDAYS_QUERY_KEY, requestedYear ?? 'current'],
    queryFn: ({ signal }) => fetchHolidays(requestedYear, signal),
    placeholderData: keepPreviousData,
  });
  const [notice, setNotice] = useState<string>();
  const [editing, setEditing] = useState<string>();
  const [deleting, setDeleting] = useState<Holiday>();

  // This year by the server's clock (Vietnam time), for the year picker.
  const hours = useBookingHours();
  const shownYear = query.data?.year ?? requestedYear;
  const currentYear = hours.data === undefined ? shownYear : Number(hours.data.today.slice(0, 4));
  const years = Array.from(
    new Set(
      [
        currentYear === undefined
          ? undefined
          : [currentYear - 1, currentYear, currentYear + 1, currentYear + 2],
        shownYear,
      ]
        .flat()
        .filter((year): year is number => year !== undefined),
    ),
  )
    .filter((year) => year >= MIN_YEAR && year <= MAX_YEAR)
    .sort((left, right) => left - right);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: HOLIDAYS_QUERY_KEY, exact: false });
  };

  const remove = useMutation({
    mutationFn: (holiday: Holiday) => deleteHoliday(holiday.date),
    onSuccess: (_result, holiday) => {
      setDeleting(undefined);
      setNotice(`Đã xóa ngày lễ ${formatCalendarDate(holiday.date)}.`);
      refresh();
    },
    onError: () => {
      setDeleting(undefined);
      refresh();
    },
  });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Ngày lễ</h1>
        <p className="text-muted-foreground">
          Ngày có trong danh sách được tính giá Ngày lễ, kể cả khi rơi vào cuối tuần. Thay đổi chỉ
          áp dụng cho báo giá và lịch đặt mới.
        </p>
      </div>

      <FormAlert message={notice} variant="success" />
      <FormAlert message={remove.isError ? getErrorMessage(errorCode(remove.error)) : undefined} />

      <Card>
        <CardHeader>
          <CardTitle>Thêm ngày lễ</CardTitle>
          <CardDescription>Mỗi ngày chỉ có một ngày lễ. Theo lịch Việt Nam.</CardDescription>
        </CardHeader>
        <CardContent>
          <AddHolidayForm
            onAdded={(holiday) => {
              setNotice(`Đã thêm ngày lễ ${formatCalendarDate(holiday.date)}: ${holiday.name}.`);
              const year = Number(holiday.date.slice(0, 4));
              if (year !== shownYear) {
                router.push(`${AdminPath.Holidays}?year=${year}`);
              }
              refresh();
            }}
          />
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {shownYear === undefined ? 'Danh sách ngày lễ' : `Danh sách năm ${shownYear}`}
        </h2>
        <div className="grid gap-2">
          <Label htmlFor="holiday-year">Năm</Label>
          <NativeSelect
            id="holiday-year"
            value={shownYear === undefined ? '' : String(shownYear)}
            disabled={shownYear === undefined}
            onChange={(event) => {
              setNotice(undefined);
              setEditing(undefined);
              router.push(`${AdminPath.Holidays}?year=${event.target.value}`);
            }}
          >
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {query.isPending ? (
        <div role="status" className="grid gap-3">
          <span className="sr-only">Đang tải danh sách ngày lễ…</span>
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-16 w-full" />
          ))}
        </div>
      ) : query.data === undefined ? (
        // Only a list never loaded: a refresh that fails keeps the list and the name being typed.
        <Alert variant="danger">
          <AlertTitle>Chưa tải được danh sách ngày lễ</AlertTitle>
          <AlertDescription>
            <p>{getErrorMessage(errorCode(query.error))}</p>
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
      ) : query.data.items.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card px-4 py-10 text-center">
          <p className="font-medium">Năm {query.data.year} chưa có ngày lễ nào.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Thêm ngày lễ bằng biểu mẫu phía trên.
          </p>
        </div>
      ) : (
        <ul
          className="grid gap-3"
          aria-label={`Ngày lễ năm ${query.data.year}`}
          aria-busy={query.isPlaceholderData}
        >
          {query.data.items.map((holiday) => (
            <HolidayRow
              key={holiday.date}
              holiday={holiday}
              editing={editing === holiday.date}
              onEdit={() => {
                setNotice(undefined);
                setEditing(holiday.date);
              }}
              onCancelEdit={() => {
                setEditing(undefined);
              }}
              onRenamed={(renamed) => {
                setEditing(undefined);
                setNotice(`Đã đổi tên ngày lễ ${formatCalendarDate(renamed.date)}.`);
                refresh();
              }}
              onDelete={() => {
                setNotice(undefined);
                remove.reset();
                setDeleting(holiday);
              }}
            />
          ))}
        </ul>
      )}

      <AlertDialog
        open={deleting !== undefined}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) {
            setDeleting(undefined);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Xóa ngày lễ {deleting === undefined ? '' : formatCalendarDate(deleting.date)}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.name}. Từ nay ngày này được tính giá theo ngày thường hoặc cuối tuần. Lịch
              đã đặt giữ nguyên giá.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Không xóa</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              aria-disabled={remove.isPending}
              onClick={() => {
                if (deleting !== undefined) {
                  remove.mutate(deleting);
                }
              }}
            >
              {remove.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {remove.isPending ? 'Đang xóa…' : 'Xóa ngày lễ'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
