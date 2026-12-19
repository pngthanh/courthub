import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/bootstrap/configure-app';
import { AppConfigService } from '../../src/config/app-config.service';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { Role, UserStatus } from '../../src/generated/prisma/enums';
import { REFRESH_COOKIE_NAME } from '../../src/modules/auth/auth.constants';
import { PasswordHasher } from '../../src/modules/auth/password-hasher';
import { PrismaService } from '../../src/prisma/prisma.service';
import { createMigratedSchema, type MigratedSchema } from './migrated-schema';

/**
 * The real application (AppModule, global guards, filter, pipe, helmet) running on a freshly
 * migrated run schema of the test database, for the authentication e2e tests.
 *
 * Rate limits count per client IP. The API trusts X-Forwarded-For from loopback (TRUST_PROXY
 * default) and Supertest connects from 127.0.0.1, so each test sends its own fake IP with
 * `clientIp()` and never hits a limit meant for another test.
 */
export interface AuthTestApp {
  app: NestExpressApplication;
  /** Client of the run schema, the same one the application uses. */
  prisma: PrismaClient;
  /** First entry of APP_ORIGINS: what the browser sends from the web app. */
  origin: string;
  /**
   * A separate connection to the run schema, for tests that hold row locks in their own
   * transaction while requests wait for them. The caller closes it with `end()`.
   */
  connect: () => Promise<Client>;
  close: () => Promise<void>;
}

export async function createAuthTestApp(
  options: { controllers?: Type[] } = {},
): Promise<AuthTestApp> {
  const schema: MigratedSchema = await createMigratedSchema();
  const prisma = schema.createPrismaClient();
  try {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: options.controllers ?? [],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    const app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    const origin = app.get(AppConfigService).appOrigins[0];
    if (origin === undefined) {
      throw new Error('APP_ORIGINS must contain at least one origin');
    }
    return {
      app,
      prisma,
      origin,
      connect: () => schema.connect(),
      close: async () => {
        await app.close();
        await prisma.$disconnect();
        await schema.dispose();
      },
    };
  } catch (error) {
    await prisma.$disconnect();
    await schema.dispose();
    throw error;
  }
}

let lastIp = 0;

/** A new documentation-range IP address (RFC 5737) for X-Forwarded-For. */
export function clientIp(): string {
  lastIp += 1;
  return `198.51.${Math.floor(lastIp / 250) % 250}.${(lastIp % 250) + 1}`;
}

let lastAccount = 0;

/** Unique email and phone for a new test account. */
export function uniqueAccount(prefix = 'user'): { email: string; phone: string } {
  lastAccount += 1;
  const serial = `${Date.now() % 100_000}${String(lastAccount).padStart(3, '0')}`.slice(-8);
  return { email: `${prefix}.${serial}@example.com`, phone: `09${serial.padStart(8, '0')}` };
}

export const TEST_PASSWORD = 'CauLong2027';

const hasher = new PasswordHasher();
const hashCache = new Map<string, Promise<string>>();

export interface TestUser {
  id: string;
  email: string;
  phone: string;
  password: string;
  role: Role;
}

/** Inserts an account directly, as the seed or an admin (M4) would. */
export async function createUser(
  prisma: PrismaClient,
  options: { role?: Role; status?: UserStatus; password?: string; passwordHash?: string } = {},
): Promise<TestUser> {
  const password = options.password ?? TEST_PASSWORD;
  const role = options.role ?? Role.CUSTOMER;
  if (!hashCache.has(password)) {
    hashCache.set(password, hasher.hash(password));
  }
  const passwordHash = options.passwordHash ?? (await hashCache.get(password));
  if (passwordHash === undefined) {
    throw new Error('missing hash');
  }
  const account = uniqueAccount(role.toLowerCase());
  const user = await prisma.user.create({
    data: {
      ...account,
      passwordHash,
      fullName: `Test ${role}`,
      role,
      status: options.status ?? UserStatus.ACTIVE,
    },
    select: { id: true },
  });
  return { id: user.id, ...account, password, role };
}

export interface RefreshCookie {
  value: string;
  /** Lower-cased attribute names and values, e.g. { httponly: '', path: '/api/v1/auth' }. */
  attributes: Record<string, string>;
}

/** The refresh cookie set by a response, or undefined when the response sets none. */
export function refreshCookieOf(response: request.Response): RefreshCookie | undefined {
  const header: unknown = response.headers['set-cookie'];
  const lines = Array.isArray(header) ? (header as string[]) : [];
  const line = lines.find((entry) => entry.startsWith(`${REFRESH_COOKIE_NAME}=`));
  if (line === undefined) {
    return undefined;
  }
  const [pair = '', ...attributeParts] = line.split(';');
  const attributes = Object.fromEntries(
    attributeParts.map((part) => {
      const [name = '', ...value] = part.trim().split('=');
      return [name.toLowerCase(), value.join('=')];
    }),
  );
  return { value: pair.slice(REFRESH_COOKIE_NAME.length + 1), attributes };
}

export function cookieHeader(token: string): string {
  return `${REFRESH_COOKIE_NAME}=${token}`;
}

export interface SignedIn {
  accessToken: string;
  refreshToken: string;
  userId: string;
}

/** POST /auth/<path> as the web app sends it: allowed Origin and a client IP. */
export function authPost(
  t: AuthTestApp,
  path: 'register' | 'login' | 'refresh' | 'logout',
  ip = clientIp(),
): request.Test {
  return request(t.app.getHttpServer())
    .post(`/api/v1/auth/${path}`)
    .set('Origin', t.origin)
    .set('X-Forwarded-For', ip);
}

function signedInFrom(response: request.Response): SignedIn {
  const body = response.body as { accessToken: string; user: { id: string } };
  const cookie = refreshCookieOf(response);
  if (cookie === undefined) {
    throw new Error(`Expected a refresh cookie, got status ${response.status}`);
  }
  return { accessToken: body.accessToken, refreshToken: cookie.value, userId: body.user.id };
}

export async function login(t: AuthTestApp, user: { email: string; password: string }) {
  const response = await authPost(t, 'login')
    .send({ email: user.email, password: user.password })
    .expect(200);
  return signedInFrom(response);
}

export async function refresh(t: AuthTestApp, refreshToken: string) {
  const response = await authPost(t, 'refresh')
    .set('Cookie', cookieHeader(refreshToken))
    .expect(200);
  return signedInFrom(response);
}

export { signedInFrom };
