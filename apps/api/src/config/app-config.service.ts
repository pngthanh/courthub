import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type EnvironmentVariables, type LogLevel, NodeEnv } from './env.validation';
import {
  parseOriginList,
  parseTrustProxy,
  type ParseResult,
  type TrustProxySetting,
} from './security-settings';

/** The values were validated at startup, so a failure here is a programming error. */
function unwrap<T>(result: ParseResult<T>, name: string): T {
  if (!result.ok) {
    throw new Error(`${name} ${result.reason}`);
  }
  return result.value;
}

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

  get jwtAccessSecret(): string {
    return this.config.get('JWT_ACCESS_SECRET', { infer: true });
  }

  /** Normalized list of allowed web origins, e.g. ["http://localhost:3000"]. */
  get appOrigins(): string[] {
    return unwrap(parseOriginList(this.config.get('APP_ORIGINS', { infer: true })), 'APP_ORIGINS');
  }

  get trustProxy(): TrustProxySetting {
    return unwrap(parseTrustProxy(this.config.get('TRUST_PROXY', { infer: true })), 'TRUST_PROXY');
  }

  /** Cookies are marked Secure (HTTPS only) in production; local development runs on HTTP. */
  get secureCookies(): boolean {
    return this.isProduction;
  }

  get bookingExpiryIntervalSeconds(): number {
    return this.config.get('BOOKING_EXPIRY_INTERVAL_SECONDS', { infer: true });
  }
}
