import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { API_PREFIX, configureApp, SWAGGER_PATH } from './bootstrap/configure-app';
import { AppConfigService } from './config/app-config.service';

async function bootstrap(): Promise<void> {
  // bufferLogs keeps Nest's startup logs until the pino logger is ready, so every line is JSON.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  configureApp(app);

  // Lets Prisma close its connection pool cleanly on Ctrl+C or when a container stops.
  app.enableShutdownHooks();

  const config = app.get(AppConfigService);
  await app.listen(config.port);

  const logger = app.get(Logger);
  logger.log(`API ready at http://localhost:${config.port}/${API_PREFIX}`, 'Bootstrap');
  if (config.swaggerEnabled) {
    logger.log(`Swagger UI at http://localhost:${config.port}/${SWAGGER_PATH}`, 'Bootstrap');
  }
}

bootstrap().catch((error: unknown) => {
  // The pino logger may not exist yet (for example when configuration is invalid),
  // so the reason is written to stderr directly before exiting with a failure code.
  console.error('CourtHub API failed to start:', error instanceof Error ? error.message : error);
  process.exit(1);
});
