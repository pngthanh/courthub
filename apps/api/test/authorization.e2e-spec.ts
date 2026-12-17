import { Controller, Get } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import type { AuthenticatedUser } from '../src/common/auth/authenticated-user';
import { CurrentUser } from '../src/common/auth/current-user.decorator';
import { Public } from '../src/common/auth/public.decorator';
import { Roles } from '../src/common/auth/roles.decorator';
import { ErrorCode } from '../src/common/errors/error-code';
import { AppConfigService } from '../src/config/app-config.service';
import { Role } from '../src/generated/prisma/enums';
import { JWT_AUDIENCE, JWT_ISSUER } from '../src/modules/auth/auth.constants';
import {
  type AuthTestApp,
  clientIp,
  createAuthTestApp,
  createUser,
  login,
  uniqueAccount,
} from './support/auth-test-app';

/**
 * Stand-ins for the admin endpoints of M4 and later, registered only in this test. They carry the
 * same decorators the real ones will, so T-AUTHZ-01 checks the guards now.
 */
@Controller('admin/test-probe')
class AdminProbeController {
  @Get('staff-area')
  @Roles(Role.STAFF, Role.ADMIN)
  staffArea(@CurrentUser() user: AuthenticatedUser): { role: Role } {
    return { role: user.role };
  }

  @Get('admin-only')
  @Roles(Role.ADMIN)
  adminOnly(): { ok: true } {
    return { ok: true };
  }

  @Get('public')
  @Public()
  publicEndpoint(): { ok: true } {
    return { ok: true };
  }

  @Get('signed-in')
  signedIn(@CurrentUser() user: AuthenticatedUser): { id: string } {
    return { id: user.id };
  }
}

let t: AuthTestApp;
const tokens: Partial<Record<Role, string>> = {};

beforeAll(async () => {
  t = await createAuthTestApp({ controllers: [AdminProbeController] });
  for (const role of [Role.CUSTOMER, Role.STAFF, Role.ADMIN]) {
    tokens[role] = (await login(t, await createUser(t.prisma, { role }))).accessToken;
  }
});

afterAll(async () => {
  await t.close();
});

function get(path: string, role?: Role) {
  const call = request(t.app.getHttpServer()).get(`/api/v1${path}`);
  return role === undefined ? call : call.set('Authorization', `Bearer ${tokens[role] ?? ''}`);
}

function code(response: request.Response): unknown {
  return (response.body as { code?: unknown }).code;
}

describe('role-based access (T-AUTHZ-01)', () => {
  it.each([
    ['/admin/test-probe/staff-area', undefined, 401],
    ['/admin/test-probe/staff-area', Role.CUSTOMER, 403],
    ['/admin/test-probe/staff-area', Role.STAFF, 200],
    ['/admin/test-probe/staff-area', Role.ADMIN, 200],
    ['/admin/test-probe/admin-only', undefined, 401],
    ['/admin/test-probe/admin-only', Role.CUSTOMER, 403],
    ['/admin/test-probe/admin-only', Role.STAFF, 403],
    ['/admin/test-probe/admin-only', Role.ADMIN, 200],
  ] as const)('GET %s as %s answers %i', async (path, role, status) => {
    const response = await get(path, role).expect(status);
    if (status === 401) {
      expect(code(response)).toBe(ErrorCode.Unauthorized);
    }
    if (status === 403) {
      expect(response.body).toMatchObject({
        code: ErrorCode.Forbidden,
        message: 'You do not have permission to perform this action',
      });
    }
  });

  it('uses the role stored in the database, not anything the client says', async () => {
    const response = await get('/admin/test-probe/staff-area', Role.STAFF)
      .set('X-Role', Role.ADMIN)
      .expect(200);
    expect(response.body).toEqual({ role: Role.STAFF });
  });

  it('keeps @Public() routes open and protects every other route by default', async () => {
    await get('/admin/test-probe/public').expect(200);
    await get('/admin/test-probe/signed-in').expect(401);
    await get('/admin/test-probe/signed-in', Role.CUSTOMER).expect(200);
  });
});

describe('access token checks', () => {
  /** Signs like AccessTokenService; `options` replaces the lifetime, issuer or audience. */
  async function signWith(
    secret: string,
    claims: object,
    options: object = { expiresIn: 900 },
  ): Promise<string> {
    return new JwtService({ secret }).signAsync(claims, {
      algorithm: 'HS256',
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      ...options,
    });
  }

  async function userClaims(): Promise<{ sub: string; ver: number }> {
    const user = await createUser(t.prisma);
    return { sub: user.id, ver: 0 };
  }

  function secret(): string {
    return t.app.get(AppConfigService).jwtAccessSecret;
  }

  it.each([
    ['no header', undefined],
    ['another scheme', 'Basic dXNlcjpwYXNz'],
    ['a bearer value that is not a JWT', 'Bearer not-a-jwt'],
  ])('answers 401 UNAUTHORIZED for %s, with WWW-Authenticate', async (_label, header) => {
    const call = request(t.app.getHttpServer()).get('/api/v1/me');
    const response = await (header === undefined ? call : call.set('Authorization', header)).expect(
      401,
    );
    expect(response.body).toMatchObject({
      code: ErrorCode.Unauthorized,
      message: 'Authentication is required',
    });
    expect(response.headers['www-authenticate']).toBe('Bearer realm="courthub"');
  });

  it('rejects expired tokens, foreign signatures, other audiences and alg=none', async () => {
    const claims = await userClaims();
    const now = Math.floor(Date.now() / 1000);
    const expired = await signWith(secret(), { ...claims, iat: now - 1000, exp: now - 10 }, {});
    const foreign = await signWith('another-secret-with-at-least-32-characters', claims);
    const otherAudience = await signWith(secret(), claims, {
      expiresIn: 900,
      audience: 'someone-else',
    });
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ ...claims, iss: JWT_ISSUER, aud: JWT_AUDIENCE }),
    ).toString('base64url');
    const unsigned = `${header}.${payload}.`;
    const badClaims = await signWith(secret(), { sub: 'not-a-uuid', ver: 0 });

    for (const token of [expired, foreign, otherAudience, unsigned, badClaims]) {
      const response = await request(t.app.getHttpServer())
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
      expect(code(response)).toBe(ErrorCode.Unauthorized);
    }
  });

  it('accepts a correctly signed token and rejects it once the account is deleted', async () => {
    const claims = await userClaims();
    const token = await signWith(secret(), claims);
    await request(t.app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await t.prisma.user.delete({ where: { id: claims.sub } });
    const response = await request(t.app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
    expect(response.body).toMatchObject({ message: 'The account of this token no longer exists' });
  });
});

describe('/me (API-06, API-07)', () => {
  it('returns the profile of the signed-in user without internal fields', async () => {
    const user = await createUser(t.prisma, { role: Role.STAFF });
    const session = await login(t, user);
    const response = await request(t.app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .expect(200);
    expect(response.body).toEqual({
      id: user.id,
      email: user.email,
      fullName: 'Test STAFF',
      phone: user.phone,
      role: Role.STAFF,
      createdAt: expect.any(String) as string,
    });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('updates the name and phone, normalised, and refuses fields that cannot change here', async () => {
    const user = await createUser(t.prisma);
    const { accessToken } = await login(t, user);
    const patch = (body: object) =>
      request(t.app.getHttpServer())
        .patch('/api/v1/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(body);

    const newPhone = uniqueAccount().phone;
    const updated = await patch({ fullName: '  Lê   Văn  Cường ', phone: newPhone }).expect(200);
    expect(updated.body).toMatchObject({
      fullName: 'Lê Văn Cường',
      phone: newPhone,
      role: Role.CUSTOMER,
    });

    for (const forbidden of [
      { role: Role.ADMIN },
      { email: 'x@example.com' },
      { status: 'LOCKED' },
    ]) {
      const response = await patch(forbidden).expect(400);
      expect(code(response)).toBe(ErrorCode.ValidationError);
    }
    const stored = await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored).toMatchObject({ role: Role.CUSTOMER, email: user.email, status: 'ACTIVE' });

    // An empty body changes nothing.
    await patch({}).expect(200);
  });

  it('answers 409 PHONE_TAKEN for a phone number of another account', async () => {
    const other = await createUser(t.prisma);
    const user = await createUser(t.prisma);
    const { accessToken } = await login(t, user);
    const response = await request(t.app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ phone: other.phone })
      .expect(409);
    expect(response.body).toMatchObject({
      code: ErrorCode.PhoneTaken,
      details: { fields: ['phone'] },
    });

    // Keeping one's own number is not a conflict.
    await request(t.app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ phone: user.phone })
      .expect(200);
  });
});

describe('Swagger documentation of authentication', () => {
  interface OpenApiExample {
    value: {
      statusCode: number;
      code: string;
      message: string;
      requestId: string;
      timestamp: string;
    };
  }
  interface OpenApiResponse {
    content?: Record<string, { examples?: Record<string, OpenApiExample> }>;
  }
  interface OpenApiDocument {
    paths: Record<string, Record<string, { responses: Record<string, OpenApiResponse> }>>;
    components: { securitySchemes: Record<string, object> };
  }

  let document: OpenApiDocument;

  beforeAll(async () => {
    document = (await request(t.app.getHttpServer()).get('/api/docs-json').expect(200))
      .body as OpenApiDocument;
  });

  it('declares the bearer and cookie security schemes', () => {
    expect(document.components.securitySchemes).toMatchObject({
      'access-token': { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'refresh-token': { type: 'apiKey', in: 'cookie', name: 'courthub_refresh' },
    });
  });

  it.each([
    ['/api/v1/auth/register', 'post', ['201', '400', '403', '409', '429', '503']],
    ['/api/v1/auth/login', 'post', ['200', '400', '401', '403', '429', '503']],
    ['/api/v1/auth/refresh', 'post', ['200', '401', '403', '429', '503']],
    ['/api/v1/auth/logout', 'post', ['204', '403', '429', '503']],
    ['/api/v1/me', 'get', ['200', '401', '403']],
    ['/api/v1/me', 'patch', ['200', '400', '401', '403', '409']],
    ['/api/v1/me/password', 'patch', ['200', '400', '401', '403', '409', '422', '429', '503']],
  ])('%s %s documents statuses %j', (path, method, statuses) => {
    const operation = document.paths[path]?.[method];
    expect(operation).toBeDefined();
    expect(Object.keys(operation?.responses ?? {}).sort()).toEqual([...statuses].sort());
  });

  it('gives every documented error example the real response format and a known code', () => {
    const knownCodes = new Set<string>(Object.values(ErrorCode));
    let examples = 0;
    for (const [path, operations] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(operations)) {
        for (const [status, response] of Object.entries(operation.responses)) {
          for (const example of Object.values(
            response.content?.['application/json']?.examples ?? {},
          )) {
            examples += 1;
            const where = `${method.toUpperCase()} ${path} ${status}`;
            expect({ where, statusCode: example.value.statusCode }).toEqual({
              where,
              statusCode: Number(status),
            });
            expect({ where, known: knownCodes.has(example.value.code) }).toEqual({
              where,
              known: true,
            });
            expect(Object.keys(example.value)).toEqual(
              expect.arrayContaining(['statusCode', 'code', 'message', 'requestId', 'timestamp']),
            );
          }
        }
      }
    }
    expect(examples).toBeGreaterThan(20);
  });

  it('documents exactly what the API answers for a wrong password', async () => {
    const example =
      document.paths['/api/v1/auth/login']?.post?.responses['401']?.content?.['application/json']
        ?.examples;
    const documented = Object.values(example ?? {}).map((entry) => entry.value);

    const actual = await request(t.app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', t.origin)
      .set('X-Forwarded-For', clientIp())
      .send({ email: 'nobody@example.com', password: 'Wrong-pass-1' })
      .expect(401);
    const { statusCode, code: errorCode, message } = actual.body as Record<string, unknown>;
    expect(documented).toContainEqual(
      expect.objectContaining({ statusCode, code: errorCode, message }),
    );
  });
});
