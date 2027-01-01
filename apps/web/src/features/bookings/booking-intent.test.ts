import { CUSTOMER } from '@/test-support/fake-api';
import { COURT_B, FINGERPRINT_A, FINGERPRINT_B, OTHER_CUSTOMER } from '@/test-support/m6-fixtures';
import {
  forgetAllIntents,
  forgetIntent,
  intentOf,
  keyForIntent,
  markIntentSent,
  newIdempotencyKey,
  unsettledBooking,
} from './booking-intent';

const BOOKING = {
  courtId: COURT_B.id,
  date: '2027-01-06',
  startTime: '15:30',
  endTime: '16:30',
  expectedFingerprint: FINGERPRINT_A,
};

/** The pattern the API accepts for Idempotency-Key. */
const API_KEY_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

describe('booking intent keys', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    forgetAllIntents();
  });

  it('makes keys the API accepts, different every time', () => {
    const a = newIdempotencyKey();
    expect(a).toMatch(API_KEY_PATTERN);
    expect(newIdempotencyKey()).not.toBe(a);
  });

  it('gives the same key for the same intent (double click, retry)', () => {
    const intent = intentOf(BOOKING);
    expect(keyForIntent(CUSTOMER.id, intent)).toBe(keyForIntent(CUSTOMER.id, intent));
    // The court id in capitals is the same court.
    expect(intentOf({ ...BOOKING, courtId: BOOKING.courtId.toUpperCase() })).toBe(intent);
  });

  it('keeps the key in sessionStorage across a reload, with no token or contact data', async () => {
    const intent = intentOf(BOOKING);
    const key = keyForIntent(CUSTOMER.id, intent);
    const stored = Object.keys(window.sessionStorage).map(
      (name) => window.sessionStorage.getItem(name) ?? '',
    );
    expect(stored.join('')).toContain(key);
    expect(stored.join('')).not.toMatch(/token|@|0912345678|Nguyễn/i);
    // A reload: a fresh copy of the module (its memory is gone), the same storage.
    jest.resetModules();
    const fresh = await import('./booking-intent');
    expect(fresh.keyForIntent(CUSTOMER.id, intent)).toBe(key);
  });

  it('gives a new key for another slot or a new price', () => {
    const key = keyForIntent(CUSTOMER.id, intentOf(BOOKING));
    expect(keyForIntent(CUSTOMER.id, intentOf({ ...BOOKING, startTime: '16:00' }))).not.toBe(key);
    const repriced = keyForIntent(
      CUSTOMER.id,
      intentOf({ ...BOOKING, expectedFingerprint: FINGERPRINT_B }),
    );
    expect(repriced).not.toBe(key);
  });

  it('keeps accounts apart', () => {
    const intent = intentOf(BOOKING);
    expect(keyForIntent(CUSTOMER.id, intent)).not.toBe(keyForIntent(OTHER_CUSTOMER.id, intent));
  });

  it('gives back an unanswered request as it was sent, to its own account only', () => {
    const intent = intentOf(BOOKING);
    keyForIntent(CUSTOMER.id, intent);
    expect(unsettledBooking(CUSTOMER.id)).toBeUndefined();
    markIntentSent(CUSTOMER.id, intent, true);
    expect(unsettledBooking(CUSTOMER.id)).toEqual(BOOKING);
    expect(unsettledBooking(OTHER_CUSTOMER.id)).toBeUndefined();
    markIntentSent(CUSTOMER.id, intent, false);
    expect(unsettledBooking(CUSTOMER.id)).toBeUndefined();
  });

  it('forgets the key once the booking is made, and every key on sign-out', () => {
    const intent = intentOf(BOOKING);
    const key = keyForIntent(CUSTOMER.id, intent);
    forgetIntent(CUSTOMER.id);
    expect(keyForIntent(CUSTOMER.id, intent)).not.toBe(key);
    keyForIntent(OTHER_CUSTOMER.id, intent);
    window.sessionStorage.setItem('unrelated', 'kept');
    forgetAllIntents();
    expect(Object.keys(window.sessionStorage)).toEqual(['unrelated']);
  });

  it('keeps the new request in memory when storage still contains a previous key', () => {
    const oldKey = keyForIntent(CUSTOMER.id, intentOf(BOOKING));
    const next = { ...BOOKING, expectedFingerprint: FINGERPRINT_B };
    const intent = intentOf(next);
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      const key = keyForIntent(CUSTOMER.id, intent);
      markIntentSent(CUSTOMER.id, intent, true);
      expect(key).not.toBe(oldKey);
      expect(window.sessionStorage.length).toBe(0);
      expect(unsettledBooking(CUSTOMER.id)).toEqual(next);
      expect(keyForIntent(CUSTOMER.id, intent)).toBe(key);
    } finally {
      setItem.mockRestore();
    }
  });

  it('preserves the retry key across reloads if only the sent flag cannot be saved', async () => {
    const intent = intentOf(BOOKING);
    const key = keyForIntent(CUSTOMER.id, intent);
    jest.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('QuotaExceededError');
    });
    markIntentSent(CUSTOMER.id, intent, true);
    expect(unsettledBooking(CUSTOMER.id)).toEqual(BOOKING);
    jest.resetModules();
    const fresh = await import('./booking-intent');
    expect(fresh.keyForIntent(CUSTOMER.id, intent)).toBe(key);
  });

  it('still keeps one key per intent when storage refuses to write', () => {
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      const intent = intentOf(BOOKING);
      expect(keyForIntent(CUSTOMER.id, intent)).toBe(keyForIntent(CUSTOMER.id, intent));
    } finally {
      setItem.mockRestore();
    }
  });
});
