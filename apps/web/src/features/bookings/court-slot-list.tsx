'use client';

import { Check } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { minuteLabel } from '@/lib/vietnam-time';
import { cn } from '@/lib/utils';
import type { Availability, CourtAvailability } from './bookings-api';
import type { GridSelection } from './slot-grid-view';
import { startMinutes } from './slot-grid';

const PARTS: readonly { label: string; from: number; to: number }[] = [
  { label: 'Sáng', from: 0, to: 720 },
  { label: 'Chiều', from: 720, to: 1080 },
  { label: 'Tối', from: 1080, to: 1440 },
];

/**
 * The schedule one court at a time, for narrow screens (and anyone who prefers it): pick a court,
 * then a start among the times that court can still start a booking at, grouped by part of day.
 * Same choices and the same data as the grid; nothing is fetched per court.
 */
export function CourtSlotList({
  availability,
  courtId,
  selection,
  onPickCourt,
  onPickStart,
}: {
  availability: Availability;
  courtId: string;
  selection: GridSelection | undefined;
  onPickCourt: (courtId: string) => void;
  onPickStart: (court: CourtAvailability, start: number) => void;
}) {
  const court = availability.courts.find((entry) => entry.id === courtId) ?? availability.courts[0];
  if (court === undefined) {
    return null;
  }
  const starts = startMinutes(court, availability);

  return (
    <div className="grid gap-4" data-testid="court-slot-list">
      <div className="grid gap-2">
        <Label htmlFor="booking-court">Sân</Label>
        <NativeSelect
          id="booking-court"
          value={court.id}
          onChange={(event) => {
            onPickCourt(event.target.value);
          }}
        >
          {availability.courts.map((entry) => {
            const count = startMinutes(entry, availability).length;
            return (
              <option key={entry.id} value={entry.id}>
                {entry.name} ({entry.code}) —{' '}
                {count === 0 ? 'đã kín' : `${String(count)} giờ bắt đầu còn trống`}
              </option>
            );
          })}
        </NativeSelect>
      </div>
      {starts.length === 0 ? (
        <p
          className="rounded-md border border-dashed p-4 text-sm text-muted-foreground"
          role="status"
        >
          {court.name} không còn giờ nào bắt đầu được trong ngày này. Chọn sân khác hoặc ngày khác.
        </p>
      ) : (
        PARTS.map((part) => {
          const times = starts.filter((minute) => minute >= part.from && minute < part.to);
          if (times.length === 0) {
            return null;
          }
          return (
            <fieldset key={part.label} className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">
                {part.label}{' '}
                <span className="font-normal text-muted-foreground">(giờ bắt đầu)</span>
              </legend>
              <ul className="flex flex-wrap gap-2">
                {times.map((minute) => {
                  const chosen = selection?.courtId === court.id && selection.start === minute;
                  return (
                    <li key={minute}>
                      <button
                        type="button"
                        aria-pressed={chosen}
                        aria-label={`${court.name}, bắt đầu ${minuteLabel(minute)}${chosen ? ', đang chọn' : ''}`}
                        data-start-minute={minute}
                        onClick={() => {
                          onPickStart(court, minute);
                        }}
                        className={cn(
                          'inline-flex h-10 min-w-16 items-center justify-center gap-1 rounded-md border px-3 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          chosen
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'bg-card hover:bg-accent',
                        )}
                      >
                        {chosen && <Check className="size-4" aria-hidden="true" />}
                        {minuteLabel(minute)}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          );
        })
      )}
    </div>
  );
}
