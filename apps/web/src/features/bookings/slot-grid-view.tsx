'use client';

import { Check, X } from 'lucide-react';
import { type KeyboardEvent, useRef, useState } from 'react';
import { minuteLabel } from '@/lib/vietnam-time';
import { cn } from '@/lib/utils';
import type { Availability, CourtAvailability } from './bookings-api';
import {
  type CellState,
  cellState,
  durationLabel,
  earliestMinuteOn,
  slotMinutes,
} from './slot-grid';

export interface GridSelection {
  courtId: string;
  start: number;
  end: number;
}

const STATE_TEXT: Readonly<Record<CellState, string>> = {
  start: 'còn trống, chọn làm giờ bắt đầu',
  short: 'còn trống nhưng không đủ thời lượng tối thiểu để bắt đầu',
  busy: 'đã kín',
  past: 'không còn đặt được',
};

function isSelected(
  selection: GridSelection | undefined,
  courtId: string,
  minute: number,
): boolean {
  return (
    selection !== undefined &&
    selection.courtId === courtId &&
    minute >= selection.start &&
    minute < selection.end
  );
}

/**
 * The schedule as a grid: one row per court of the page, one column per 30-minute slot.
 *
 * Keyboard (ARIA grid pattern): one Tab stop; arrow keys move between cells, Home/End to the first
 * and last slot of the row, Ctrl+Home/End to the first and last cell; Enter or Space on a free
 * cell makes it the start of the booking. Every cell has a name a screen reader can read
 * ("Sân 1, 15:30–16:00, còn trống…"), and its state is shown by an icon or pattern, not by colour
 * alone: a check mark for the chosen slots, a cross for the taken ones.
 */
export function SlotGridView({
  availability,
  selection,
  onPickStart,
}: {
  availability: Availability;
  selection: GridSelection | undefined;
  onPickStart: (court: CourtAvailability, start: number) => void;
}) {
  const slots = slotMinutes(availability);
  const earliest = earliestMinuteOn(availability.date, availability) ?? 1440;
  const courts = availability.courts;
  const cells = useRef(new Map<string, HTMLButtonElement>());
  const firstStart = (() => {
    for (const [row, court] of courts.entries()) {
      const col = slots.findIndex(
        (minute) => cellState(court, minute, availability, earliest) === 'start',
      );
      if (col >= 0) {
        return { row, col };
      }
    }
    return { row: 0, col: 0 };
  })();
  const selectedCell =
    selection === undefined
      ? undefined
      : {
          row: courts.findIndex((court) => court.id === selection.courtId),
          col: slots.indexOf(selection.start),
        };
  const [active, setActive] = useState<{ row: number; col: number }>();
  // The cell with the Tab stop: the one last focused, else the chosen start, else the first start.
  const current =
    active !== undefined && active.row < courts.length && active.col < slots.length
      ? active
      : selectedCell !== undefined && selectedCell.row >= 0 && selectedCell.col >= 0
        ? selectedCell
        : firstStart;

  const move = (row: number, col: number) => {
    const next = {
      row: Math.min(Math.max(row, 0), courts.length - 1),
      col: Math.min(Math.max(col, 0), slots.length - 1),
    };
    setActive(next);
    cells.current.get(`${next.row}:${next.col}`)?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const { row, col } = current;
    const keys: Record<string, () => void> = {
      ArrowRight: () => move(row, col + 1),
      ArrowLeft: () => move(row, col - 1),
      ArrowDown: () => move(row + 1, col),
      ArrowUp: () => move(row - 1, col),
      Home: () => (event.ctrlKey ? move(0, 0) : move(row, 0)),
      End: () =>
        event.ctrlKey ? move(courts.length - 1, slots.length - 1) : move(row, slots.length - 1),
    };
    const action = keys[event.key];
    if (action !== undefined) {
      event.preventDefault();
      action();
    }
  };

  const hourColumns = slots.filter((minute) => minute % 60 === 0 || minute === slots[0]);

  return (
    <div className="grid gap-1">
      <p className="text-xs text-muted-foreground" id="slot-grid-help">
        Bấm một ô trống để chọn giờ bắt đầu. Bàn phím: Tab vào lịch, phím mũi tên để di chuyển,
        Enter để chọn. Kéo ngang để xem thêm giờ.
      </p>
      <div className="overflow-x-auto rounded-md border" data-testid="slot-grid">
        <table
          role="grid"
          aria-label={`Lịch trống ngày ${availability.date}, giờ Việt Nam`}
          aria-rowcount={courts.length + 1}
          aria-colcount={slots.length + 1}
          aria-describedby="slot-grid-help"
          className="border-separate border-spacing-0 text-xs"
          onKeyDown={onKeyDown}
        >
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-10 min-w-28 border-b bg-card px-2 py-2 text-left font-medium"
              >
                Sân
              </th>
              {hourColumns.map((minute) => {
                const span =
                  minute % 60 === 0
                    ? Math.min(60 / availability.slotMinutes, slots.length - slots.indexOf(minute))
                    : 1;
                return (
                  <th
                    key={minute}
                    scope="colgroup"
                    colSpan={span}
                    className="border-b border-l px-1 py-2 text-left font-medium whitespace-nowrap text-muted-foreground tabular-nums"
                  >
                    {minuteLabel(minute)}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {courts.map((court, row) => (
              <tr key={court.id} data-grid-court={court.code}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-b bg-card px-2 py-1 text-left font-medium whitespace-nowrap"
                >
                  {court.name}
                  <span className="block font-normal text-muted-foreground">{court.code}</span>
                </th>
                {slots.map((minute, col) => {
                  const state = cellState(court, minute, availability, earliest);
                  const chosen = isSelected(selection, court.id, minute);
                  const label = `${court.name}, ${minuteLabel(minute)}–${minuteLabel(minute + availability.slotMinutes)}, ${
                    chosen ? 'đang chọn' : STATE_TEXT[state]
                  }`;
                  return (
                    <td
                      key={minute}
                      aria-selected={chosen}
                      className={cn('border-b p-0', minute % 60 === 0 && 'border-l')}
                    >
                      <button
                        type="button"
                        ref={(element) => {
                          if (element === null) {
                            cells.current.delete(`${row}:${col}`);
                          } else {
                            cells.current.set(`${row}:${col}`, element);
                          }
                        }}
                        tabIndex={current.row === row && current.col === col ? 0 : -1}
                        aria-label={label}
                        aria-disabled={state !== 'start'}
                        data-cell-state={chosen ? 'selected' : state}
                        data-minute={minute}
                        onFocus={() => {
                          setActive({ row, col });
                        }}
                        onClick={() => {
                          if (state === 'start') {
                            onPickStart(court, minute);
                          }
                        }}
                        className={cn(
                          'flex h-10 w-7 items-center justify-center outline-none focus-visible:relative focus-visible:z-20 focus-visible:ring-2 focus-visible:ring-ring',
                          chosen && 'bg-primary text-primary-foreground',
                          !chosen && state === 'start' && 'cursor-pointer bg-card hover:bg-accent',
                          !chosen && state === 'short' && 'cursor-not-allowed bg-card',
                          !chosen &&
                            state === 'busy' &&
                            'cursor-not-allowed bg-[repeating-linear-gradient(135deg,var(--color-muted)_0_4px,var(--color-border)_4px_6px)] text-muted-foreground',
                          !chosen && state === 'past' && 'cursor-not-allowed bg-muted',
                        )}
                      >
                        {chosen ? (
                          <Check className="size-3.5" aria-hidden="true" />
                        ) : state === 'busy' ? (
                          <X className="size-3" aria-hidden="true" />
                        ) : null}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** What the marks of the grid mean, in words. */
export function GridLegend({ minDuration }: { minDuration: number }) {
  const item = 'flex items-center gap-2';
  const swatch = 'flex size-5 items-center justify-center rounded-sm border';
  return (
    <ul
      className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground"
      aria-label="Chú thích lịch"
    >
      <li className={item}>
        <span className={cn(swatch, 'bg-card')} aria-hidden="true" />
        Còn trống
      </li>
      <li className={item}>
        <span className={cn(swatch, 'bg-primary text-primary-foreground')} aria-hidden="true">
          <Check className="size-3.5" />
        </span>
        Đang chọn
      </li>
      <li className={item}>
        <span
          className={cn(
            swatch,
            'bg-[repeating-linear-gradient(135deg,var(--color-muted)_0_4px,var(--color-border)_4px_6px)]',
          )}
          aria-hidden="true"
        >
          <X className="size-3" />
        </span>
        Đã kín
      </li>
      <li className={item}>
        <span className={cn(swatch, 'bg-muted')} aria-hidden="true" />
        Đã qua hoặc quá gần giờ hiện tại
      </li>
      <li>Ô trống cuối một khoảng có thể không đủ {durationLabel(minDuration)} để bắt đầu.</li>
    </ul>
  );
}
