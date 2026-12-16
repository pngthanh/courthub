import { JwtService } from '@nestjs/jwt';
import { AccessTokenService } from './access-token.service';
import { JWT_AUDIENCE, JWT_ISSUER } from './auth.constants';

const SECRET = 'unit-test-secret-0123456789abcdefghijklmnop';
const USER_ID = '6f1c2a7e-0d6b-4c55-9a64-0b1f3f0a2b11';

function decodePayload(token: string): Record<string, unknown> {
  const [, payload = ''] = token.split('.');
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
}

describe('AccessTokenService', () => {
  const jwt = new JwtService({ secret: SECRET });
  const service = new AccessTokenService(jwt);

  it('signs HS256 tokens with sub, ver, issuer, audience and a 15-minute lifetime only', async () => {
    const token = await service.sign({ sub: USER_ID, ver: 2 });
    const [header = ''] = token.split('.');
    expect(JSON.parse(Buffer.from(header, 'base64url').toString('utf8'))).toEqual({
      alg: 'HS256',
      typ: 'JWT',
    });
    const payload = decodePayload(token);
    expect(Object.keys(payload).sort()).toEqual(['aud', 'exp', 'iat', 'iss', 'sub', 'ver']);
    expect(payload).toMatchObject({ sub: USER_ID, ver: 2, iss: JWT_ISSUER, aud: JWT_AUDIENCE });
    expect((payload.exp as number) - (payload.iat as number)).toBe(900);
  });

  it('verifies its own tokens', async () => {
    const token = await service.sign({ sub: USER_ID, ver: 0 });
    await expect(service.verify(token)).resolves.toEqual({ sub: USER_ID, ver: 0 });
  });

  it('returns undefined for an expired token', async () => {
    const now = Math.floor(Date.now() / 1000);
    const expired = await jwt.signAsync(
      { sub: USER_ID, ver: 0, iat: now - 1000, exp: now - 1 },
      { issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
    );
    await expect(service.verify(expired)).resolves.toBeUndefined();
  });

  it.each([
    ['another secret', { secret: 'another-secret-0123456789abcdefghijklmnop' }],
    ['another issuer', { issuer: 'someone-else' }],
    ['another audience', { audience: 'someone-else' }],
    ['another algorithm', { algorithm: 'HS512' as const }],
  ])('returns undefined for a token with %s', async (_label, options) => {
    const token = await jwt.signAsync(
      { sub: USER_ID, ver: 0 },
      { issuer: JWT_ISSUER, audience: JWT_AUDIENCE, expiresIn: 900, ...options },
    );
    await expect(service.verify(token)).resolves.toBeUndefined();
  });

  it('returns undefined for an unsigned (alg=none) token', async () => {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
      sub: USER_ID,
      ver: 0,
      iss: JWT_ISSUER,
      aud: JWT_AUDIENCE,
      exp: Math.floor(Date.now() / 1000) + 900,
    })}.`;
    await expect(service.verify(unsigned)).resolves.toBeUndefined();
  });

  it.each([
    ['a sub that is not a uuid', { sub: 'admin', ver: 0 }],
    ['a missing version', { sub: USER_ID }],
    ['a negative version', { sub: USER_ID, ver: -1 }],
    ['a fractional version', { sub: USER_ID, ver: 1.5 }],
    ['a version as text', { sub: USER_ID, ver: '1' }],
  ])('returns undefined for well-signed claims with %s', async (_label, claims) => {
    const token = await jwt.signAsync(claims, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: 900,
    });
    await expect(service.verify(token)).resolves.toBeUndefined();
  });

  it('returns undefined for garbage', async () => {
    await expect(service.verify('a.b.c')).resolves.toBeUndefined();
  });
});
