'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { addDays, formatCalendarDate, isCalendarDate, weekdayLabel } from '@/lib/vietnam-time';
import { cn } from '@/lib/utils';

const QUICK_DAYS = 7;

/** "T4" for Thứ tư, "CN" for Chủ nhật: the short weekday of the quick-pick buttons. */
function shortWeekday(date: string): string {
  const label = weekdayLabel(date);
  return label === 'Chủ nhật'
    ? 'CN'
    : `T${String(new Date(`${date}T00:00:00.000Z`).getUTCDay() + 1)}`;
}

/**
 * The date of the schedule, in Vietnam dates from the API: `earliestDate` (today on the server)
 * to `latestDate` (today + maxAdvanceDays). Previous/next buttons, the browser's date field and
 * quick picks for the first days. Changing it here only changes the page state: the schedule waits
 * a moment before asking the API, so clicking "next day" five times sends one request.
 */
export function DateBar({
  date,
  earliestDate,
  latestDate,
  onChange,
}: {
  date: string;
  earliestDate: string;
  latestDate: string;
  onChange: (date: string) => void;
}) {
  const quick: string[] = [];
  for (let index = 0; index < QUICK_DAYS; index += 1) {
    const day = addDays(earliestDate, index);
    if (day > latestDate) {
      break;
    }
    quick.push(day);
  }
  const valid = isCalendarDate(date);

  return (
    <section aria-labelledby="booking-date-heading" className="grid gap-3">
      <h2 id="booking-date-heading" className="text-base font-semibold">
        1. Chọn ngày chơi
      </h2>
      <div className="flex flex-wrap items-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Ngày trước"
          disabled={!valid || date <= earliestDate}
          onClick={() => {
            onChange(addDays(date, -1));
          }}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <div className="grid gap-1">
          <Label htmlFor="booking-date">Ngày (giờ Việt Nam)</Label>
          <Input
            id="booking-date"
            type="date"
            className="w-44"
            min={earliestDate}
            max={latestDate}
            value={date}
            onChange={(event) => {
              onChange(event.target.value);
            }}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Ngày sau"
          disabled={!valid || date >= latestDate}
          onClick={() => {
            onChange(addDays(date, 1));
          }}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
      <ul className="flex flex-wrap gap-2" aria-label="Chọn nhanh">
        {quick.map((day, index) => {
          const current = day === date;
          return (
            <li key={day}>
              <button
                type="button"
                aria-pressed={current}
                data-quick-date={day}
                className={cn(
                  'grid min-w-14 justify-items-center rounded-md border px-2 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  current
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'bg-card hover:bg-accent',
                )}
                onClick={() => {
                  onChange(day);
                }}
              >
                <span className="font-medium">
                  {index === 0 ? 'Hôm nay' : index === 1 ? 'Ngày mai' : shortWeekday(day)}
                </span>
                <span className="tabular-nums">{formatCalendarDate(day).slice(0, 5)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {valid ? `${weekdayLabel(date)}, ${formatCalendarDate(date)}.` : 'Chọn một ngày hợp lệ.'}{' '}
        Đặt được từ {formatCalendarDate(earliestDate)} đến {formatCalendarDate(latestDate)}.
      </p>
    </section>
  );
}
