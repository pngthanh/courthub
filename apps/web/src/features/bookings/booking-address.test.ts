import { bookingAddressHref, MAX_SEARCH_LENGTH, readBookingAddress } from './booking-address';

const TODAY = '2027-01-05';
const COURT = '2b2b2b2b-2b2b-4b2b-8b2b-2b2b2b2b2b2b';

function read(search: string) {
  return readBookingAddress(new URLSearchParams(search), TODAY);
}

describe('booking address', () => {
  it('reads everything the page keeps, and writes it back the same', () => {
    const search = `date=2027-01-06&start=930&end=990&court=${COURT}&page=2&q=m%C3%A1i&step=confirm`;
    const address = read(search);
    expect(address).toEqual({
      choice: { date: '2027-01-06', start: '930', end: '990', court: COURT },
      page: 2,
      q: 'mái',
      confirm: true,
    });
    expect(bookingAddressHref(address)).toBe(`/booking?${search}`);
  });

  it('keeps M6 links working and leaves defaults out of the address', () => {
    const address = read('date=2027-01-06&start=930&end=990');
    expect(address.page).toBe(1);
    expect(address.q).toBe('');
    expect(address.confirm).toBe(false);
    expect(bookingAddressHref(address)).toBe('/booking?date=2027-01-06&start=930&end=990');
  });

  it('starts on the Vietnam date of the server and drops malformed values', () => {
    expect(read('').choice.date).toBe(TODAY);
    for (const page of ['0', '-1', '1.5', 'x', '100001']) {
      expect(read(`page=${page}`).page).toBe(1);
    }
    expect(read('step=yes').confirm).toBe(false);
    expect(read(`q=${'a'.repeat(80)}`).q).toHaveLength(MAX_SEARCH_LENGTH);
    expect(read('q=%20%20s%C3%A2n%20').q).toBe('sân');
  });
});
