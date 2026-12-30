import { randomInt } from 'node:crypto';
import { addDays, SLOT_MINUTES, vietnamDateOf } from '../../common/time/vietnam-time';

/**
 * Pure rules of online booking (no database, no clock): booking codes, the booking window and
 * free ranges. "now" is always the database decision time passed in by the caller.
 */

// ---------------------------------------------------------------------------------------------
// Booking codes
// ---------------------------------------------------------------------------------------------

/** Digits and capitals without 0/O, 1/I/L: a code read out at the counter is not misheard. */
export const BOOKING_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
/** Online codes start with CH (the seed uses DEMO…, the test fixtures TB…). */
export const BOOKING_CODE_PREFIX = 'CH';
/** 2 + 8 characters; the column allows 12. 31^8 ≈ 8.5 × 10^11 codes. */
export const BOOKING_CODE_LENGTH = 10;
export const BOOKING_CODE_PATTERN = /^CH[2-9A-HJKMNP-Z]{8}$/;

export function newBookingCode(random: (max: number) => number = randomInt): string {
  let code = BOOKING_CODE_PREFIX;
  while (code.length < BOOKING_CODE_LENGTH) {
    code += BOOKING_CODE_ALPHABET[random(BOOKING_CODE_ALPHABET.length)] ?? '';
  }
  return code;
}

// ---------------------------------------------------------------------------------------------
// Booking window
// ---------------------------------------------------------------------------------------------

const MINUTE_MS = 60_000;
const SLOT_MS = SLOT_MINUTES * MINUTE_MS;

export interface WindowSettings {
  /** A booking starts at least this many minutes after the decision time. */
  minLeadMinutes: number;
  /** The last bookable Vietnam date is today + maxAdvanceDays (inclusive). */
  maxAdvanceDays: number;
}

/**
 * Earliest start a booking may have at `now`: the first half-hour boundary t with
 * t ≥ now + minLeadMinutes and t > now (a booking always starts in the future, even with no lead
 * time, so its hold, which ends at the latest at the start, is in the future too).
 */
export function earliestStartAt(now: Date, minLeadMinutes: number): Date {
  const threshold = now.getTime() + minLeadMinutes * MINUTE_MS;
  let earliest = Math.ceil(threshold / SLOT_MS) * SLOT_MS;
  if (earliest <= now.getTime()) {
    earliest += SLOT_MS;
  }
  return new Date(earliest);
}

export function lastBookableDate(now: Date, maxAdvanceDays: number): string {
  return addDays(vietnamDateOf(now), maxAdvanceDays);
}

export type WindowProblem =
  | { kind: 'date'; earliestDate: string; latestDate: string }
  | { kind: 'too-soon'; earliestStartAt: Date };

/**
 * Whether a slot starting at `startAt` on the Vietnam date `date` may be booked at `now`.
 * Boundaries: today and today + maxAdvanceDays are both bookable dates; a start exactly at
 * earliestStartAt() is allowed.
 */
export function bookingWindowProblem(
  date: string,
  startAt: Date,
  now: Date,
  settings: WindowSettings,
): WindowProblem | null {
  const today = vietnamDateOf(now);
  const latestDate = lastBookableDate(now, settings.maxAdvanceDays);
  if (date < today || date > latestDate) {
    return { kind: 'date', earliestDate: today, latestDate };
  }
  const earliest = earliestStartAt(now, settings.minLeadMinutes);
  if (startAt.getTime() < earliest.getTime()) {
    return { kind: 'too-soon', earliestStartAt: earliest };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Free ranges
// ---------------------------------------------------------------------------------------------

/** [startMinute, endMinute) of one Vietnam day. */
export interface MinuteRange {
  startMinute: number;
  endMinute: number;
}

/**
 * The parts of `window` that no busy range touches, in order. Busy ranges may overlap each other
 * and stick out of the window. Every bound in CourtHub is on the 30-minute grid, so the result
 * is too.
 */
export function freeRanges(window: MinuteRange, busy: readonly MinuteRange[]): MinuteRange[] {
  if (window.endMinute <= window.startMinute) {
    return [];
  }
  const sorted = busy
    .filter((range) => range.endMinute > window.startMinute && range.startMinute < window.endMinute)
    .sort((left, right) => left.startMinute - right.startMinute);
  const free: MinuteRange[] = [];
  let cursor = window.startMinute;
  for (const range of sorted) {
    if (range.startMinute > cursor) {
      free.push({ startMinute: cursor, endMinute: range.startMinute });
    }
    cursor = Math.max(cursor, range.endMinute);
    if (cursor >= window.endMinute) {
      break;
    }
  }
  if (cursor < window.endMinute) {
    free.push({ startMinute: cursor, endMinute: window.endMinute });
  }
  return free;
}

/** The busy part of an instant range within the Vietnam day that starts at `dayStart`. */
export function minutesWithinDay(dayStart: Date, from: Date, to: Date): MinuteRange {
  const toMinute = (instant: Date) =>
    Math.min(1440, Math.max(0, Math.round((instant.getTime() - dayStart.getTime()) / MINUTE_MS)));
  return { startMinute: toMinute(from), endMinute: toMinute(to) };
}
