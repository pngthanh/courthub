import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { AppConfigService } from '../../config/app-config.service';
import { createPinoHttpOptions } from './pino-http-options';

/**
 * Structured logging with pino. nestjs-pino installs the pino-http middleware (one line per
 * request) and routes Nest's `Logger` through pino, attaching the request id to every log line
 * written while that request is being handled. Settings live in createPinoHttpOptions.
 */
@Module({
  imports: [
    LoggerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        pinoHttp: createPinoHttpOptions({ level: config.logLevel, pretty: config.logPretty }),
      }),
    }),
  ],
})
export class LoggingModule {}
