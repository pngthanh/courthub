import { COURT_A } from '@/test-support/m6-fixtures';
import { bookingAddressHref } from './booking-address';
import { readBookingChoice } from './booking-choice';

describe('booking link compatibility', () => {
  it('reads a choice from the address and writes it back', () => {
    const search = new URLSearchParams(
      `date=2027-01-06&start=930&end=990&court=${COURT_A.id.toUpperCase()}`,
    );
    const choice = readBookingChoice(search, '2027-01-05');
    expect(choice).toEqual({ date: '2027-01-06', start: '930', end: '990', court: COURT_A.id });
    expect(bookingAddressHref({ choice, q: '', page: 1, confirm: false })).toBe(
      `/booking?date=2027-01-06&start=930&end=990&court=${COURT_A.id}`,
    );
  });

  it('keeps midnight as the end of the selected day', () => {
    const choice = { date: '2027-01-06', start: '1320', end: '1440', court: COURT_A.id };
    const href = bookingAddressHref({ choice, q: '', page: 1, confirm: false });
    expect(readBookingChoice(new URL(href, 'http://localhost').searchParams, '2027-01-05')).toEqual(
      choice,
    );
  });

  it.each([
    ['a date that does not exist', 'date=2027-02-30'],
    ['times off the grid', 'start=935&end=abc'],
    ['times past the end of the day', 'start=1470&end=99999'],
    ['a court that is not a UUID', 'court=C01'],
  ])('drops %s', (_label, query) => {
    expect(readBookingChoice(new URLSearchParams(query), '2027-01-05')).toEqual({
      date: '2027-01-05',
      start: '',
      end: '',
      court: '',
    });
  });
});
