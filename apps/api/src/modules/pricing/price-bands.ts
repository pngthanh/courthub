import { createHash } from 'node:crypto';
import type { FieldError } from '../../common/validation/create-validation-pipe';
import { formatMinute } from '../../common/time/vietnam-time';
import type { PriceBand } from './pricing';

/**
 * Rules of a day type's price bands as the Admin saves them, and the version stamp that detects
 * a stale editor. Pure: the service runs them on the data it read under the settings lock.
 */

export const PRICE_PER_HOUR_MIN = 1_000;
/** A business ceiling far below the integer column, so no booking total can overflow. */
export const PRICE_PER_HOUR_MAX = 10_000_000;
export const PRICE_STEP = 1_000;
export const MAX_BANDS_PER_DAY_TYPE = 48;

/**
 * Problems of a list of bands, each attached to the field to fix (`bands.2.endMinute`). Covers
 * what the database also checks (grid, range, price, no overlap), so the Admin gets every
 * problem at once in words instead of the first constraint name.
 */
export function bandErrors(bands: readonly PriceBand[], path = 'bands'): FieldError[] {
  const errors: FieldError[] = [];
  bands.forEach((band, index) => {
    const at = `${path}.${index}`;
    if (band.startMinute % 30 !== 0 || band.startMinute < 0 || band.startMinute >= 1440) {
      errors.push({
        field: `${at}.startMinute`,
        messages: ['startMinute must be on the half hour, from 00:00 to 23:30'],
      });
    }
    if (band.endMinute % 30 !== 0 || band.endMinute <= 0 || band.endMinute > 1440) {
      errors.push({
        field: `${at}.endMinute`,
        messages: ['endMinute must be on the half hour, from 00:30 to 24:00'],
      });
    } else if (band.endMinute <= band.startMinute) {
      errors.push({ field: `${at}.endMinute`, messages: ['endMinute must be after startMinute'] });
    }
    if (
      !Number.isInteger(band.pricePerHour) ||
      band.pricePerHour < PRICE_PER_HOUR_MIN ||
      band.pricePerHour > PRICE_PER_HOUR_MAX ||
      band.pricePerHour % PRICE_STEP !== 0
    ) {
      errors.push({
        field: `${at}.pricePerHour`,
        messages: [
          `pricePerHour must be a multiple of ${PRICE_STEP} between ${PRICE_PER_HOUR_MIN} and ${PRICE_PER_HOUR_MAX}`,
        ],
      });
    }
  });

  // Overlaps: each band that starts before the furthest end seen so far (in time order) is
  // reported, with the band it overlaps.
  const order = bands
    .map((band, index) => ({ band, index }))
    .sort((left, right) => left.band.startMinute - right.band.startMinute);
  let reach: PriceBand | undefined;
  for (const { band, index } of order) {
    if (reach !== undefined && band.startMinute < reach.endMinute) {
      errors.push({
        field: `${path}.${index}.startMinute`,
        messages: [
          `overlaps the band ${formatMinute(reach.startMinute)}–${formatMinute(reach.endMinute)}`,
        ],
      });
    }
    if (reach === undefined || band.endMinute > reach.endMinute) {
      reach = band;
    }
  }
  return mergeByField(errors);
}

/** One entry per field, with all its messages, as the validation pipe reports them. */
function mergeByField(errors: FieldError[]): FieldError[] {
  const merged = new Map<string, string[]>();
  for (const error of errors) {
    merged.set(error.field, [...(merged.get(error.field) ?? []), ...error.messages]);
  }
  return [...merged].map(([field, messages]) => ({ field, messages }));
}

/** Parts of [openMinute, closeMinute) that no band covers. Bands outside the hours are fine. */
export function coverageGaps(
  bands: readonly PriceBand[],
  openMinute: number,
  closeMinute: number,
): { startMinute: number; endMinute: number }[] {
  const gaps: { startMinute: number; endMinute: number }[] = [];
  let cursor = openMinute;
  for (const band of [...bands].sort((left, right) => left.startMinute - right.startMinute)) {
    if (band.endMinute <= cursor) {
      continue;
    }
    if (band.startMinute >= closeMinute) {
      break;
    }
    if (band.startMinute > cursor) {
      gaps.push({ startMinute: cursor, endMinute: band.startMinute });
    }
    cursor = Math.max(cursor, band.endMinute);
    if (cursor >= closeMinute) {
      break;
    }
  }
  if (cursor < closeMinute) {
    gaps.push({ startMinute: cursor, endMinute: closeMinute });
  }
  return gaps;
}

/**
 * Version of a day type's bands: SHA-256 of their content in time order. The editor sends back
 * the version it loaded; any change since — a new band, a new price, a band removed — gives a
 * different version, so a stale save is refused instead of silently undoing someone's change.
 * Two identical contents have the same version, which is harmless: nothing would be lost.
 */
export function bandsVersion(bands: readonly PriceBand[]): string {
  const canonical = [...bands]
    .sort((left, right) => left.startMinute - right.startMinute)
    .map((band) => `${band.startMinute}-${band.endMinute}-${band.pricePerHour}`)
    .join(';');
  return createHash('sha256').update(canonical).digest('hex');
}

export function sameBands(left: readonly PriceBand[], right: readonly PriceBand[]): boolean {
  return bandsVersion(left) === bandsVersion(right);
}
