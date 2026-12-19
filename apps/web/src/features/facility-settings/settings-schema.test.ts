import { changedValues, durationLabel, settingsSchema, toFormValues } from './settings-schema';
import type { FacilitySettings } from './settings-api';

const SETTINGS: FacilitySettings = {
  name: 'CourtHub',
  address: 'Cần Thơ',
  phone: '0292 3888 999',
  timezone: 'Asia/Ho_Chi_Minh',
  openMinute: 300,
  closeMinute: 1380,
  minDurationMinutes: 60,
  maxDurationMinutes: 180,
  minLeadMinutes: 30,
  maxAdvanceDays: 14,
  maxPendingPerCustomer: 2,
  depositPercent: 30,
  holdMinutes: 10,
  cancelCutoffHours: 24,
  earlyCheckInMinutes: 15,
  noShowGraceMinutes: 15,
  updatedAt: '2027-01-05T10:00:00.000Z',
  updatedBy: null,
};

function errorsOf(changes: object): Record<string, string> {
  const result = settingsSchema.safeParse({ ...toFormValues(SETTINGS), ...changes });
  if (result.success) {
    return {};
  }
  // The form shows the first problem of each field.
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    errors[issue.path.join('.')] ??= issue.message;
  }
  return errors;
}

describe('settings form rules (BR-33)', () => {
  it('accepts the loaded settings unchanged', () => {
    expect(errorsOf({})).toEqual({});
  });

  it.each([
    [{ depositPercent: '9' }, 'depositPercent', 'Tỷ lệ đặt cọc từ 10 đến 100%.'],
    [{ holdMinutes: '31' }, 'holdMinutes', 'Thời gian giữ chỗ từ 5 đến 30 phút.'],
    [{ maxAdvanceDays: '' }, 'maxAdvanceDays', 'Vui lòng nhập số ngày được đặt trước.'],
    [
      { minLeadMinutes: '1.5' },
      'minLeadMinutes',
      'Thời gian đặt trước tối thiểu phải là số nguyên.',
    ],
    [{ name: '   ' }, 'name', 'Vui lòng nhập tên cơ sở.'],
    [
      { phone: '12345' },
      'phone',
      'Số điện thoại gồm ít nhất 6 chữ số; chỉ dùng chữ số, khoảng trắng và + . ( ) -.',
    ],
  ])('rejects %j', (change, field, message) => {
    expect(errorsOf(change)[field]).toBe(message);
  });

  it('checks the fields against each other', () => {
    expect(errorsOf({ openMinute: '600', closeMinute: '600' }).closeMinute).toBe(
      'Giờ đóng cửa phải sau giờ mở cửa.',
    );
    expect(errorsOf({ openMinute: '600', closeMinute: '630' }).closeMinute).toBe(
      'Thời gian mở cửa phải dài ít nhất bằng thời lượng đặt tối thiểu.',
    );
    expect(errorsOf({ minDurationMinutes: '240' }).maxDurationMinutes).toBe(
      'Thời lượng tối đa không được nhỏ hơn thời lượng tối thiểu.',
    );
    expect(errorsOf({ openMinute: '0', closeMinute: '1440' })).toEqual({});
  });

  it('sends only what changed, with names and numbers normalised', () => {
    const parsed = settingsSchema.parse({
      ...toFormValues(SETTINGS),
      name: '  CourtHub   2 ',
      holdMinutes: '15',
      closeMinute: '1380',
    });
    expect(changedValues(SETTINGS, parsed)).toEqual({ name: 'CourtHub 2', holdMinutes: 15 });
  });

  it('labels durations in hours and minutes', () => {
    expect(durationLabel(30)).toBe('30 phút');
    expect(durationLabel(60)).toBe('1 giờ');
    expect(durationLabel(90)).toBe('1 giờ 30 phút');
  });
});
