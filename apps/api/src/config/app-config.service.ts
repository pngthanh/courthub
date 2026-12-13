import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type EnvironmentVariables, type LogLevel, NodeEnv } from './env.validation';

/**
 * Typed, read-only access to the validated configuration.
 * Application code depends on this class instead of reading process.env directly.
 */
@Injectable()
export class AppConfigService {
  constructor(private readonly config: ConfigService<EnvironmentVariables, true>) {}

  get nodeEnv(): NodeEnv {
    return this.config.get('NODE_ENV', { infer: true });
  }

  get isProduction(): boolean {
    return this.nodeEnv === NodeEnv.Production;
  }

  get port(): number {
    return this.config.get('PORT', { infer: true });
  }

  get databaseUrl(): string {
    return this.config.get('DATABASE_URL', { infer: true });
  }

  get logLevel(): LogLevel {
    return this.config.get('LOG_LEVEL', { infer: true });
  }

  get logPretty(): boolean {
    return this.config.get('LOG_PRETTY', { infer: true });
  }

  get swaggerEnabled(): boolean {
    const explicit = this.config.get('SWAGGER_ENABLED', { infer: true });
    return explicit ?? !this.isProduction;
  }
}
