import { ApiError } from '@/lib/api/api-error';
import { resetSessionStore, startSession } from '@/lib/auth/session-store';
import { CUSTOMER, FakeApi } from '@/test-support/fake-api';
import {
  availability,
  booking,
  BOOKING_QUOTE,
  bookingDetail,
  COURT_B,
} from '@/test-support/m6-fixtures';
import {
  changedQuoteOf,
  createBooking,
  fetchAvailability,
  fetchMyBookings,
  parseAvailability,
  parseBooking,
  parseBookingDetail,
  parseBookingQuote,
} from './bookings-api';

describe('booking response checks', () => {
  it.each([0, 15, 60])('rejects a %i-minute step before building the grid', (slotMinutes) => {
    expect(() => parseAvailability({ ...availability(), slotMinutes })).toThrow(
      'Unsupported booking slot duration',
    );
  });

  it('reads availability, quotes, bookings and details', () => {
    expect(parseAvailability(availability()).courts[1]?.freeRanges).toEqual([
      { startMinute: 300, endMinute: 1380 },
    ]);
    expect(parseBookingQuote(BOOKING_QUOTE)).toMatchObject({
      terms: { holdMinutes: 10, refundPercent: 100 },
      fingerprint: BOOKING_QUOTE.fingerprint,
    });
    expect(parseBooking(booking())).toMatchObject({
      code: 'CH7K3M9Q2X',
      holdActive: true,
      amountDue: 80_000,
    });
    expect(parseBookingDetail(bookingDetail()).history).toHaveLength(1);
    // A booking ending at midnight ends at 24:00.
    expect(parseBooking(booking({ endTime: '24:00' })).endTime).toBe('24:00');
  });

  it.each([
    [
      'a quote without fingerprint',
      () => parseBookingQuote({ ...BOOKING_QUOTE, fingerprint: undefined }),
    ],
    ['an unknown status', () => parseBooking(booking({ status: 'PAID' }))],
    ['a negative amount', () => parseBooking(booking({ amountDue: -1 }))],
    ['a minute past the day', () => parseAvailability(availability({ closeMinute: 1500 }))],
    ['a detail without history', () => parseBookingDetail(booking())],
  ])('refuses %s', (_label, parse) => {
    expect(parse).toThrow();
  });

  it('takes the new quote out of a PRICE_CHANGED error, if it is there', () => {
    expect(changedQuoteOf({ quote: BOOKING_QUOTE })?.fingerprint).toBe(BOOKING_QUOTE.fingerprint);
    expect(changedQuoteOf({ quote: { totalAmount: 1 } })).toBeUndefined();
    expect(changedQuoteOf(undefined)).toBeUndefined();
  });
});

describe('booking calls', () => {
  beforeEach(() => {
    resetSessionStore();
    startSession({ accessToken: 'token-1', expiresIn: 900, user: CUSTOMER });
  });

  it('sends the Idempotency-Key and the token with POST /bookings', async () => {
    const api = new FakeApi().on('POST /bookings', { status: 201, body: booking() });
    const input = {
      courtId: COURT_B.id,
      date: '2027-01-06',
      startTime: '15:30',
      endTime: '16:30',
      expectedFingerprint: BOOKING_QUOTE.fingerprint,
    };
    await createBooking(input, 'k'.repeat(32));
    const [call] = api.callsTo('POST /bookings');
    expect(call?.headers).toMatchObject({
      'Idempotency-Key': 'k'.repeat(32),
      Authorization: 'Bearer token-1',
      'Content-Type': 'application/json',
    });
    expect(call?.body).toEqual(input);
  });

  it('asks for availability and my bookings with paging and filters', async () => {
    const api = new FakeApi()
      .on('GET /availability', { status: 200, body: availability() })
      .on('GET /me/bookings', {
        status: 200,
        body: {
          items: [booking()],
          pagination: { page: 2, pageSize: 10, totalItems: 11, totalPages: 2 },
          serverTime: '2027-01-05T03:00:00.000Z',
        },
      });
    await fetchAvailability({ date: '2027-01-06', page: 1 });
    await fetchAvailability({ date: '2027-01-06', page: 2, q: 'mái che' });
    await fetchMyBookings({ page: 2, status: 'PENDING_DEPOSIT' });
    expect(api.calls.map((call) => call.path)).toEqual([
      '/availability?date=2027-01-06&page=1&pageSize=10',
      '/availability?date=2027-01-06&page=2&pageSize=10&q=m%C3%A1i+che',
      '/me/bookings?page=2&pageSize=10&status=PENDING_DEPOSIT',
    ]);
  });

  it('turns an unreadable 201 into an ApiError (the booking may exist: retry with the key)', async () => {
    new FakeApi().on('POST /bookings', { status: 201, body: { id: 'x' } });
    await expect(
      createBooking(
        {
          courtId: COURT_B.id,
          date: '2027-01-06',
          startTime: '15:30',
          endTime: '16:30',
          expectedFingerprint: 'a'.repeat(64),
        },
        'k'.repeat(32),
      ),
    ).rejects.toMatchObject({ constructor: ApiError, code: 'UNEXPECTED_RESPONSE' });
  });
});
