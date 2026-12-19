import { AppException } from '../../../common/errors/app.exception';
import { createValidationPipe } from '../../../common/validation/create-validation-pipe';
import { UpdateSettingsDto } from './update-settings.dto';

function validate(body: unknown): Promise<unknown> {
  return createValidationPipe().transform(body, { type: 'body', metatype: UpdateSettingsDto });
}

async function invalidFields(body: unknown): Promise<string[]> {
  try {
    await validate(body);
  } catch (error) {
    if (error instanceof AppException) {
      return (error.details as { field: string }[]).map((entry) => entry.field);
    }
    throw error;
  }
  return [];
}

describe('UpdateSettingsDto (API-47, BR-33)', () => {
  it('accepts an empty change and a partial change', async () => {
    await expect(validate({})).resolves.toEqual({});
    await expect(validate({ holdMinutes: 15 })).resolves.toEqual({ holdMinutes: 15 });
  });

  it('normalises the text fields', async () => {
    await expect(
      validate({
        name: '  CourtHub   Ninh Kiều ',
        address: ' 12  Nguyễn Văn Cừ ',
        phone: ' 0292 3888 999 ',
      }),
    ).resolves.toEqual({
      name: 'CourtHub Ninh Kiều',
      address: '12 Nguyễn Văn Cừ',
      phone: '0292 3888 999',
    });
  });

  it.each([
    ['openMinute', 0],
    ['openMinute', 1410],
    ['closeMinute', 1440],
    ['closeMinute', 30],
    ['minDurationMinutes', 30],
    ['maxDurationMinutes', 360],
    ['minLeadMinutes', 0],
    ['minLeadMinutes', 1440],
    ['maxAdvanceDays', 1],
    ['maxAdvanceDays', 60],
    ['maxPendingPerCustomer', 5],
    ['depositPercent', 10],
    ['depositPercent', 100],
    ['holdMinutes', 5],
    ['holdMinutes', 30],
    ['cancelCutoffHours', 0],
    ['cancelCutoffHours', 168],
    ['earlyCheckInMinutes', 60],
    ['noShowGraceMinutes', 0],
  ])('accepts the limit %s = %i', async (field, value) => {
    expect(await invalidFields({ [field]: value })).toEqual([]);
  });

  it.each([
    ['openMinute', -30],
    ['openMinute', 1440],
    ['openMinute', 315],
    ['closeMinute', 0],
    ['closeMinute', 1470],
    ['closeMinute', 1395],
    ['minDurationMinutes', 0],
    ['minDurationMinutes', 45],
    ['maxDurationMinutes', 390],
    ['minLeadMinutes', -1],
    ['minLeadMinutes', 1441],
    ['maxAdvanceDays', 0],
    ['maxAdvanceDays', 61],
    ['maxPendingPerCustomer', 0],
    ['maxPendingPerCustomer', 6],
    ['depositPercent', 9],
    ['depositPercent', 101],
    ['holdMinutes', 4],
    ['holdMinutes', 31],
    ['cancelCutoffHours', 169],
    ['earlyCheckInMinutes', 61],
    ['noShowGraceMinutes', -1],
    ['holdMinutes', 10.5],
    ['holdMinutes', '10'],
    ['holdMinutes', null],
    ['openMinute', null],
  ])('rejects %s = %j', async (field, value) => {
    expect(await invalidFields({ [field]: value })).toEqual([field]);
  });

  it.each([
    ['name', ''],
    ['name', '   '],
    ['name', 'x'.repeat(101)],
    ['address', ''],
    ['address', 'x'.repeat(256)],
    ['phone', '12345'],
    ['phone', 'call me'],
    ['phone', '0'.repeat(21)],
    ['name', null],
    ['phone', null],
  ])('rejects %s = %j', async (field, value) => {
    expect(await invalidFields({ [field]: value })).toEqual([field]);
  });

  it('refuses the time zone, the id and the editor: they are not editable', async () => {
    expect(
      (await invalidFields({ timezone: 'UTC', id: 2, updatedById: 'x', updatedAt: 'x' })).sort(),
    ).toEqual(['id', 'timezone', 'updatedAt', 'updatedById']);
  });

  it('expects an ISO 8601 timestamp in expectedUpdatedAt', async () => {
    expect(await invalidFields({ expectedUpdatedAt: '2027-01-05T10:00:00.000Z' })).toEqual([]);
    expect(await invalidFields({ expectedUpdatedAt: 'yesterday' })).toEqual(['expectedUpdatedAt']);
  });
});
