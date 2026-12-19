/** CourtHub operates in Vietnam; times are always shown in Vietnam time, whatever the device says. */
export const APP_TIME_ZONE = 'Asia/Ho_Chi_Minh';

const timeFormatter = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
  timeZone: APP_TIME_ZONE,
});

/** `2027-01-05T03:04:05Z` → `10:04:05` */
export function formatTime(value: Date | string | number): string {
  return timeFormatter.format(new Date(value));
}

/** Human-readable duration in Vietnamese, two units at most: `45 giây`, `2 giờ 5 phút`. */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);

  if (days > 0) return hours > 0 ? `${days} ngày ${hours} giờ` : `${days} ngày`;
  if (hours > 0) return minutes > 0 ? `${hours} giờ ${minutes} phút` : `${hours} giờ`;
  if (minutes > 0) return `${minutes} phút`;
  return `${seconds} giây`;
}

const dateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: APP_TIME_ZONE,
});

const dateFormatter = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: APP_TIME_ZONE,
});

/** `2027-01-05T03:04:05Z` → `10:04 05/01/2027` (Vietnam time). */
export function formatDateTime(value: Date | string | number): string {
  const parts = dateTimeFormatter.formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('hour')}:${part('minute')} ${part('day')}/${part('month')}/${part('year')}`;
}

/** `2027-01-05T18:00:00Z` → `06/01/2027` (the Vietnam date). */
export function formatDate(value: Date | string | number): string {
  return dateFormatter.format(new Date(value));
}

/** Minutes after midnight → `HH:mm`; 1440 is the end of the day, `24:00`. */
export function formatMinuteOfDay(minute: number): string {
  const hours = Math.floor(minute / 60);
  return `${String(hours).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

/**
 * Start and end of a booking in Vietnam time, e.g. `05/01/2027, 22:00–24:00`. A booking that ends
 * at midnight ends at 24:00 of its own day, as the opening hours are written.
 */
export function formatTimeRange(startAt: string, endAt: string): string {
  const startMs = Date.parse(startAt);
  const startDate = formatDate(startMs);
  const vietnamMidnight = Date.parse(`${toVietnamIsoDate(startMs)}T00:00:00+07:00`);
  const startMinute = Math.round((startMs - vietnamMidnight) / 60_000);
  const endMinute = Math.round((Date.parse(endAt) - vietnamMidnight) / 60_000);
  return `${startDate}, ${formatMinuteOfDay(startMinute)}–${formatMinuteOfDay(endMinute)}`;
}

function toVietnamIsoDate(instant: number): string {
  return new Date(instant + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
