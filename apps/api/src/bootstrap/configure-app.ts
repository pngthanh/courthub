import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { ErrorResponseDto } from '../common/errors/error-response.dto';
import { requestIdMiddleware } from '../common/logging/request-id.middleware';
import { AppConfigService } from '../config/app-config.service';

export const API_PREFIX = 'api/v1';
export const SWAGGER_PATH = 'api/docs';

function setupSwagger(app: NestExpressApplication): void {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('CourtHub API')
      .setDescription(
        'REST API of CourtHub, a badminton court booking and facility management system. ' +
          'Every error response follows the ErrorResponseDto schema.',
      )
      .setVersion('0.1.0')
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
  app.use(requestIdMiddleware);
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix(API_PREFIX);
  // Do not advertise the framework in every response.
  app.disable('x-powered-by');

  if (app.get(AppConfigService).swaggerEnabled) {
    setupSwagger(app);
  }
}
