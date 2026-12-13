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
