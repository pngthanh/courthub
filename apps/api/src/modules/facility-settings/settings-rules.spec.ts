import { DayType } from '../../generated/prisma/enums';
import {
  formatMinute,
  relationErrors,
  type SettingsValues,
  uncoveredDayTypes,
} from './settings-rules';

const base: SettingsValues = {
  name: 'CourtHub',
  address: 'Cần Thơ',
  phone: '0292 3888 999',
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
};

describe('formatMinute', () => {
  it.each([
    [0, '00:00'],
    [300, '05:00'],
    [1410, '23:30'],
    [1440, '24:00'],
  ])('%i -> %s', (minute, text) => {
    expect(formatMinute(minute)).toBe(text);
  });
});

describe('relationErrors (BR-33 between fields)', () => {
  it('accepts the demo settings and a full day 00:00-24:00', () => {
    expect(relationErrors(base)).toEqual([]);
    expect(relationErrors({ ...base, openMinute: 0, closeMinute: 1440 })).toEqual([]);
  });

  it('requires closing after opening', () => {
    expect(relationErrors({ ...base, openMinute: 600, closeMinute: 600 })).toEqual([
      { field: 'closeMinute', messages: ['closeMinute must be after openMinute'] },
    ]);
    expect(relationErrors({ ...base, openMinute: 900, closeMinute: 600 })[0]?.field).toBe(
      'closeMinute',
    );
  });

  it('requires the opening hours to fit the shortest booking', () => {
    expect(
      relationErrors({ ...base, openMinute: 600, closeMinute: 630, minDurationMinutes: 60 }),
    ).toEqual([
      {
        field: 'closeMinute',
        messages: ['opening hours must be at least as long as minDurationMinutes'],
      },
    ]);
    expect(
      relationErrors({ ...base, openMinute: 600, closeMinute: 660, minDurationMinutes: 60 }),
    ).toEqual([]);
  });

  it('requires min duration <= max duration, equal allowed', () => {
    expect(relationErrors({ ...base, minDurationMinutes: 120, maxDurationMinutes: 90 })).toEqual([
      {
        field: 'maxDurationMinutes',
        messages: ['maxDurationMinutes must not be less than minDurationMinutes'],
      },
    ]);
    expect(relationErrors({ ...base, minDurationMinutes: 90, maxDurationMinutes: 90 })).toEqual([]);
  });
});

describe('uncoveredDayTypes (BR-34 price coverage)', () => {
  const fullDay = Object.values(DayType).flatMap((dayType) => [
    { dayType, startMinute: 0, endMinute: 960 },
    { dayType, startMinute: 960, endMinute: 1440 },
  ]);

  it('finds nothing missing when adjacent bands cover the hours', () => {
    expect(uncoveredDayTypes(fullDay, 0, 1440)).toEqual([]);
    expect(uncoveredDayTypes(fullDay, 300, 1380)).toEqual([]);
  });

  it('reports a day type with a gap inside the hours', () => {
    const bands = fullDay.filter(
      (band) => !(band.dayType === DayType.HOLIDAY && band.startMinute === 960),
    );
    expect(uncoveredDayTypes(bands, 300, 1380)).toEqual([DayType.HOLIDAY]);
    // The same gap is outside 05:00-16:00, so those hours are covered.
    expect(uncoveredDayTypes(bands, 300, 960)).toEqual([]);
  });

  it('reports a day type without any band, and a gap at the start', () => {
    const bands = [
      { dayType: DayType.WEEKDAY, startMinute: 360, endMinute: 1440 },
      { dayType: DayType.WEEKEND, startMinute: 0, endMinute: 1440 },
    ];
    expect(uncoveredDayTypes(bands, 300, 1380)).toEqual([DayType.WEEKDAY, DayType.HOLIDAY]);
    expect(uncoveredDayTypes(bands, 360, 1380)).toEqual([DayType.HOLIDAY]);
  });

  it('reports a band that ends before closing time', () => {
    const bands = Object.values(DayType).map((dayType) => ({
      dayType,
      startMinute: 300,
      endMinute: 1380,
    }));
    expect(uncoveredDayTypes(bands, 300, 1380)).toEqual([]);
    expect(uncoveredDayTypes(bands, 300, 1410)).toEqual(Object.values(DayType));
  });

  it('does not depend on the order of the bands', () => {
    expect(uncoveredDayTypes([...fullDay].reverse(), 0, 1440)).toEqual([]);
  });
});
