import type { NewBooking } from './bookings-api';

/**
 * The Idempotency-Key of the booking the customer is confirming ("intent": this court, date,
 * times and confirmed price).
 *
 * - One key per intent: a double click, a retry after a timeout or a network error, and a reload
 *   of the page all send the same key, so the server makes at most one booking and answers a
 *   repeat with the booking it already made.
 * - A new intent gets a new key: another slot, another court, or the same slot at a new price
 *   (after PRICE_CHANGED the customer confirms the new price, which is a new decision).
 * - Kept per account in sessionStorage (this tab, survives a reload), so one account never sends
 *   another account's key; cleared on sign-out and once the booking is made.
 * - Holds no token and no personal data: ids, date, times, the price fingerprint and the key.
 *
 * If storage is not available (private mode, quota), the key lives in memory for this page.
 */

const PREFIX = 'courthub.booking-intent.';

interface StoredIntent {
  intent: string;
  key: string;
  /** A request with this key was sent and no final answer came back. */
  sent: boolean;
}

const memory = new Map<string, StoredIntent>();

function storage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}

function slotOf(userId: string): string {
  return `${PREFIX}${userId}`;
}

function read(userId: string): StoredIntent | undefined {
  // A quota error can leave an older request in storage.
  return memory.get(userId) ?? readStoredIntent(userId);
}

function readStoredIntent(userId: string): StoredIntent | undefined {
  try {
    const raw = storage()?.getItem(slotOf(userId));
    if (raw === null || raw === undefined) {
      return undefined;
    }
    const value = JSON.parse(raw) as Partial<StoredIntent>;
    if (typeof value.intent === 'string' && typeof value.key === 'string') {
      return { intent: value.intent, key: value.key, sent: value.sent === true };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function removeStoredIntent(userId: string): void {
  try {
    storage()?.removeItem(slotOf(userId));
  } catch {
    // Storage may be disabled for this tab.
  }
}

function write(userId: string, value: StoredIntent): void {
  memory.set(userId, value);
  try {
    storage()?.setItem(slotOf(userId), JSON.stringify(value));
  } catch {
    // Keep the same retry key across reloads if only the sent flag failed to persist.
    const previous = readStoredIntent(userId);
    if (previous !== undefined && previous.key !== value.key) {
      removeStoredIntent(userId);
    }
  }
}

/** The same booking decision always gives the same text (the court id in lower case). */
export function intentOf(booking: NewBooking): string {
  return [
    booking.courtId.toLowerCase(),
    booking.date,
    booking.startTime,
    booking.endTime,
    booking.expectedFingerprint,
  ].join('|');
}

/**
 * 32 random hex characters. crypto.getRandomValues works on every page, also over plain HTTP on
 * the local network (crypto.randomUUID needs HTTPS or localhost).
 */
export function newIdempotencyKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The key for this intent: the stored one if it is the same intent, otherwise a new one. */
export function keyForIntent(userId: string, intent: string): string {
  const stored = read(userId);
  if (stored?.intent === intent) {
    return stored.key;
  }
  const key = newIdempotencyKey();
  write(userId, { intent, key, sent: false });
  return key;
}

/** Marks that the request for this intent left the browser and its outcome is not known yet. */
export function markIntentSent(userId: string, intent: string, sent: boolean): void {
  const stored = read(userId);
  if (stored?.intent === intent) {
    write(userId, { ...stored, sent });
  }
}

/**
 * The request of this account that was sent and never got a final answer, exactly as it was sent.
 * Sending it again, with the key keyForIntent gives for it, is how the page finds out what became
 * of it: even when the slot is taken by now, which may be by that very request.
 */
export function unsettledBooking(userId: string): NewBooking | undefined {
  const stored = read(userId);
  if (stored?.sent !== true) {
    return undefined;
  }
  const [courtId, date, startTime, endTime, expectedFingerprint] = stored.intent.split('|');
  return courtId !== undefined &&
    date !== undefined &&
    startTime !== undefined &&
    endTime !== undefined &&
    expectedFingerprint !== undefined
    ? { courtId, date, startTime, endTime, expectedFingerprint }
    : undefined;
}

/** The booking was made (or the intent was abandoned): the next booking gets a new key. */
export function forgetIntent(userId: string): void {
  memory.delete(userId);
  removeStoredIntent(userId);
}

/** On sign-out: no key of any account stays in this tab. */
export function forgetAllIntents(): void {
  memory.clear();
  const store = storage();
  if (store === undefined) {
    return;
  }
  try {
    const keys: string[] = [];
    for (let index = 0; index < store.length; index += 1) {
      const name = store.key(index);
      if (name?.startsWith(PREFIX) === true) {
        keys.push(name);
      }
    }
    for (const name of keys) {
      store.removeItem(name);
    }
  } catch {
    // Storage unavailable: memory is already clear.
  }
}
