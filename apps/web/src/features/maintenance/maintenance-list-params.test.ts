import { COURT } from '@/test-support/m5-fixtures';
import { maintenanceListHref, readMaintenanceListParams } from './maintenance-list-params';

describe('maintenance list params', () => {
  it('reads valid filters and ignores values the API would refuse', () => {
    expect(
      readMaintenanceListParams(
        new URLSearchParams(`courtId=${COURT.id}&date=2027-01-06&state=IN_PROGRESS&page=3`),
      ),
    ).toEqual({ courtId: COURT.id, date: '2027-01-06', state: 'IN_PROGRESS', page: 3 });
    expect(
      readMaintenanceListParams(new URLSearchParams('courtId=abc&date=2027-02-30&state=X&page=-1')),
    ).toEqual({ courtId: undefined, date: undefined, state: undefined, page: 1 });
    expect(readMaintenanceListParams(new URLSearchParams('date=0202-01-06')).date).toBeUndefined();
  });

  it('writes only the filters that are set', () => {
    expect(maintenanceListHref('/admin/maintenance', { page: 1 })).toBe('/admin/maintenance');
    expect(maintenanceListHref('/admin/maintenance', { date: '2027-01-06', page: 2 })).toBe(
      '/admin/maintenance?date=2027-01-06&page=2',
    );
  });
});
