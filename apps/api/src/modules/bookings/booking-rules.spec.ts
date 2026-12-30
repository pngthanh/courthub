import { atVietnamMinute } from '../../common/time/vietnam-time';
import {
  BOOKING_CODE_ALPHABET,
  BOOKING_CODE_PATTERN,
  bookingWindowProblem,
  earliestStartAt,
  freeRanges,
  lastBookableDate,
  minutesWithinDay,
  newBookingCode,
} from './booking-rules';

/** Fixed instants in Vietnam time: 2027-01-05 is a Tuesday. */
const at = (date: string, minute: number, extraMs = 0) =>
  new Date(atVietnamMinute(date, minute).getTime() + extraMs);
const SETTINGS = { minLeadMinutes: 30, maxAdvanceDays: 14 };

describe('newBookingCode', () => {
  it('is CH and 8 characters of the unambiguous alphabet', () => {
    for (let index = 0; index < 200; index += 1) {
      const code = newBookingCode();
      expect(code).toMatch(BOOKING_CODE_PATTERN);
      expect(code).toHaveLength(10);
    }
    expect(BOOKING_CODE_ALPHABET).not.toMatch(/[01ILO]/);
  });

  it('uses the random source it is given', () => {
    expect(newBookingCode(() => 0)).toBe('CH22222222');
    expect(newBookingCode((max) => max - 1)).toBe('CHZZZZZZZZ');
  });
});

describe('earliestStartAt', () => {
  it.each([
    ['10:07 with 30 min lead', at('2027-01-05', 607), 30, at('2027-01-05', 660)],
    [
      '10:00 sharp with 30 min lead (exactly on the grid)',
      at('2027-01-05', 600),
      30,
      at('2027-01-05', 630),
    ],
    ['10:00 sharp without lead: never now itself', at('2027-01-05', 600), 0, at('2027-01-05', 630)],
    ['10:00:00.001 without lead', at('2027-01-05', 600, 1), 0, at('2027-01-05', 630)],
    ['09:59:59.999 without lead', at('2027-01-05', 600, -1), 0, at('2027-01-05', 600)],
    ['23:50 with 30 min lead crosses midnight', at('2027-01-05', 1430), 30, at('2027-01-06', 30)],
  ])('%s', (_label, now, lead, expected) => {
    expect(earliestStartAt(now, lead).toISOString()).toBe(expected.toISOString());
  });
});

describe('bookingWindowProblem', () => {
  const now = at('2027-01-05', 600); // 10:00 Tuesday

  it('accepts today and the last bookable date (both inclusive)', () => {
    expect(lastBookableDate(now, 14)).toBe('2027-01-19');
    expect(bookingWindowProblem('2027-01-05', at('2027-01-05', 630), now, SETTINGS)).toBeNull();
    expect(bookingWindowProblem('2027-01-19', at('2027-01-19', 1320), now, SETTINGS)).toBeNull();
  });

  it('refuses yesterday and the day after the last bookable date', () => {
    expect(bookingWindowProblem('2027-01-04', at('2027-01-04', 900), now, SETTINGS)).toEqual({
      kind: 'date',
      earliestDate: '2027-01-05',
      latestDate: '2027-01-19',
    });
    expect(bookingWindowProblem('2027-01-20', at('2027-01-20', 300), now, SETTINGS)).toMatchObject({
      kind: 'date',
    });
  });

  it('refuses a start inside the lead time and accepts the first one after it', () => {
    expect(bookingWindowProblem('2027-01-05', at('2027-01-05', 600), now, SETTINGS)).toEqual({
      kind: 'too-soon',
      earliestStartAt: at('2027-01-05', 630),
    });
    expect(bookingWindowProblem('2027-01-05', at('2027-01-05', 630), now, SETTINGS)).toBeNull();
  });

  it('counts dates in Vietnam time: 23:59 on the 5th is still the 5th, 00:00 is the 6th', () => {
    const lateEvening = at('2027-01-05', 1439);
    expect(lastBookableDate(lateEvening, 14)).toBe('2027-01-19');
    const midnight = at('2027-01-06', 0);
    expect(lastBookableDate(midnight, 14)).toBe('2027-01-20');
    expect(
      bookingWindowProblem('2027-01-05', at('2027-01-05', 1380), midnight, SETTINGS),
    ).toMatchObject({
      kind: 'date',
    });
  });
});

describe('freeRanges', () => {
  const window = { startMinute: 300, endMinute: 1380 };

  it('is the whole window without busy time', () => {
    expect(freeRanges(window, [])).toEqual([window]);
  });

  it('subtracts overlapping, adjacent and out-of-window busy ranges', () => {
    expect(
      freeRanges(window, [
        { startMinute: 600, endMinute: 660 },
        { startMinute: 630, endMinute: 720 }, // overlaps the previous one
        { startMinute: 720, endMinute: 780 }, // adjacent: no free gap between them
        { startMinute: 0, endMinute: 330 }, // starts before the window
        { startMinute: 1320, endMinute: 1440 }, // ends after it
      ]),
    ).toEqual([
      { startMinute: 330, endMinute: 600 },
      { startMinute: 780, endMinute: 1320 },
    ]);
  });

  it('is empty when the window is empty or fully busy', () => {
    expect(freeRanges({ startMinute: 1440, endMinute: 1380 }, [])).toEqual([]);
    expect(freeRanges(window, [{ startMinute: 0, endMinute: 1440 }])).toEqual([]);
  });
});

describe('minutesWithinDay', () => {
  it('clamps a range that crosses midnight to the day', () => {
    const dayStart = at('2027-01-05', 0);
    expect(minutesWithinDay(dayStart, at('2027-01-04', 1380), at('2027-01-05', 120))).toEqual({
      startMinute: 0,
      endMinute: 120,
    });
    expect(minutesWithinDay(dayStart, at('2027-01-05', 1380), at('2027-01-06', 60))).toEqual({
      startMinute: 1380,
      endMinute: 1440,
    });
  });
});
