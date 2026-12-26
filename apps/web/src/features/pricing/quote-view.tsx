'use client';

import { Calculator, Info, RefreshCw } from 'lucide-react';
import { type FormEvent, useRef, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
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
import { formatMoney } from '@/lib/money';
import {
  addDays,
  formatCalendarDate,
  formatWindow,
  isCalendarDate,
  minuteLabel,
  minuteOfVietnamDay,
  weekdayLabel,
} from '@/lib/vietnam-time';
import { DAY_TYPE_LABEL } from './prices-api';
import { type BookingHours, type Quote, type QuoteRequest, requestQuote } from './quote-api';
import { useBookingHours } from './use-booking-hours';

/** The API quotes from today up to this many days ahead. */
const QUOTE_DAYS_AHEAD = 365;

function errorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : ClientErrorCode.UnknownError;
}

function range(from: number, to: number, step: number): number[] {
  const values: number[] = [];
  for (let value = from; value <= to; value += step) {
    values.push(value);
  }
  return values;
}

interface Choice {
  date: string;
  start: string;
  end: string;
}

function requestOf(choice: Choice): QuoteRequest | undefined {
  if (!isCalendarDate(choice.date) || choice.start === '' || choice.end === '') {
    return undefined;
  }
  return {
    date: choice.date,
    startTime: minuteLabel(Number(choice.start)),
    endTime: minuteLabel(Number(choice.end)),
  };
}

function keyOf(request: QuoteRequest): string {
  return `${request.date} ${request.startTime}-${request.endTime}`;
}

function durationLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return `${rest} phút`;
  }
  return rest === 0 ? `${hours} giờ` : `${hours} giờ ${rest} phút`;
}

function QuoteResult({ quote }: { quote: Quote }) {
  return (
    <Card data-testid="quote-result" aria-live="polite">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          Giá tham khảo
          <Badge
            variant={quote.dayType === 'HOLIDAY' ? 'warning' : 'info'}
            data-testid="quote-day-type"
          >
            {DAY_TYPE_LABEL[quote.dayType]}
          </Badge>
        </CardTitle>
        <CardDescription>
          {weekdayLabel(quote.date)}, {formatWindow(quote.startAt, quote.endAt)} ·{' '}
          {durationLabel(quote.durationMinutes)}
          {quote.holidayName !== null && ` · ${quote.holidayName}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Chi tiết giá theo khung giờ</caption>
            <thead className="border-b bg-muted/60 text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  Khung giờ
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Đơn giá/giờ
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Thành tiền
                </th>
              </tr>
            </thead>
            <tbody>
              {quote.segments.map((segment) => (
                <tr
                  key={segment.startAt}
                  className="border-b last:border-b-0"
                  data-quote-segment=""
                >
                  <td className="px-3 py-2 tabular-nums">
                    {minuteLabel(minuteOfVietnamDay(segment.startAt, quote.date))}–
                    {minuteLabel(minuteOfVietnamDay(segment.endAt, quote.date))}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatMoney(segment.pricePerHour)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatMoney(segment.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="grid gap-2 text-sm">
          <div className="flex justify-between gap-3 text-base font-semibold">
            <dt>Tổng tiền</dt>
            <dd className="tabular-nums" data-testid="quote-total">
              {formatMoney(quote.totalAmount)}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>Tiền cọc ({quote.depositPercent}%)</dt>
            <dd className="tabular-nums" data-testid="quote-deposit">
              {formatMoney(quote.depositAmount)}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>Còn lại khi đến sân</dt>
            <dd className="tabular-nums" data-testid="quote-remaining">
              {formatMoney(quote.remainingAmount)}
            </dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}

function QuoteForm({ hours }: { hours: BookingHours }) {
  const latestDate = addDays(hours.today, QUOTE_DAYS_AHEAD);
  const [choice, setChoice] = useState<Choice>({ date: hours.today, start: '', end: '' });
  const [result, setResult] = useState<{ key: string; quote: Quote }>();
  const [error, setError] = useState<{ key: string; message: string }>();
  const [pendingKey, setPendingKey] = useState<string>();
  // Only the newest request may show its answer: an older one that arrives late is dropped.
  const latest = useRef(0);
  const controller = useRef<AbortController | null>(null);

  const start = choice.start === '' ? undefined : Number(choice.start);
  const startOptions = range(
    hours.openMinute,
    hours.closeMinute - hours.minDurationMinutes,
    hours.slotMinutes,
  );
  const endOptions =
    start === undefined
      ? []
      : range(
          start + hours.minDurationMinutes,
          Math.min(start + hours.maxDurationMinutes, hours.closeMinute),
          hours.slotMinutes,
        );

  const current = requestOf(choice);
  const currentKey = current === undefined ? undefined : keyOf(current);
  const shown = result !== undefined && result.key === currentKey ? result.quote : undefined;
  const outdated = result !== undefined && result.key !== currentKey;
  const shownError = error !== undefined && error.key === currentKey ? error.message : undefined;

  const change = (next: Partial<Choice>) => {
    setChoice((previous) => {
      const merged = { ...previous, ...next };
      if (next.start !== undefined) {
        // Keep the end if it still fits after the new start, otherwise ask for a new one.
        const begin = Number(merged.start);
        const end = Number(merged.end);
        const fits =
          merged.end !== '' &&
          end - begin >= hours.minDurationMinutes &&
          end - begin <= hours.maxDurationMinutes &&
          end <= hours.closeMinute;
        if (!fits) {
          merged.end =
            merged.start === ''
              ? ''
              : String(Math.min(begin + hours.minDurationMinutes, hours.closeMinute));
        }
      }
      return merged;
    });
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (current === undefined) {
      return;
    }
    const key = keyOf(current);
    latest.current += 1;
    const id = latest.current;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setPendingKey(key);
    setError(undefined);
    // A new request makes every earlier price stale, even for the same choice: the answer may
    // differ (prices changed) or be a refusal, and must never appear next to the old price.
    setResult(undefined);
    try {
      const quote = await requestQuote(current, abort.signal);
      if (id === latest.current) {
        setResult({ key, quote });
      }
    } catch (failure) {
      if (id === latest.current && !abort.signal.aborted) {
        setError({ key, message: getErrorMessage(errorCode(failure)) });
      }
    } finally {
      if (id === latest.current) {
        setPendingKey(undefined);
      }
    }
  };

  // Busy only for the choice being priced: a new choice may be priced at once (the older
  // request is aborted, and its answer, if it still arrives, is dropped).
  const pending = pendingKey !== undefined && pendingKey === currentKey;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:items-start">
      <Card>
        <CardHeader>
          <CardTitle>Chọn ngày và giờ chơi</CardTitle>
          <CardDescription>
            Giờ Việt Nam. Mở cửa {minuteLabel(hours.openMinute)}–{minuteLabel(hours.closeMinute)},
            mỗi lượt từ {durationLabel(hours.minDurationMinutes)} đến{' '}
            {durationLabel(hours.maxDurationMinutes)}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(event) => void onSubmit(event)} noValidate className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="quote-date">Ngày chơi</Label>
              <Input
                id="quote-date"
                type="date"
                min={hours.today}
                max={latestDate}
                value={choice.date}
                onChange={(event) => {
                  change({ date: event.target.value });
                }}
              />
              <p className="text-sm text-muted-foreground">
                {isCalendarDate(choice.date)
                  ? `${weekdayLabel(choice.date)}, ${formatCalendarDate(choice.date)}.`
                  : 'Chọn một ngày.'}{' '}
                Xem được đến {formatCalendarDate(latestDate)}.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="quote-start">Giờ bắt đầu</Label>
                <NativeSelect
                  id="quote-start"
                  value={choice.start}
                  onChange={(event) => {
                    change({ start: event.target.value });
                  }}
                >
                  <option value="">Chọn giờ</option>
                  {startOptions.map((minute) => (
                    <option key={minute} value={minute}>
                      {minuteLabel(minute)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="quote-end">Giờ kết thúc</Label>
                <NativeSelect
                  id="quote-end"
                  value={choice.end}
                  disabled={start === undefined}
                  onChange={(event) => {
                    change({ end: event.target.value });
                  }}
                >
                  <option value="">Chọn giờ</option>
                  {endOptions.map((minute) => (
                    <option key={minute} value={minute}>
                      {minuteLabel(minute)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>
            <SubmitButton
              pending={pending}
              pendingLabel="Đang tính giá…"
              disabled={current === undefined}
            >
              <Calculator aria-hidden="true" />
              Xem giá
            </SubmitButton>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-4">
        <Alert>
          <Info aria-hidden="true" />
          <AlertTitle>Báo giá chỉ để tham khảo</AlertTitle>
          <AlertDescription>
            <p>
              Xem giá không giữ sân và không bảo đảm sân còn trống. Giá được tính lại theo bảng giá
              tại thời điểm đặt sân.
            </p>
          </AlertDescription>
        </Alert>
        <FormAlert message={shownError} />
        {outdated && pendingKey === undefined && (
          <p className="text-sm text-muted-foreground" role="status">
            Bạn đã đổi ngày hoặc giờ. Bấm “Xem giá” để tính giá cho lựa chọn mới.
          </p>
        )}
        {shown !== undefined && <QuoteResult quote={shown} />}
      </div>
    </div>
  );
}

/** /quote and /admin/quote: the price of a time slot, for every signed-in role. */
export function QuoteView() {
  const hours = useBookingHours();

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Xem giá thuê sân</h1>
        <p className="text-muted-foreground">
          Chọn ngày và khung giờ để xem giá theo bảng giá hiện tại, tiền cọc và số tiền còn lại.
        </p>
      </div>
      {hours.isPending ? (
        <div role="status" className="grid gap-4">
          <span className="sr-only">Đang tải giờ mở cửa…</span>
          <Skeleton className="h-64 w-full" />
        </div>
      ) : hours.data === undefined ? (
        // Only hours never loaded: a refresh that fails keeps the choice being made.
        <Alert variant="danger">
          <AlertTitle>Chưa tải được giờ mở cửa</AlertTitle>
          <AlertDescription>
            <p>{getErrorMessage(errorCode(hours.error))}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void hours.refetch()}
              disabled={hours.isFetching}
            >
              <RefreshCw aria-hidden="true" />
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <QuoteForm hours={hours.data} />
      )}
    </div>
  );
}
