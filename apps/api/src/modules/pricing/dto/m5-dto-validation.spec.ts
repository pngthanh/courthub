import type { ArgumentMetadata } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { createValidationPipe } from '../../../common/validation/create-validation-pipe';
import { CreateCourtDto } from '../../courts/dto/create-court.dto';
import { CreateMaintenanceDto } from '../../courts/dto/create-maintenance.dto';
import { ListCourtsQueryDto } from '../../courts/dto/list-courts-query.dto';
import { ListMaintenanceQueryDto } from '../../courts/dto/list-maintenance-query.dto';
import { UpdateCourtDto } from '../../courts/dto/update-court.dto';
import { CreateHolidayDto, HolidayYearQueryDto, RenameHolidayDto } from './holiday.dto';
import { SaveDayTypePricesDto } from './price-table.dto';
import { QuoteRequestDto } from './quote.dto';

function validate(
  metatype: new () => object,
  value: unknown,
  type: ArgumentMetadata['type'] = 'body',
): Promise<unknown> {
  return createValidationPipe().transform(value, { type, metatype });
}

async function invalidFields(
  metatype: new () => object,
  value: unknown,
  type: ArgumentMetadata['type'] = 'body',
): Promise<string[]> {
  try {
    await validate(metatype, value, type);
  } catch (error) {
    if (error instanceof AppException) {
      return (error.details as { field: string }[]).map((entry) => entry.field).sort();
    }
    throw error;
  }
  return [];
}

const VERSION = 'a'.repeat(64);

describe('court DTOs', () => {
  it('normalises a new court', async () => {
    await expect(
      validate(CreateCourtDto, {
        code: ' c-07 ',
        name: '  Sân   7 ',
        description: '   ',
        sortOrder: 7,
      }),
    ).resolves.toEqual({ code: 'C-07', name: 'Sân 7', description: null, sortOrder: 7 });
  });

  it.each([
    [{ code: '', name: 'A', sortOrder: 1 }, ['code']],
    [{ code: 'C 01', name: 'A', sortOrder: 1 }, ['code']],
    [{ code: 'ABCDEFGHIJK', name: 'A', sortOrder: 1 }, ['code']],
    [{ code: '-C1', name: 'A', sortOrder: 1 }, ['code']],
    [{ code: 'C1', name: '   ', sortOrder: 1 }, ['name']],
    [{ code: 'C1', name: 'x'.repeat(51), sortOrder: 1 }, ['name']],
    [{ code: 'C1', name: 'A', sortOrder: -1 }, ['sortOrder']],
    [{ code: 'C1', name: 'A', sortOrder: 32_768 }, ['sortOrder']],
    [{ code: 'C1', name: 'A', sortOrder: 1.5 }, ['sortOrder']],
    // JSON carries numbers: nothing is converted, so "" or false never become 0.
    [{ code: 'C1', name: 'A', sortOrder: '' }, ['sortOrder']],
    [{ code: 'C1', name: 'A', sortOrder: '7' }, ['sortOrder']],
    [{ code: 'C1', name: 'A', sortOrder: false }, ['sortOrder']],
    [{ code: 'C1', name: 'A', sortOrder: true }, ['sortOrder']],
    [{ code: 'C1', name: 'A', sortOrder: null }, ['sortOrder']],
    [{ code: 'C1', name: 'A', sortOrder: 1, description: 'x'.repeat(501) }, ['description']],
    [{ code: 'C1', name: 'A', sortOrder: 1, status: 'INACTIVE' }, ['status']],
    [{ code: 'C1', name: 'A', sortOrder: 1, id: 'x' }, ['id']],
  ])('rejects %j', async (body, fields) => {
    expect(await invalidFields(CreateCourtDto, body)).toEqual(fields);
  });

  it('edits only what is sent; null clears the description but not the name', async () => {
    await expect(validate(UpdateCourtDto, { description: null })).resolves.toEqual({
      description: null,
    });
    expect(await invalidFields(UpdateCourtDto, { name: null })).toEqual(['name']);
    expect(await invalidFields(UpdateCourtDto, { sortOrder: null })).toEqual(['sortOrder']);
    expect(await invalidFields(UpdateCourtDto, { code: 'C9' })).toEqual(['code']);
    expect(await invalidFields(UpdateCourtDto, { expectedUpdatedAt: 'yesterday' })).toEqual([
      'expectedUpdatedAt',
    ]);
  });

  it('reads list filters from the query string', async () => {
    await expect(
      validate(ListCourtsQueryDto, { q: '  ', status: 'ACTIVE', page: '2' }, 'query'),
    ).resolves.toMatchObject({
      q: undefined,
      status: 'ACTIVE',
      page: 2,
    });
    expect(await invalidFields(ListCourtsQueryDto, { status: 'CLOSED' }, 'query')).toEqual([
      'status',
    ]);
  });
});

describe('maintenance DTOs', () => {
  const valid = {
    courtId: '6b3a2f1e-9d4c-4e8b-a1f2-3c4d5e6f7a8b',
    startAt: '2027-01-10T08:00:00+07:00',
    endAt: '2027-01-10T12:00:00+07:00',
    reason: '  Thay   lưới ',
  };

  it('accepts instants with an offset and normalises the reason', async () => {
    await expect(validate(CreateMaintenanceDto, valid)).resolves.toMatchObject({
      reason: 'Thay lưới',
    });
    expect(
      await invalidFields(CreateMaintenanceDto, { ...valid, startAt: '2027-01-10T01:00:00Z' }),
    ).toEqual([]);
  });

  it.each([
    [{ startAt: '2027-01-10T08:00:00' }, ['startAt']], // no offset: server time zone would decide
    [{ startAt: '2027-01-10' }, ['startAt']],
    [{ endAt: 'tomorrow' }, ['endAt']],
    [{ reason: '   ' }, ['reason']],
    [{ reason: 'x'.repeat(256) }, ['reason']],
    [{ courtId: 'C01' }, ['courtId']],
    [{ createdById: '6b3a2f1e-9d4c-4e8b-a1f2-3c4d5e6f7a8b' }, ['createdById']],
  ])('rejects %j', async (change, fields) => {
    expect(await invalidFields(CreateMaintenanceDto, { ...valid, ...change })).toEqual(fields);
  });

  it('checks list filters', async () => {
    expect(await invalidFields(ListMaintenanceQueryDto, { date: '2027-02-29' }, 'query')).toEqual([
      'date',
    ]);
    expect(await invalidFields(ListMaintenanceQueryDto, { state: 'DONE' }, 'query')).toEqual([
      'state',
    ]);
    expect(
      await invalidFields(
        ListMaintenanceQueryDto,
        { date: '2028-02-29', state: 'SCHEDULED' },
        'query',
      ),
    ).toEqual([]);
  });
});

describe('price list DTO', () => {
  it('accepts a list of bands with the loaded version', async () => {
    expect(
      await invalidFields(SaveDayTypePricesDto, {
        expectedVersion: VERSION,
        bands: [{ startMinute: 0, endMinute: 1440, pricePerHour: 100_000 }],
      }),
    ).toEqual([]);
  });

  it.each([
    [
      { expectedVersion: 'old', bands: [{ startMinute: 0, endMinute: 60, pricePerHour: 1000 }] },
      ['expectedVersion'],
    ],
    [{ expectedVersion: VERSION, bands: [] }, ['bands']],
    [
      {
        expectedVersion: VERSION,
        bands: [{ startMinute: '0', endMinute: 60, pricePerHour: 1000 }],
      },
      ['bands.0.startMinute'],
    ],
    [
      { expectedVersion: VERSION, bands: [{ startMinute: 0, endMinute: 60 }] },
      ['bands.0.pricePerHour'],
    ],
    [
      {
        expectedVersion: VERSION,
        bands: [{ startMinute: 0, endMinute: 60, pricePerHour: 1000, dayType: 'HOLIDAY' }],
      },
      ['bands.0.dayType'],
    ],
    [
      {
        expectedVersion: VERSION,
        bands: Array.from({ length: 49 }, () => ({
          startMinute: 0,
          endMinute: 30,
          pricePerHour: 1000,
        })),
      },
      ['bands'],
    ],
  ])('rejects %j', async (body, fields) => {
    expect(await invalidFields(SaveDayTypePricesDto, body)).toEqual(fields);
  });
});

describe('holiday DTOs', () => {
  it('accepts real dates, leap days included', async () => {
    await expect(
      validate(CreateHolidayDto, { date: '2028-02-29', name: ' Ngày  thử ' }),
    ).resolves.toEqual({
      date: '2028-02-29',
      name: 'Ngày thử',
    });
  });

  it.each([
    [{ date: '2027-02-29', name: 'X' }, ['date']],
    [{ date: '2027-04-31', name: 'X' }, ['date']],
    [{ date: '2027-4-30', name: 'X' }, ['date']],
    [{ date: '2027-04-30T00:00:00Z', name: 'X' }, ['date']],
    [{ date: '2027-04-30', name: '  ' }, ['name']],
    [{ date: '2027-04-30', name: 'x'.repeat(101) }, ['name']],
  ])('rejects %j', async (body, fields) => {
    expect(await invalidFields(CreateHolidayDto, body)).toEqual(fields);
  });

  it('renames only, and reads the year filter', async () => {
    expect(await invalidFields(RenameHolidayDto, { name: 'A', date: '2027-01-01' })).toEqual([
      'date',
    ]);
    await expect(validate(HolidayYearQueryDto, { year: '2028' }, 'query')).resolves.toEqual({
      year: 2028,
    });
    expect(await invalidFields(HolidayYearQueryDto, { year: '1999' }, 'query')).toEqual(['year']);
  });
});

describe('quote DTO', () => {
  it('accepts half hours and 24:00 as an end', async () => {
    expect(
      await invalidFields(QuoteRequestDto, {
        date: '2027-01-06',
        startTime: '15:30',
        endTime: '16:30',
      }),
    ).toEqual([]);
    expect(
      await invalidFields(QuoteRequestDto, {
        date: '2027-01-06',
        startTime: '23:00',
        endTime: '24:00',
      }),
    ).toEqual([]);
  });

  it.each([
    [{ startTime: '15:15' }, ['startTime']],
    [{ startTime: '7:30' }, ['startTime']],
    [{ endTime: '24:30' }, ['endTime']],
    [{ date: '2027-02-29' }, ['date']],
    [{ totalAmount: 1000 }, ['totalAmount']],
    [{ dayType: 'HOLIDAY' }, ['dayType']],
    [{ depositPercent: 0 }, ['depositPercent']],
  ])('rejects %j', async (change, fields) => {
    expect(
      await invalidFields(QuoteRequestDto, {
        date: '2027-01-06',
        startTime: '15:30',
        endTime: '16:30',
        ...change,
      }),
    ).toEqual(fields);
  });
});
