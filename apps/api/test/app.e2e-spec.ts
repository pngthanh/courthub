import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap/configure-app';
import { AppConfigService } from '../src/config/app-config.service';
import { LogLevel } from '../src/config/env.validation';
import { HealthService } from '../src/modules/health/health.service';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Every response carries X-Request-Id, and an error body repeats exactly the same value. */
function expectMatchingRequestId(response: request.Response): string {
  const header: unknown = response.headers['x-request-id'];
  if (typeof header !== 'string') {
    throw new Error('X-Request-Id header is missing');
  }
  expect((response.body as { requestId?: unknown }).requestId).toBe(header);
  return header;
}

async function createApp(
  customize: (builder: TestingModuleBuilder) => TestingModuleBuilder = (builder) => builder,
): Promise<NestExpressApplication> {
  const moduleRef = await customize(Test.createTestingModule({ imports: [AppModule] })).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
  return app;
}

describe('CourtHub API (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createApp();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/v1/health', () => {
    it('returns 200 with the database check when PostgreSQL is reachable', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/health').expect(200);

      expect(response.body).toMatchObject({
        status: 'ok',
        checks: { database: { status: 'up', latencyMs: expect.any(Number) as number } },
        uptimeSeconds: expect.any(Number) as number,
      });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['x-request-id']).toMatch(UUID_PATTERN);
      expect(response.headers['x-powered-by']).toBeUndefined();
    });

    it('is only served under the /api/v1 prefix', async () => {
      await request(app.getHttpServer()).get('/health').expect(404);
    });
  });

  describe('error format', () => {
    it('answers an unknown route with NOT_FOUND and the request id of the response header', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/does-not-exist').expect(404);

      expect(response.body).toEqual({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Cannot GET /api/v1/does-not-exist',
        requestId: response.headers['x-request-id'],
        timestamp: expect.any(String) as string,
      });
    });

    it('reuses a well-formed X-Request-Id sent by the caller', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/does-not-exist')
        .set('X-Request-Id', 'trace-from-proxy-1')
        .expect(404);

      expect(response.headers['x-request-id']).toBe('trace-from-proxy-1');
      expect(response.body).toMatchObject({ requestId: 'trace-from-proxy-1' });
    });

    it('rejects malformed JSON with BAD_REQUEST, a fixed message and a matching request id', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/health')
        .set('Content-Type', 'application/json')
        .send('{"broken":')
        .expect(400);

      expect(response.body).toMatchObject({
        code: 'BAD_REQUEST',
        message: 'Malformed JSON in request body',
      });
      expect(expectMatchingRequestId(response)).toMatch(UUID_PATTERN);
    });

    it('rejects a body above the size limit with PAYLOAD_TOO_LARGE and a matching request id', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/health')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ filler: 'x'.repeat(200_000) }))
        .expect(413);

      expect(response.body).toMatchObject({
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body is too large',
      });
      expectMatchingRequestId(response);
    });

    it('keeps a caller id even when the body parser rejects the request', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/health')
        .set('Content-Type', 'application/json')
        .set('X-Request-Id', 'trace-before-routing')
        .send('{"broken":')
        .expect(400);

      expect(expectMatchingRequestId(response)).toBe('trace-before-routing');
    });

    it('replaces an unsafe X-Request-Id with a generated one', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/does-not-exist')
        .set('X-Request-Id', 'has spaces and "quotes"')
        .expect(404);

      expect(expectMatchingRequestId(response)).toMatch(UUID_PATTERN);
    });
  });

  describe('Swagger', () => {
    it('documents a database outage in the health 503 example', async () => {
      const response = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
      const path = ['paths', '/api/v1/health', 'get', 'responses', '503', 'content'];
      expect(response.body).toHaveProperty([...path, 'application/json', 'example'], {
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'A required dependency is unavailable',
        details: { checks: { database: { status: 'down' } } },
        requestId: expect.any(String) as string,
        timestamp: expect.any(String) as string,
      });
    });

    it('publishes the OpenAPI document with the health endpoint', async () => {
      const response = await request(app.getHttpServer()).get('/api/docs-json').expect(200);

      expect(response.body).toMatchObject({ info: { title: 'CourtHub API' } });
      expect(Object.keys((response.body as { paths: object }).paths)).toContain('/api/v1/health');
    });
  });
});

describe('CourtHub API when PostgreSQL is unreachable (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    // Same application, but pointed at a port where nothing listens. The other settings are
    // what the application reads while starting (security headers, sessions).
    const unreachable: Partial<AppConfigService> = {
      databaseUrl: 'postgresql://courthub:wrong@127.0.0.1:1/courthub',
      bookingExpiryIntervalSeconds: 0,
      logLevel: LogLevel.Silent,
      logPretty: false,
      swaggerEnabled: false,
      isProduction: false,
      trustProxy: ['loopback'],
      jwtAccessSecret: 'unreachable-database-test-secret-0123456789',
      appOrigins: ['http://localhost:3000'],
      secureCookies: false,
    };
    app = await createApp((builder) =>
      builder.overrideProvider(AppConfigService).useValue(unreachable),
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports 503 SERVICE_UNAVAILABLE with the failing check', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health').expect(503);

    expect(response.body).toMatchObject({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      details: { checks: { database: { status: 'down' } } },
    });
    expectMatchingRequestId(response);
  });
});

describe('CourtHub API with an unexpected error (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const failingHealth = {
      check: () => Promise.reject(new Error('password=hunter2 at /srv/courthub/src/secret.ts:42')),
    };
    app = await createApp((builder) =>
      builder.overrideProvider(HealthService).useValue(failingHealth),
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 500 INTERNAL_ERROR without leaking the message or stack trace', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health').expect(500);

    expect(response.body).toMatchObject({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
    });
    expect(response.text).not.toMatch(/hunter2|secret\.ts|stack/);
    expectMatchingRequestId(response);
  });
});
