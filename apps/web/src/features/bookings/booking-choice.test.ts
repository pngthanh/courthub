import { availability, COURT_A, COURT_B, FINGERPRINT_A } from '@/test-support/m6-fixtures';
import {
  bookingChoiceHref,
  choiceOf,
  earliestMinuteOn,
  effectiveChoice,
  endOptions,
  freeTimeLabel,
  isFree,
  quoteRequestOf,
  readBookingChoice,
  startOptions,
} from './booking-choice';
import { parseAvailability } from './bookings-api';

const AVAILABILITY = parseAvailability(availability());

describe('readBookingChoice / bookingChoiceHref', () => {
  it('reads a choice from the address and writes it back', () => {
    const search = new URLSearchParams(
      `date=2027-01-06&start=930&end=990&court=${COURT_A.id.toUpperCase()}`,
    );
    const choice = readBookingChoice(search, '2027-01-05');
    expect(choice).toEqual({ date: '2027-01-06', start: '930', end: '990', court: COURT_A.id });
    expect(bookingChoiceHref(choice)).toBe(
      `/booking?date=2027-01-06&start=930&end=990&court=${COURT_A.id}`,
    );
  });

  it.each([
    ['a date that does not exist', 'date=2027-02-30'],
    ['times off the grid', 'start=935&end=abc'],
    ['times past the end of the day', 'start=1470&end=99999'],
    ['a court that is not a UUID', 'court=C01'],
  ])('drops %s', (_label, query) => {
    expect(readBookingChoice(new URLSearchParams(query), '2027-01-05')).toEqual({
      date: '2027-01-05',
      start: '',
      end: '',
      court: '',
    });
  });
});

describe('start and end options', () => {
  it('starts today at the earliest allowed start, on the grid', () => {
    // earliestStartAt is 10:30 on 2027-01-05.
    expect(earliestMinuteOn('2027-01-05', AVAILABILITY)).toBe(630);
    expect(startOptions('2027-01-05', AVAILABILITY)[0]).toBe(630);
    expect(earliestMinuteOn('2027-01-06', AVAILABILITY)).toBe(0);
    expect(startOptions('2027-01-06', AVAILABILITY)[0]).toBe(300);
    expect(startOptions('2027-01-06', AVAILABILITY).at(-1)).toBe(1320);
  });

  it('offers nothing outside the booking window', () => {
    expect(startOptions('2027-01-04', AVAILABILITY)).toEqual([]);
    expect(startOptions('2027-01-20', AVAILABILITY)).toEqual([]);
  });

  it('offers no start today when the earliest start is tomorrow', () => {
    const late = parseAvailability(availability({ earliestStartAt: '2027-01-05T17:00:00.000Z' }));
    expect(startOptions('2027-01-05', late)).toEqual([]);
    expect(startOptions('2027-01-06', late)[0]).toBe(300);
  });

  it('ends between the minimum and maximum duration, never after closing', () => {
    expect(endOptions(930, AVAILABILITY)).toEqual([990, 1020, 1050, 1080, 1110]);
    expect(endOptions(1260, AVAILABILITY)).toEqual([1320, 1350, 1380]);
  });
});

describe('isFree', () => {
  const ranges = [
    { startMinute: 300, endMinute: 930 },
    { startMinute: 990, endMinute: 1380 },
  ];

  it('needs one range that holds the whole slot ([start, end))', () => {
    expect(isFree(ranges, 870, 930)).toBe(true);
    expect(isFree(ranges, 990, 1050)).toBe(true);
    expect(isFree(ranges, 900, 960)).toBe(false);
    expect(isFree(ranges, 930, 990)).toBe(false);
  });
});

describe('effectiveChoice', () => {
  const full = { date: '2027-01-06', start: '930', end: '990', court: COURT_B.id };

  it('keeps a valid choice', () => {
    expect(effectiveChoice(full, AVAILABILITY)).toEqual(full);
  });

  it('drops a court that is not free for the times', () => {
    expect(effectiveChoice({ ...full, court: COURT_A.id }, AVAILABILITY)).toEqual({
      ...full,
      court: '',
    });
  });

  it('drops times that are not offered, and keeps only the date without availability', () => {
    expect(effectiveChoice({ ...full, start: '240' }, AVAILABILITY)).toEqual({
      date: full.date,
      start: '',
      end: '',
      court: '',
    });
    expect(effectiveChoice({ ...full, end: '960' }, AVAILABILITY)).toEqual({
      date: full.date,
      start: '930',
      end: '',
      court: '',
    });
    expect(effectiveChoice(full, undefined).start).toBe('');
    // Availability of another date never validates this one.
    expect(effectiveChoice({ ...full, date: '2027-01-07' }, AVAILABILITY).start).toBe('');
  });
});

describe('choiceOf', () => {
  const request = {
    courtId: COURT_B.id,
    date: '2027-01-06',
    startTime: '22:00',
    endTime: '24:00',
    expectedFingerprint: FINGERPRINT_A,
  };
  const choice = { date: '2027-01-06', start: '1320', end: '1440', court: COURT_B.id };

  it('turns a booking request back into the choice it came from', () => {
    expect(choiceOf(request)).toEqual(choice);
    expect(quoteRequestOf(choiceOf(request))).toEqual({
      date: request.date,
      startTime: request.startTime,
      endTime: request.endTime,
    });
  });
});

describe('quoteRequestOf / freeTimeLabel', () => {
  it('writes times as HH:mm', () => {
    expect(quoteRequestOf({ date: '2027-01-06', start: '1320', end: '1440', court: '' })).toEqual({
      date: '2027-01-06',
      startTime: '22:00',
      endTime: '24:00',
    });
    expect(
      quoteRequestOf({ date: '2027-01-06', start: '930', end: '', court: '' }),
    ).toBeUndefined();
  });

  it('lists the free ranges of a court', () => {
    expect(
      freeTimeLabel(AVAILABILITY.courts[0] ?? { id: '', code: '', name: '', freeRanges: [] }),
    ).toBe('05:00–15:30, 16:30–23:00');
    expect(freeTimeLabel({ ...COURT_A, freeRanges: [] })).toBe('Không còn giờ trống');
  });
});
