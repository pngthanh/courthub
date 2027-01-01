import { availability as sample, COURT_A, COURT_B } from '@/test-support/m6-fixtures';
import type { Availability, CourtAvailability } from './bookings-api';
import {
  canBook,
  cellState,
  durationLabel,
  durationOptions,
  earliestMinuteOn,
  slotMinutes,
  startMinutes,
  suggestAlternatives,
} from './slot-grid';

function day(overrides: Partial<Availability> = {}): Availability {
  return { ...(sample() as Availability), ...overrides };
}

function court(ranges: [number, number][], base = COURT_B): CourtAvailability {
  return {
    ...base,
    freeRanges: ranges.map(([startMinute, endMinute]) => ({ startMinute, endMinute })),
  };
}

describe('slot grid', () => {
  it('has one 30-minute slot from opening to the last slot before closing', () => {
    const slots = slotMinutes(day());
    expect(slots[0]).toBe(300);
    expect(slots.at(-1)).toBe(1350);
    expect(slots).toHaveLength((1380 - 300) / 30);
    expect(new Set(slots.map((minute, index) => minute - (slots[index - 1] ?? 270)))).toEqual(
      new Set([30]),
    );
  });

  it('reaches 24:00 when the facility closes at midnight', () => {
    const late = day({ closeMinute: 1440 });
    const allNight = court([[300, 1440]]);
    expect(slotMinutes(late).at(-1)).toBe(1410);
    // 23:00 can start a one-hour booking that ends at 24:00; 23:30 cannot.
    expect(cellState(allNight, 1380, late)).toBe('start');
    expect(cellState(allNight, 1410, late)).toBe('short');
    expect(durationOptions(allNight, 1380, late)).toEqual([60]);
  });

  it('opening and closing: the first slot starts, the last hour only starts at closing − minimum', () => {
    const open = court([[300, 1380]]);
    expect(cellState(open, 300, day())).toBe('start');
    expect(cellState(open, 1320, day())).toBe('start');
    expect(cellState(open, 1350, day())).toBe('short');
  });

  it('marks taken slots busy, and a free slot too short before a booking short', () => {
    // Court A of the sample: taken 15:30–16:30.
    const a = sample().courts[0] as CourtAvailability;
    expect(cellState(a, 870, day())).toBe('start'); // 14:30–15:30 just fits
    expect(cellState(a, 900, day())).toBe('short'); // 15:00: only 30 free minutes follow
    expect(durationOptions(a, 900, day())).toEqual([]);
    expect(cellState(a, 930, day())).toBe('busy');
    expect(cellState(a, 960, day())).toBe('busy');
    expect(cellState(a, 990, day())).toBe('start');
  });

  it('rejects starts between half-hour boundaries even inside a free range', () => {
    expect(canBook(court([[300, 1380]]), 615, 60, day())).toBe(false);
  });

  it('requires the entire booking to fit within one free range', () => {
    const split = court([
      [300, 930],
      [990, 1380],
    ]);
    expect(canBook(split, 870, 60, day())).toBe(true);
    expect(canBook(split, 990, 60, day())).toBe(true);
    expect(canBook(split, 870, 180, day())).toBe(false);
    expect(canBook(split, 930, 60, day())).toBe(false);
  });

  it('uses the configured durations: minimum to maximum, by slot, within the free range', () => {
    const open = court([[300, 1380]]);
    expect(durationOptions(open, 600, day())).toEqual([60, 90, 120, 150, 180]);
    expect(
      durationOptions(open, 600, day({ minDurationMinutes: 90, maxDurationMinutes: 120 })),
    ).toEqual([90, 120]);
    // Up to the next booking: free 10:00–11:30 only.
    expect(durationOptions(court([[600, 690]]), 600, day())).toEqual([60, 90]);
    expect(canBook(open, 600, 120, day())).toBe(true);
    expect(canBook(open, 600, 75, day())).toBe(false);
    expect(canBook(open, 600, 240, day())).toBe(false);
  });

  it('nothing before the earliest start the API allows today', () => {
    // Today 2027-01-05, earliest start 10:30 Vietnam time (03:30 UTC).
    const today = day({ date: '2027-01-05' });
    const open = court([[300, 1380]]);
    expect(earliestMinuteOn('2027-01-05', today)).toBe(630);
    expect(cellState(open, 600, today)).toBe('past');
    expect(cellState(open, 630, today)).toBe('start');
    expect(startMinutes(open, today)[0]).toBe(630);
  });

  it('nothing outside the bookable window, also on its last day the whole day is open', () => {
    const open = court([[300, 1380]]);
    expect(earliestMinuteOn('2027-01-04', day())).toBeUndefined();
    expect(earliestMinuteOn('2027-01-20', day())).toBeUndefined();
    expect(earliestMinuteOn('2027-01-19', day())).toBe(0);
    expect(cellState(open, 300, day({ date: '2027-01-20' }))).toBe('past');
    // Lead time that already reaches the next day: no start on today's date.
    const lateNight = day({ date: '2027-01-05', earliestStartAt: '2027-01-05T17:30:00.000Z' });
    expect(earliestMinuteOn('2027-01-05', lateNight)).toBeUndefined();
  });

  describe('suggestAlternatives', () => {
    const taken = { courtId: COURT_B.id, start: 930, duration: 60 };

    it('nearest start first, same duration, never the slot that failed, at most five', () => {
      const answer = day({
        courts: [court([[300, 1380]], COURT_A), court([[300, 1380]])],
      });
      const offered = suggestAlternatives(answer, taken);
      expect(offered).toHaveLength(5);
      expect(offered[0]).toMatchObject({ courtCode: 'C01', start: 930, duration: 60 });
      expect(offered.some((entry) => entry.courtId === COURT_B.id && entry.start === 930)).toBe(
        false,
      );
      // 15:00 before 16:00 at the same distance; C01 before C02 at the same start.
      expect(
        offered.slice(1, 5).map((entry) => `${entry.courtCode}-${String(entry.start)}`),
      ).toEqual(['C01-900', 'C02-900', 'C01-960', 'C02-960']);
    });

    it('a shorter booking when the wanted length does not fit, never below the minimum', () => {
      const answer = day({ courts: [court([[1020, 1110]])] });
      expect(suggestAlternatives(answer, { ...taken, duration: 120 })).toEqual([
        expect.objectContaining({ start: 1020, duration: 90 }),
        expect.objectContaining({ start: 1050, duration: 60 }),
      ]);
      expect(suggestAlternatives(day({ courts: [court([[1020, 1050]])] }), taken)).toEqual([]);
    });
  });

  it('names durations in Vietnamese', () => {
    expect(durationLabel(60)).toBe('1 giờ');
    expect(durationLabel(90)).toBe('1 giờ 30 phút');
    expect(durationLabel(30)).toBe('30 phút');
  });
});
