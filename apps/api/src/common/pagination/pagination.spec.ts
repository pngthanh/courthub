import { offsetOf, pageInfo } from './pagination';

describe('pagination helpers', () => {
  it('computes the offset of a 1-based page', () => {
    expect(offsetOf({ page: 1, pageSize: 20 })).toBe(0);
    expect(offsetOf({ page: 3, pageSize: 20 })).toBe(40);
  });

  it('counts pages, 0 when nothing matches', () => {
    expect(pageInfo(1, 20, 0)).toEqual({ page: 1, pageSize: 20, totalItems: 0, totalPages: 0 });
    expect(pageInfo(2, 20, 20)).toEqual({ page: 2, pageSize: 20, totalItems: 20, totalPages: 1 });
    expect(pageInfo(1, 20, 41)).toEqual({ page: 1, pageSize: 20, totalItems: 41, totalPages: 3 });
  });
});
