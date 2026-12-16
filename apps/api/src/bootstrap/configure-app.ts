import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { ErrorResponseDto } from '../common/errors/error-response.dto';
import { API_PREFIX } from '../common/http/api-prefix';
import { requestIdMiddleware } from '../common/logging/request-id.middleware';
import { AppConfigService } from '../config/app-config.service';
import { ACCESS_TOKEN_SECURITY, REFRESH_TOKEN_SECURITY } from '../common/swagger/security-schemes';
import { REFRESH_COOKIE_NAME } from '../modules/auth/auth.constants';

export { API_PREFIX };
export const SWAGGER_PATH = 'api/docs';

function setupSwagger(app: NestExpressApplication): void {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('CourtHub API')
      .setDescription(
        'REST API of CourtHub, a badminton court booking and facility management system. ' +
          'Every error response follows the ErrorResponseDto schema.\n\n' +
          'Authentication: `POST /auth/login` returns a short-lived access token (send it as ' +
          '`Authorization: Bearer <token>`) and sets the refresh token in an HttpOnly cookie that ' +
          'only `/api/v1/auth/*` receives. `/auth/*` endpoints also require an allowed `Origin` ' +
          'header.',
      )
      .setVersion('0.1.0')
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, ACCESS_TOKEN_SECURITY)
      .addCookieAuth(
        REFRESH_COOKIE_NAME,
        { type: 'apiKey', in: 'cookie', name: REFRESH_COOKIE_NAME },
        REFRESH_TOKEN_SECURITY,
      )
      .build(),
    { extraModels: [ErrorResponseDto] },
  );

  SwaggerModule.setup(SWAGGER_PATH, app, document, {
    jsonDocumentUrl: `${SWAGGER_PATH}-json`,
  });
}

/**
 * Settings shared by main.ts and the end-to-end tests, so tests exercise the same HTTP surface
 * (prefix, logger, documentation) as the real server.
 *
 * Must be called before `app.init()` / `app.listen()`: middleware added here with `app.use()` is
 * registered ahead of the body parser and the module middleware that Nest adds during init.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get(AppConfigService);

  app.use(requestIdMiddleware);
  // Security headers (nosniff, frame-ancestors, a restrictive Content-Security-Policy, ...).
  // The default policy allows what Swagger UI needs: its own scripts and inline styles.
  // HSTS and upgrade-insecure-requests only make sense over HTTPS, so they are production-only;
  // locally the API (and Swagger UI) is served over plain http://localhost.
  app.use(
    helmet({
      strictTransportSecurity: config.isProduction,
      contentSecurityPolicy: {
        directives: { upgradeInsecureRequests: config.isProduction ? [] : null },
      },
    }),
  );
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix(API_PREFIX);
  // Do not advertise the framework in every response.
  app.disable('x-powered-by');
  // Which proxies may report the client IP through X-Forwarded-For (rate limiting and sessions
  // use that IP). By default only a proxy on this machine, such as the Next.js dev server.
  app.set('trust proxy', config.trustProxy);

  if (config.swaggerEnabled) {
    setupSwagger(app);
  }
}
