import { formatMoney } from './money';

describe('formatMoney', () => {
  it('writes whole đồng with Vietnamese grouping', () => {
    expect(formatMoney(80_000)).toBe('80.000 đ');
    expect(formatMoney(1_500_000)).toBe('1.500.000 đ');
    expect(formatMoney(0)).toBe('0 đ');
  });
});
