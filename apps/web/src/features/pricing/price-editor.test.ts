import {
  type BandDraft,
  checkBands,
  draftsMatch,
  gapsLabel,
  parsePrice,
  sameBands,
} from './price-editor';

function draft(startMinute: number, endMinute: number, price: string): BandDraft {
  return {
    key: `${startMinute}`,
    startMinute: String(startMinute),
    endMinute: String(endMinute),
    price,
  };
}

const OPEN = 300;
const CLOSE = 1380;

describe('parsePrice', () => {
  it.each([
    ['100.000', 100_000],
    ['100 000', 100_000],
    ['100000', 100_000],
    [' 1.500.000 ', 1_500_000],
  ])('reads %p', (text, value) => {
    expect(parsePrice(text)).toBe(value);
  });

  it.each(['', 'abc', '1,5', '-1000', '100.00', '1e5', '10.0000'])('refuses %p', (text) => {
    expect(parsePrice(text)).toBeUndefined();
  });
});

describe('checkBands', () => {
  it('accepts the demo weekday list and returns it sorted', () => {
    const check = checkBands([draft(960, 1440, '100.000'), draft(0, 960, '60.000')], OPEN, CLOSE);
    expect(check.bands).toEqual([
      { startMinute: 0, endMinute: 960, pricePerHour: 60_000 },
      { startMinute: 960, endMinute: 1440, pricePerHour: 100_000 },
    ]);
    expect(check.gaps).toEqual([]);
  });

  it('shows the parts of the opening hours without a price', () => {
    const check = checkBands([draft(300, 900, '1.000'), draft(960, 1320, '1.000')], OPEN, CLOSE);
    expect(check.bands).toBeUndefined();
    expect(gapsLabel(check.gaps)).toBe('15:00–16:00, 22:00–23:00');
  });

  it('marks overlapping rows and still finds no gap', () => {
    const check = checkBands([draft(0, 990, '60.000'), draft(960, 1440, '100.000')], OPEN, CLOSE);
    expect(check.rows[1]?.start).toBe('Trùng với khung 00:00–16:30.');
    expect(check.gaps).toEqual([]);
    expect(check.bands).toBeUndefined();
  });

  it('checks each row: times, order and price rules', () => {
    const check = checkBands(
      [draft(600, 600, '1.000'), draft(0, 300, '500'), draft(300, 1440, '100.500')],
      OPEN,
      CLOSE,
    );
    expect(check.rows[0]?.end).toBe('Giờ kết thúc phải sau giờ bắt đầu.');
    expect(check.rows[1]?.price).toMatch(/Giá từ 1\.000/);
    expect(check.rows[2]?.price).toBe('Giá phải là bội số của 1.000 đ.');
  });

  it('allows rows outside the opening hours and points them out', () => {
    const check = checkBands([draft(0, 300, '50.000'), draft(300, 1440, '80.000')], OPEN, CLOSE);
    expect(check.bands).toHaveLength(2);
    expect(check.outside).toEqual([0]);
  });

  it('needs at least one row', () => {
    const check = checkBands([], OPEN, CLOSE);
    expect(check.listIssues).toEqual(['Cần ít nhất một khung giờ.']);
    expect(check.gaps).toEqual([{ startMinute: OPEN, endMinute: CLOSE }]);
  });

  it('prices up to 24:00 when the facility closes at midnight', () => {
    expect(checkBands([draft(0, 1380, '1.000')], 300, 1440).gaps).toEqual([
      { startMinute: 1380, endMinute: 1440 },
    ]);
  });
});

describe('draftsMatch', () => {
  const bands = [{ startMinute: 0, endMinute: 960, pricePerHour: 60_000 }];

  it('compares the meaning of the rows, not how the price is written', () => {
    expect(draftsMatch([draft(0, 960, '60000')], bands)).toBe(true);
    expect(draftsMatch([draft(0, 960, '61.000')], bands)).toBe(false);
    expect(draftsMatch([], bands)).toBe(false);
  });

  it('sees a cleared field as a change, also where the band starts at 00:00', () => {
    expect(draftsMatch([{ ...draft(0, 960, '60.000'), startMinute: '' }], bands)).toBe(false);
    expect(draftsMatch([{ ...draft(0, 960, ''), price: '' }], bands)).toBe(false);
  });
});

describe('sameBands', () => {
  it('ignores the order of the rows', () => {
    const a = { startMinute: 0, endMinute: 960, pricePerHour: 60_000 };
    const b = { startMinute: 960, endMinute: 1440, pricePerHour: 100_000 };
    expect(sameBands([a, b], [b, a])).toBe(true);
    expect(sameBands([a, b], [a])).toBe(false);
  });
});
