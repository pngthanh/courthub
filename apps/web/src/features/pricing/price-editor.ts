import { minuteLabel } from '@/lib/vietnam-time';
import type { Gap, PriceBand } from './prices-api';

/** Limits of the API (price-bands.ts). The API checks them again. */
export const PRICE_MIN = 1_000;
export const PRICE_MAX = 10_000_000;
export const PRICE_STEP = 1_000;
export const MAX_BANDS = 48;

/** One row of the editor, as typed: selects hold minutes as text, the price is free text. */
export interface BandDraft {
  key: string;
  startMinute: string;
  endMinute: string;
  price: string;
}

export interface RowIssues {
  start?: string;
  end?: string;
  price?: string;
}

export interface EditorCheck {
  rows: RowIssues[];
  /** Parts of the opening hours no row prices. */
  gaps: Gap[];
  /** Rows (by index) that lie entirely outside the opening hours: allowed, but never used now. */
  outside: number[];
  /** Problems of the list as a whole. */
  listIssues: string[];
  /** The bands to save, sorted, when everything is valid. */
  bands?: PriceBand[];
}

let keyCounter = 0;

export function newKey(): string {
  keyCounter += 1;
  return `band-${keyCounter}`;
}

export function toDrafts(bands: readonly PriceBand[]): BandDraft[] {
  return [...bands]
    .sort((left, right) => left.startMinute - right.startMinute)
    .map((band) => ({
      key: newKey(),
      startMinute: String(band.startMinute),
      endMinute: String(band.endMinute),
      price: formatPriceInput(band.pricePerHour),
    }));
}

/** 100000 → `100.000` (as typed in Vietnam). */
export function formatPriceInput(price: number): string {
  return price.toLocaleString('vi-VN');
}

/** `100.000`, `100 000` or `100000` → 100000; anything else → undefined. */
export function parsePrice(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^\d{1,3}([.\s]?\d{3})*$/.test(trimmed) && !/^\d+$/.test(trimmed)) {
    return undefined;
  }
  const value = Number(trimmed.replace(/[.\s]/g, ''));
  return Number.isSafeInteger(value) ? value : undefined;
}

function parseMinute(text: string): number | undefined {
  if (!/^\d+$/.test(text)) {
    return undefined;
  }
  const value = Number(text);
  return value >= 0 && value <= 1440 && value % 30 === 0 ? value : undefined;
}

function rangeLabel(startMinute: number, endMinute: number): string {
  return `${minuteLabel(startMinute)}–${minuteLabel(endMinute)}`;
}

/**
 * Checks the rows the way the API will: every row valid, no overlap, and every minute of the
 * opening hours [open, close) priced. Rows outside the opening hours are allowed.
 */
export function checkBands(
  drafts: readonly BandDraft[],
  openMinute: number,
  closeMinute: number,
): EditorCheck {
  const rows: RowIssues[] = drafts.map(() => ({}));
  const listIssues: string[] = [];
  const parsed: { index: number; band: PriceBand }[] = [];

  drafts.forEach((draft, index) => {
    const issues = rows[index] ?? {};
    const start = parseMinute(draft.startMinute);
    const end = parseMinute(draft.endMinute);
    const price = parsePrice(draft.price);
    if (start === undefined || start === 1440) {
      issues.start = 'Chọn giờ bắt đầu.';
    }
    if (end === undefined || end === 0) {
      issues.end = 'Chọn giờ kết thúc.';
    } else if (start !== undefined && end <= start) {
      issues.end = 'Giờ kết thúc phải sau giờ bắt đầu.';
    }
    if (draft.price.trim() === '') {
      issues.price = 'Nhập giá mỗi giờ.';
    } else if (price === undefined) {
      issues.price = 'Giá là số nguyên đồng, ví dụ 100.000.';
    } else if (price < PRICE_MIN || price > PRICE_MAX) {
      issues.price = `Giá từ ${formatPriceInput(PRICE_MIN)} đến ${formatPriceInput(PRICE_MAX)} đ/giờ.`;
    } else if (price % PRICE_STEP !== 0) {
      issues.price = 'Giá phải là bội số của 1.000 đ.';
    }
    if (start !== undefined && end !== undefined && end > start && issues.start === undefined) {
      parsed.push({
        index,
        band: { startMinute: start, endMinute: end, pricePerHour: price ?? 0 },
      });
    }
  });

  // Overlaps, reported on the later row of each pair (in time order).
  const ordered = [...parsed].sort((left, right) => left.band.startMinute - right.band.startMinute);
  let reach: PriceBand | undefined;
  for (const { index, band } of ordered) {
    if (reach !== undefined && band.startMinute < reach.endMinute) {
      const issues = rows[index] ?? {};
      issues.start ??= `Trùng với khung ${rangeLabel(reach.startMinute, reach.endMinute)}.`;
    }
    if (reach === undefined || band.endMinute > reach.endMinute) {
      reach = band;
    }
  }

  // Coverage of the opening hours by the rows whose times are valid.
  const gaps: Gap[] = [];
  let covered = openMinute;
  for (const { band } of ordered) {
    if (band.endMinute <= covered) {
      continue;
    }
    if (band.startMinute > covered && covered < closeMinute) {
      gaps.push({ startMinute: covered, endMinute: Math.min(band.startMinute, closeMinute) });
    }
    covered = Math.max(covered, band.endMinute);
    if (covered >= closeMinute) {
      break;
    }
  }
  if (covered < closeMinute) {
    gaps.push({ startMinute: covered, endMinute: closeMinute });
  }

  const outside = parsed
    .filter(({ band }) => band.endMinute <= openMinute || band.startMinute >= closeMinute)
    .map(({ index }) => index);

  if (drafts.length === 0) {
    listIssues.push('Cần ít nhất một khung giờ.');
  }
  if (drafts.length > MAX_BANDS) {
    listIssues.push(`Tối đa ${MAX_BANDS} khung giờ cho mỗi loại ngày.`);
  }

  const valid =
    listIssues.length === 0 &&
    gaps.length === 0 &&
    rows.every((issues) => Object.keys(issues).length === 0);
  return {
    rows,
    gaps,
    outside,
    listIssues,
    bands: valid ? ordered.map(({ band }) => band) : undefined,
  };
}

/** Same bands, whatever the order of the rows. */
export function sameBands(left: readonly PriceBand[], right: readonly PriceBand[]): boolean {
  const key = (bands: readonly PriceBand[]) =>
    [...bands]
      .sort((a, b) => a.startMinute - b.startMinute)
      .map((band) => `${band.startMinute}-${band.endMinute}-${band.pricePerHour}`)
      .join(';');
  return key(left) === key(right);
}

/** Whether the rows, as typed, say exactly these bands. */
export function draftsMatch(drafts: readonly BandDraft[], bands: readonly PriceBand[]): boolean {
  const typed = drafts.map((draft) => ({
    startMinute: parseMinute(draft.startMinute) ?? Number.NaN,
    endMinute: parseMinute(draft.endMinute) ?? Number.NaN,
    pricePerHour: parsePrice(draft.price) ?? Number.NaN,
  }));
  return sameBands(typed, bands);
}

/** `16:00–17:00, 22:00–23:00` */
export function gapsLabel(gaps: readonly Gap[]): string {
  return gaps.map((gap) => rangeLabel(gap.startMinute, gap.endMinute)).join(', ');
}
