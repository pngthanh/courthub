import { vietnamDateOf, minuteOfVietnamDay } from '@/lib/vietnam-time';
import type { Availability, CourtAvailability, FreeRange } from './bookings-api';

/**
 * The schedule grid of /booking (M7), worked out from one GET /availability answer only: no
 * extra request per cell, per court or per keystroke. Times are minutes of the Vietnam day on the
 * 30-minute grid of the answer (`slotMinutes`); a slot is the half-open range [m, m + slot).
 *
 * What a cell can be, for a court and the slot starting at minute m:
 *
 * - `past`: before the earliest start the API allows now (lead time), or on a date where no start
 *   is allowed any more;
 * - `busy`: inside the opening hours but not free (a booking holds the court, or maintenance:
 *   the API does not say which, and the page does not need to);
 * - `start`: free, and a booking of at least `minDurationMinutes` can start here without leaving
 *   the free range or passing the closing time;
 * - `short`: free, but too little free time follows for the minimum duration (for example 22:30
 *   with closing at 23:00 and a minimum of one hour). It can be part of a longer booking that
 *   starts earlier, never its start.
 */
export type CellState = 'past' | 'busy' | 'start' | 'short';

/** The start minute of every slot shown: opening time up to the last slot before closing. */
export function slotMinutes(availability: Availability): number[] {
  const slots: number[] = [];
  for (
    let minute = availability.openMinute;
    minute < availability.closeMinute;
    minute += availability.slotMinutes
  ) {
    slots.push(minute);
  }
  return slots;
}

/**
 * First minute of `date` a booking may start at now, or undefined when none may start on that
 * date (outside earliestDate–latestDate, or the lead time already reaches the next day).
 */
export function earliestMinuteOn(date: string, availability: Availability): number | undefined {
  if (date < availability.earliestDate || date > availability.latestDate) {
    return undefined;
  }
  const earliestDay = vietnamDateOf(availability.earliestStartAt);
  if (date < earliestDay) {
    return undefined;
  }
  return date === earliestDay ? minuteOfVietnamDay(availability.earliestStartAt, date) : 0;
}

/** The free range of the court that holds the whole slot starting at `minute`, if any. */
export function rangeAt(
  ranges: readonly FreeRange[],
  minute: number,
  slot: number,
): FreeRange | undefined {
  return ranges.find((range) => range.startMinute <= minute && minute + slot <= range.endMinute);
}

export function cellState(
  court: CourtAvailability,
  minute: number,
  availability: Availability,
  earliest = earliestMinuteOn(availability.date, availability) ?? 1440,
): CellState {
  if (minute < earliest) {
    return 'past';
  }
  const range = rangeAt(court.freeRanges, minute, availability.slotMinutes);
  if (range === undefined) {
    return 'busy';
  }
  return minute + availability.minDurationMinutes <= range.endMinute ? 'start' : 'short';
}

/** Minutes a booking of this court may start at (the `start` cells of its row). */
export function startMinutes(court: CourtAvailability, availability: Availability): number[] {
  const earliest = earliestMinuteOn(availability.date, availability) ?? 1440;
  return slotMinutes(availability).filter(
    (minute) => cellState(court, minute, availability, earliest) === 'start',
  );
}

/**
 * Durations a booking starting at `start` may have: from the minimum to the maximum of the
 * settings, by slot, without leaving the free range (the range already ends at closing time,
 * which may be 24:00). Empty when `start` is not a `start` cell.
 */
export function durationOptions(
  court: CourtAvailability,
  start: number,
  availability: Availability,
): number[] {
  if (start % availability.slotMinutes !== 0 || cellState(court, start, availability) !== 'start') {
    return [];
  }
  const range = rangeAt(court.freeRanges, start, availability.slotMinutes);
  if (range === undefined) {
    return [];
  }
  const longest = Math.min(availability.maxDurationMinutes, range.endMinute - start);
  const durations: number[] = [];
  for (
    let minutes = availability.minDurationMinutes;
    minutes <= longest;
    minutes += availability.slotMinutes
  ) {
    durations.push(minutes);
  }
  return durations;
}

/** True when the court is free for the whole of [start, start + duration) and it may be booked. */
export function canBook(
  court: CourtAvailability,
  start: number,
  duration: number,
  availability: Availability,
): boolean {
  return durationOptions(court, start, availability).includes(duration);
}

export interface Alternative {
  courtId: string;
  courtCode: string;
  courtName: string;
  start: number;
  duration: number;
}

/**
 * Free slots near what the customer wanted, from the courts of the answer at hand (one page of
 * one date): the same duration if a court has room for it, otherwise the longest that fits,
 * never below the minimum. Closest start first, then the court order of the page; the slot that
 * just failed is left out. At most one suggestion per court and start.
 */
export function suggestAlternatives(
  availability: Availability,
  wanted: { courtId?: string; start: number; duration: number },
  limit = 5,
): Alternative[] {
  const found: (Alternative & { distance: number; order: number })[] = [];
  availability.courts.forEach((court, order) => {
    for (const start of startMinutes(court, availability)) {
      if (court.id === wanted.courtId && start === wanted.start) {
        continue;
      }
      const durations = durationOptions(court, start, availability);
      const duration = durations.includes(wanted.duration) ? wanted.duration : durations.at(-1);
      if (duration === undefined || duration < availability.minDurationMinutes) {
        continue;
      }
      found.push({
        courtId: court.id,
        courtCode: court.code,
        courtName: court.name,
        start,
        duration,
        distance: Math.abs(start - wanted.start) + (duration === wanted.duration ? 0 : 1),
        order,
      });
    }
  });
  return found
    .sort((a, b) => a.distance - b.distance || a.start - b.start || a.order - b.order)
    .slice(0, limit)
    .map((entry) => ({
      courtId: entry.courtId,
      courtCode: entry.courtCode,
      courtName: entry.courtName,
      start: entry.start,
      duration: entry.duration,
    }));
}

/** "1 giờ", "1 giờ 30 phút", "30 phút". */
export function durationLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return `${rest} phút`;
  }
  return rest === 0 ? `${hours} giờ` : `${hours} giờ ${rest} phút`;
}
