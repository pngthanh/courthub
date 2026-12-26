import { bandErrors, bandsVersion, coverageGaps, sameBands } from './price-bands';
import type { PriceBand } from './pricing';

const MORNING: PriceBand = { startMinute: 0, endMinute: 960, pricePerHour: 60_000 };
const EVENING: PriceBand = { startMinute: 960, endMinute: 1440, pricePerHour: 100_000 };
const WEEKDAY: PriceBand[] = [MORNING, EVENING];

describe('bandErrors', () => {
  it('accepts adjacent bands and bands beyond the opening hours', () => {
    expect(bandErrors(WEEKDAY)).toEqual([]);
    expect(bandErrors([{ startMinute: 1410, endMinute: 1440, pricePerHour: 1_000 }])).toEqual([]);
  });

  it.each([
    [{ startMinute: 15, endMinute: 60, pricePerHour: 1_000 }, 'bands.0.startMinute'],
    [{ startMinute: -30, endMinute: 60, pricePerHour: 1_000 }, 'bands.0.startMinute'],
    [{ startMinute: 0, endMinute: 1470, pricePerHour: 1_000 }, 'bands.0.endMinute'],
    [{ startMinute: 600, endMinute: 600, pricePerHour: 1_000 }, 'bands.0.endMinute'],
    [{ startMinute: 600, endMinute: 570, pricePerHour: 1_000 }, 'bands.0.endMinute'],
    [{ startMinute: 0, endMinute: 60, pricePerHour: 0 }, 'bands.0.pricePerHour'],
    [{ startMinute: 0, endMinute: 60, pricePerHour: 1_500 }, 'bands.0.pricePerHour'],
    [{ startMinute: 0, endMinute: 60, pricePerHour: -1_000 }, 'bands.0.pricePerHour'],
    [{ startMinute: 0, endMinute: 60, pricePerHour: 10_001_000 }, 'bands.0.pricePerHour'],
  ])('reports %j on %s', (band, field) => {
    expect(bandErrors([band]).map((error) => error.field)).toEqual([field]);
  });

  it('reports every kind of overlap on the later band, in words', () => {
    const cases: [PriceBand[], string][] = [
      // identical
      [
        [
          { startMinute: 600, endMinute: 720, pricePerHour: 1_000 },
          { startMinute: 600, endMinute: 720, pricePerHour: 2_000 },
        ],
        'bands.1.startMinute',
      ],
      // partial
      [
        [
          { startMinute: 600, endMinute: 720, pricePerHour: 1_000 },
          { startMinute: 690, endMinute: 780, pricePerHour: 2_000 },
        ],
        'bands.1.startMinute',
      ],
      // contains
      [
        [
          { startMinute: 600, endMinute: 900, pricePerHour: 1_000 },
          { startMinute: 660, endMinute: 720, pricePerHour: 2_000 },
        ],
        'bands.1.startMinute',
      ],
      // inside, listed first
      [
        [
          { startMinute: 660, endMinute: 720, pricePerHour: 2_000 },
          { startMinute: 600, endMinute: 900, pricePerHour: 1_000 },
        ],
        'bands.0.startMinute',
      ],
    ];
    for (const [bands, field] of cases) {
      const errors = bandErrors(bands);
      expect(errors.map((error) => error.field)).toEqual([field]);
      expect(errors[0]?.messages[0]).toMatch(/^overlaps the band \d{2}:\d{2}–\d{2}:\d{2}$/);
    }
  });
});

describe('coverageGaps', () => {
  it('finds the parts of the opening hours without a price', () => {
    expect(coverageGaps(WEEKDAY, 300, 1380)).toEqual([]);
    expect(
      coverageGaps([{ startMinute: 360, endMinute: 900, pricePerHour: 1_000 }], 300, 1380),
    ).toEqual([
      { startMinute: 300, endMinute: 360 },
      { startMinute: 900, endMinute: 1380 },
    ]);
    expect(
      coverageGaps(
        [
          { startMinute: 0, endMinute: 600, pricePerHour: 1_000 },
          { startMinute: 660, endMinute: 1440, pricePerHour: 1_000 },
        ],
        300,
        1380,
      ),
    ).toEqual([{ startMinute: 600, endMinute: 660 }]);
    expect(coverageGaps([], 300, 1380)).toEqual([{ startMinute: 300, endMinute: 1380 }]);
  });
});

describe('bandsVersion', () => {
  it('depends on content only, not on order', () => {
    expect(bandsVersion(WEEKDAY)).toMatch(/^[0-9a-f]{64}$/);
    expect(bandsVersion([...WEEKDAY].reverse())).toBe(bandsVersion(WEEKDAY));
    expect(sameBands(WEEKDAY, [...WEEKDAY])).toBe(true);
  });

  it('changes when a price changes, a band is split, or a band is removed', () => {
    const base = bandsVersion(WEEKDAY);
    expect(
      bandsVersion([MORNING, { startMinute: 960, endMinute: 1440, pricePerHour: 110_000 }]),
    ).not.toBe(base);
    expect(
      bandsVersion([
        { startMinute: 0, endMinute: 480, pricePerHour: 60_000 },
        { startMinute: 480, endMinute: 960, pricePerHour: 60_000 },
        EVENING,
      ]),
    ).not.toBe(base);
    expect(bandsVersion([MORNING])).not.toBe(base);
  });
});
