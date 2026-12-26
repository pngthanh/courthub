import {
  endsTooFarAhead,
  maintenanceStateAt,
  maintenanceWindowErrors,
  normalizeCourtCode,
  normalizeOptionalText,
  rangesOverlap,
} from './court-rules';

const at = (iso: string) => new Date(iso);

describe('court fields', () => {
  it('normalises codes to upper case without spaces', () => {
    expect(normalizeCourtCode({ value: ' c-07 ' })).toBe('C-07');
    expect(normalizeCourtCode({ value: 7 })).toBe(7);
  });

  it('turns a blank description into null', () => {
    expect(normalizeOptionalText({ value: '   ' })).toBeNull();
    expect(normalizeOptionalText({ value: ' Sàn gỗ ' })).toBe('Sàn gỗ');
    expect(normalizeOptionalText({ value: null })).toBeNull();
  });
});

describe('maintenanceWindowErrors', () => {
  it('accepts a window on the grid, also across midnight', () => {
    expect(maintenanceWindowErrors(at('2027-01-10T15:00:00Z'), at('2027-01-11T02:00:00Z'))).toEqual(
      [],
    );
  });

  it('names the field of each problem', () => {
    expect(
      maintenanceWindowErrors(at('2027-01-10T15:10:00Z'), at('2027-01-10T16:00:00.500Z')).map(
        (e) => e.field,
      ),
    ).toEqual(['startAt', 'endAt']);
    expect(
      maintenanceWindowErrors(at('2027-01-10T16:00:00Z'), at('2027-01-10T16:00:00Z'))[0]?.messages,
    ).toEqual(['endAt must be after startAt']);
    expect(
      maintenanceWindowErrors(at('2027-01-01T00:00:00Z'), at('2027-02-01T00:30:00Z'))[0]
        ?.messages[0],
    ).toMatch(/31 days/);
    // Exactly 31 days is allowed.
    expect(maintenanceWindowErrors(at('2027-01-01T00:00:00Z'), at('2027-02-01T00:00:00Z'))).toEqual(
      [],
    );
  });

  it('limits how far ahead a window may end', () => {
    const now = at('2027-01-01T00:00:00Z');
    expect(endsTooFarAhead(at('2028-01-02T00:00:00Z'), now)).toBe(false);
    expect(endsTooFarAhead(at('2028-01-02T00:30:00Z'), now)).toBe(true);
  });
});

describe('maintenanceStateAt', () => {
  const window = {
    startAt: at('2027-01-10T01:00:00Z'),
    endAt: at('2027-01-10T03:00:00Z'),
    cancelledAt: null,
  };

  it.each([
    ['2027-01-10T00:59:59Z', 'SCHEDULED'],
    ['2027-01-10T01:00:00Z', 'IN_PROGRESS'],
    ['2027-01-10T02:59:59Z', 'IN_PROGRESS'],
    ['2027-01-10T03:00:00Z', 'COMPLETED'],
  ])('at %s it is %s', (now, state) => {
    expect(maintenanceStateAt(window, at(now))).toBe(state);
  });

  it('is CANCELLED once cancelled, whatever the time', () => {
    expect(
      maintenanceStateAt(
        { ...window, cancelledAt: at('2027-01-09T00:00:00Z') },
        at('2027-01-10T02:00:00Z'),
      ),
    ).toBe('CANCELLED');
  });
});

describe('rangesOverlap ([start, end))', () => {
  const a = [at('2027-01-10T01:00:00Z'), at('2027-01-10T03:00:00Z')] as const;
  it.each([
    ['identical', '01:00', '03:00', true],
    ['partial at the start', '00:00', '01:30', true],
    ['partial at the end', '02:30', '04:00', true],
    ['containing', '00:00', '04:00', true],
    ['inside', '01:30', '02:00', true],
    ['adjacent before', '00:00', '01:00', false],
    ['adjacent after', '03:00', '04:00', false],
    ['apart', '05:00', '06:00', false],
  ])('%s', (_label, from, to, expected) => {
    expect(
      rangesOverlap(a[0], a[1], at(`2027-01-10T${from}:00Z`), at(`2027-01-10T${to}:00Z`)),
    ).toBe(expected);
  });
});
