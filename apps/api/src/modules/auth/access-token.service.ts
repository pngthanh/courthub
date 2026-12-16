import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ACCESS_TOKEN_TTL_SECONDS, JWT_AUDIENCE, JWT_ISSUER } from './auth.constants';

/** What an access token says: who (`sub`) and which token_version it was issued for (`ver`). */
export interface AccessTokenClaims {
  sub: string;
  ver: number;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isAccessTokenClaims(value: unknown): value is AccessTokenClaims {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { sub, ver } = value as Record<string, unknown>;
  return (
    typeof sub === 'string' &&
    UUID_PATTERN.test(sub) &&
    typeof ver === 'number' &&
    Number.isSafeInteger(ver) &&
    ver >= 0
  );
}

/**
 * Signs and checks access tokens: JWT, HS256, valid 15 minutes.
 *
 * The token deliberately carries no role or email. JwtAuthGuard reads the user from the database
 * on every request (section 12 of the design), so a role change or a lock applies to the very next
 * request instead of when the token expires.
 */
@Injectable()
export class AccessTokenService {
  constructor(private readonly jwt: JwtService) {}

  sign(claims: AccessTokenClaims): Promise<string> {
    return this.jwt.signAsync(
      { sub: claims.sub, ver: claims.ver },
      {
        algorithm: 'HS256',
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      },
    );
  }

  /**
   * Returns the claims of a valid token, or undefined for anything else: bad signature, expired,
   * another issuer or audience, another algorithm (including `none`), or unexpected claims.
   * The reason is not reported to the client.
   */
  async verify(token: string): Promise<AccessTokenClaims | undefined> {
    try {
      const payload = await this.jwt.verifyAsync<object>(token, {
        algorithms: ['HS256'],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      });
      return isAccessTokenClaims(payload) ? { sub: payload.sub, ver: payload.ver } : undefined;
    } catch {
      return undefined;
    }
  }
}
