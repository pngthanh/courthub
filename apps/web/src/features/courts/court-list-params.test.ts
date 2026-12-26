import { courtListHref, readCourtListParams } from './court-list-params';

describe('court list params', () => {
  it('reads valid filters and ignores unknown values', () => {
    expect(readCourtListParams(new URLSearchParams('q=%20s01%20&status=ACTIVE&page=2'))).toEqual({
      q: 's01',
      status: 'ACTIVE',
      page: 2,
    });
    expect(readCourtListParams(new URLSearchParams('status=DELETED&page=x'))).toEqual({
      q: undefined,
      status: undefined,
      page: 1,
    });
  });

  it('writes a short address', () => {
    expect(courtListHref('/admin/courts', { page: 1 })).toBe('/admin/courts');
    expect(courtListHref('/admin/courts', { q: 'Sân', status: 'INACTIVE', page: 3 })).toBe(
      '/admin/courts?q=S%C3%A2n&status=INACTIVE&page=3',
    );
  });
});
