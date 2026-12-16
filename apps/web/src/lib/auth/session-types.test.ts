import { ResponseFormatError } from '@/lib/api/response-format';
import { parseAuthSession, parseSessionUser } from './session-types';

const user = {
  id: 'u1',
  email: 'an@example.com',
  fullName: 'An',
  phone: '0912345678',
  role: 'CUSTOMER',
  createdAt: '2027-01-01T08:00:00.000Z',
};

describe('parseAuthSession', () => {
  it('returns the session with only the known user fields', () => {
    expect(
      parseAuthSession({
        accessToken: 'a.b.c',
        tokenType: 'Bearer',
        expiresIn: 900,
        user: { ...user, passwordHash: 'leaked?' },
      }),
    ).toEqual({ accessToken: 'a.b.c', expiresIn: 900, user });
  });

  it.each([
    ['no token', { tokenType: 'Bearer', expiresIn: 900, user }],
    ['another token type', { accessToken: 'x', tokenType: 'Basic', expiresIn: 900, user }],
    ['no expiry', { accessToken: 'x', tokenType: 'Bearer', user }],
    ['no user', { accessToken: 'x', tokenType: 'Bearer', expiresIn: 900 }],
  ])('rejects a body with %s', (_label, body) => {
    expect(() => parseAuthSession(body)).toThrow(ResponseFormatError);
  });
});

describe('parseSessionUser', () => {
  it.each([
    ['an unknown role', { ...user, role: 'ROOT' }],
    ['a bad timestamp', { ...user, createdAt: 'yesterday' }],
    ['an empty email', { ...user, email: '' }],
  ])('rejects %s', (_label, value) => {
    expect(() => parseSessionUser(value)).toThrow(ResponseFormatError);
  });
});
