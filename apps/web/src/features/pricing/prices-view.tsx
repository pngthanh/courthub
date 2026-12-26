'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, Info, Plus, RefreshCw, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useId, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormAlert } from '@/components/ui/form-alert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { SubmitButton } from '@/components/ui/submit-button';
import { ApiError, ClientErrorCode } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { AdminPath } from '@/lib/auth/roles';
import { formatMoney } from '@/lib/money';
import { minuteLabel, slotOptions } from '@/lib/vietnam-time';
import {
  type BandDraft,
  checkBands,
  draftsMatch,
  gapsLabel,
  MAX_BANDS,
  newKey,
  toDrafts,
} from './price-editor';
import {
  DAY_TYPE_HINT,
  DAY_TYPE_LABEL,
  DAY_TYPES,
  type DayType,
  type DayTypePrices,
  fetchPriceTable,
  gapsOf,
  type PriceTable,
  saveDayTypePrices,
} from './prices-api';

export const PRICE_TABLE_QUERY_KEY = ['admin', 'price-rules'] as const;

const START_OPTIONS = slotOptions(0, 1410);
const END_OPTIONS = slotOptions(30, 1440);

function errorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : ClientErrorCode.UnknownError;
}

function BandRow({
  draft,
  index,
  issues,
  outside,
  disabled,
  onChange,
  onRemove,
}: {
  draft: BandDraft;
  index: number;
  issues: { start?: string; end?: string; price?: string };
  outside: boolean;
  disabled: boolean;
  onChange: (draft: BandDraft) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const label = `khung ${index + 1}`;
  const describe = (part: string, message: string | undefined) =>
    message === undefined ? undefined : `${id}-${part}-error`;

  return (
    <li
      className="grid gap-3 rounded-md border bg-card p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto] sm:items-start"
      data-band-row={index}
    >
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-start`}>Từ ({label})</Label>
        <NativeSelect
          id={`${id}-start`}
          value={draft.startMinute}
          disabled={disabled}
          aria-invalid={issues.start !== undefined}
          aria-describedby={describe('start', issues.start)}
          onChange={(event) => {
            onChange({ ...draft, startMinute: event.target.value });
          }}
        >
          <option value="">Chọn giờ</option>
          {START_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
        {issues.start !== undefined && (
          <p id={`${id}-start-error`} className="text-sm text-destructive">
            {issues.start}
          </p>
        )}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-end`}>Đến ({label})</Label>
        <NativeSelect
          id={`${id}-end`}
          value={draft.endMinute}
          disabled={disabled}
          aria-invalid={issues.end !== undefined}
          aria-describedby={describe('end', issues.end)}
          onChange={(event) => {
            onChange({ ...draft, endMinute: event.target.value });
          }}
        >
          <option value="">Chọn giờ</option>
          {END_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
        {issues.end !== undefined && (
          <p id={`${id}-end-error`} className="text-sm text-destructive">
            {issues.end}
          </p>
        )}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-price`}>Giá mỗi giờ, đồng ({label})</Label>
        <Input
          id={`${id}-price`}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={14}
          value={draft.price}
          disabled={disabled}
          aria-invalid={issues.price !== undefined}
          aria-describedby={describe('price', issues.price)}
          onChange={(event) => {
            onChange({ ...draft, price: event.target.value });
          }}
        />
        {issues.price !== undefined && (
          <p id={`${id}-price-error`} className="text-sm text-destructive">
            {issues.price}
          </p>
        )}
        {outside && (
          <p className="text-sm text-muted-foreground">
            Nằm ngoài giờ mở cửa hiện tại: được lưu nhưng chưa dùng để tính giá.
          </p>
        )}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="justify-self-start sm:mt-7"
        disabled={disabled}
        onClick={onRemove}
        aria-label={`Xóa ${label}`}
      >
        <Trash2 aria-hidden="true" />
        <span className="sm:sr-only">Xóa khung</span>
      </Button>
    </li>
  );
}

/** The prices of one day type in the table (a day type that was never priced has none). */
function pricesOf(table: PriceTable, dayType: DayType): DayTypePrices {
  return (
    table.dayTypes.find((entry) => entry.dayType === dayType) ?? { dayType, version: '', bands: [] }
  );
}

/** The editor of one day type: rows checked as they are typed, saved all at once. */
function DayTypeEditor({
  prices,
  openMinute,
  closeMinute,
  onSaved,
  onReload,
  reloading,
}: {
  prices: DayTypePrices;
  openMinute: number;
  closeMinute: number;
  onSaved: (table: PriceTable) => void;
  /** Loads the newest prices of this day type; undefined when that fails. */
  onReload: () => Promise<DayTypePrices | undefined>;
  reloading: boolean;
}) {
  const { dayType } = prices;
  const label = DAY_TYPE_LABEL[dayType];
  // The version and bands the rows were loaded from: a save sends this version.
  const [baseline, setBaseline] = useState(prices);
  const [drafts, setDrafts] = useState(() => toDrafts(prices.bands));
  const [notice, setNotice] = useState<string>();
  const [stale, setStale] = useState(false);
  const [failure, setFailure] = useState<string>();

  const check = checkBands(drafts, openMinute, closeMinute);
  const rowsChanged = !draftsMatch(drafts, baseline.bands);

  // Another version arrived. Adopt it when no unsaved change is lost: the rows were not changed,
  // or they already say the same (just saved or reloaded here). Otherwise they stay as typed.
  // (State adjusted while rendering, as React recommends for state derived from props.)
  if (prices.version !== baseline.version && (!rowsChanged || draftsMatch(drafts, prices.bands))) {
    setBaseline(prices);
    setDrafts(toDrafts(prices.bands));
  }

  const save = useMutation({
    mutationFn: (bands: NonNullable<typeof check.bands>) =>
      saveDayTypePrices(dayType, baseline.version, bands),
    onSuccess: (table) => {
      setNotice(`Đã lưu bảng giá ${label}.`);
      onSaved(table);
    },
    onError: (error) => {
      if (errorCode(error) === 'CONFLICT') {
        setStale(true);
        return;
      }
      const gaps = gapsOf(error);
      setFailure(
        gaps === undefined
          ? getErrorMessage(errorCode(error))
          : `Giờ mở cửa vừa thay đổi và bảng giá ${label} chưa có giá cho: ${gapsLabel(gaps)}. Tải lại bảng giá rồi bổ sung các khung đó.`,
      );
    },
  });
  const pending = save.isPending;

  const update = (next: BandDraft[]) => {
    setNotice(undefined);
    setFailure(undefined);
    setDrafts(next);
  };

  /** Drops the rows for the newest prices. If they cannot be loaded, the rows stay. */
  const reload = async () => {
    const latest = await onReload();
    if (latest === undefined) {
      setFailure('Chưa tải được bảng giá mới nhất. Vui lòng thử lại.');
      return;
    }
    setStale(false);
    update(toDrafts(latest.bands));
  };

  const addRow = () => {
    const ends = drafts.map((draft) => Number(draft.endMinute)).filter(Number.isFinite);
    const start = Math.min(ends.length === 0 ? openMinute : Math.max(...ends), 1410);
    update([
      ...drafts,
      {
        key: newKey(),
        startMinute: String(start),
        endMinute: String(Math.min(start + 60, 1440)),
        price: '',
      },
    ]);
  };

  return (
    <Card data-day-type={dayType}>
      <CardHeader>
        <CardTitle>{label}</CardTitle>
        <CardDescription>{DAY_TYPE_HINT[dayType]}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="grid gap-4"
          aria-label={`Bảng giá ${label}`}
          onSubmit={(event) => {
            event.preventDefault();
            if (check.bands !== undefined && rowsChanged && !pending) {
              setNotice(undefined);
              setStale(false);
              setFailure(undefined);
              save.mutate(check.bands);
            }
          }}
        >
          <FormAlert message={notice} variant="success" />
          <FormAlert message={failure} />
          {stale && (
            <Alert variant="warning" role="alert">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>Bảng giá {label} vừa được người khác lưu</AlertTitle>
              <AlertDescription>
                <p>
                  Để không ghi đè thay đổi của họ, bảng giá của bạn chưa được lưu. Tải bảng giá mới
                  nhất rồi nhập lại thay đổi của bạn.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={reloading}
                  onClick={() => void reload()}
                >
                  <RefreshCw aria-hidden="true" />
                  Tải bảng giá mới nhất
                </Button>
              </AlertDescription>
            </Alert>
          )}

          <ol className="grid gap-3" aria-label={`Các khung giờ ${label}`}>
            {drafts.map((draft, index) => (
              <BandRow
                key={draft.key}
                draft={draft}
                index={index}
                issues={check.rows[index] ?? {}}
                outside={check.outside.includes(index)}
                disabled={pending}
                onChange={(next) => {
                  update(drafts.map((entry) => (entry.key === draft.key ? next : entry)));
                }}
                onRemove={() => {
                  update(drafts.filter((entry) => entry.key !== draft.key));
                }}
              />
            ))}
          </ol>

          <div aria-live="polite" className="grid gap-2 empty:hidden">
            {check.listIssues.map((issue) => (
              <p key={issue} className="flex items-center gap-2 text-sm text-destructive">
                <CircleAlert className="size-4" aria-hidden="true" />
                {issue}
              </p>
            ))}
            {check.gaps.length > 0 && drafts.length > 0 && (
              <p
                className="flex items-center gap-2 text-sm text-destructive"
                data-testid="price-gaps"
              >
                <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
                Chưa có giá trong giờ mở cửa: {gapsLabel(check.gaps)}.
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
            <Button
              type="button"
              variant="outline"
              disabled={pending || drafts.length >= MAX_BANDS}
              onClick={addRow}
            >
              <Plus aria-hidden="true" />
              Thêm khung giờ
            </Button>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button
                type="button"
                variant="ghost"
                disabled={pending || !rowsChanged}
                onClick={() => {
                  update(toDrafts(baseline.bands));
                }}
              >
                <RotateCcw aria-hidden="true" />
                Hoàn tác
              </Button>
              <SubmitButton
                pending={pending}
                pendingLabel="Đang lưu…"
                disabled={check.bands === undefined || !rowsChanged}
              >
                Lưu bảng giá {label}
              </SubmitButton>
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function Summary({ table }: { table: PriceTable }) {
  return (
    <Card className="gap-3 py-4">
      <CardContent className="grid gap-3 px-4 sm:grid-cols-3">
        {DAY_TYPES.map((dayType) => (
          <div key={dayType} className="grid gap-1">
            <p className="text-sm font-semibold">{DAY_TYPE_LABEL[dayType]}</p>
            <ul className="grid gap-0.5 text-sm text-muted-foreground tabular-nums">
              {pricesOf(table, dayType).bands.map((band) => (
                <li key={`${band.startMinute}-${band.endMinute}`}>
                  {minuteLabel(band.startMinute)}–{minuteLabel(band.endMinute)}:{' '}
                  {formatMoney(band.pricePerHour)}/giờ
                </li>
              ))}
            </ul>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/**
 * /admin/prices: the price per hour by time band, one list per day type. Each list is saved on
 * its own, all at once; the API refuses a list that leaves part of the opening hours without a
 * price, and a list saved meanwhile by another Admin (version check).
 */
export function PricesView() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: PRICE_TABLE_QUERY_KEY,
    queryFn: ({ signal }) => fetchPriceTable(signal),
    // A background refresh must not touch rows the Admin is editing.
    refetchOnWindowFocus: false,
  });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Bảng giá</h1>
        <p className="text-muted-foreground">
          Giá thuê mỗi giờ theo khung giờ (giờ Việt Nam, bước 30 phút). Đổi giá chỉ áp dụng cho lịch
          đặt mới: lịch đã đặt giữ nguyên giá lúc đặt.
        </p>
      </div>

      {query.isPending ? (
        <div role="status" className="grid gap-4">
          <span className="sr-only">Đang tải bảng giá…</span>
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : query.data === undefined ? (
        // Only a table never loaded: a refresh that fails keeps the rows being edited.
        <Alert variant="danger">
          <AlertTitle>Chưa tải được bảng giá</AlertTitle>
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
      ) : (
        <>
          <Alert>
            <Info aria-hidden="true" />
            <AlertTitle>
              Giờ mở cửa: {minuteLabel(query.data.openMinute)}–{minuteLabel(query.data.closeMinute)}
            </AlertTitle>
            <AlertDescription>
              <p>
                Mỗi loại ngày phải có giá cho mọi phút trong giờ mở cửa. Khung ngoài giờ mở cửa được
                phép lưu. Đổi giờ mở cửa ở{' '}
                <Link
                  className="font-medium underline underline-offset-4"
                  href={AdminPath.Settings}
                >
                  Cấu hình cơ sở
                </Link>
                .
              </p>
            </AlertDescription>
          </Alert>
          <Summary table={query.data} />
          {DAY_TYPES.map((dayType) => (
            <DayTypeEditor
              key={dayType}
              prices={pricesOf(query.data, dayType)}
              openMinute={query.data.openMinute}
              closeMinute={query.data.closeMinute}
              reloading={query.isFetching}
              onReload={async () => {
                const result = await query.refetch();
                return result.isSuccess ? pricesOf(result.data, dayType) : undefined;
              }}
              onSaved={(table) => {
                // A read that started before the save would bring the old prices back.
                void queryClient.cancelQueries({ queryKey: PRICE_TABLE_QUERY_KEY });
                queryClient.setQueryData(PRICE_TABLE_QUERY_KEY, table);
              }}
            />
          ))}
        </>
      )}
    </div>
  );
}
