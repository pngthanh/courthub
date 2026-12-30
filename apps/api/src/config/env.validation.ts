import { Expose, plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  Validate,
  type ValidationArguments,
  type ValidationError,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
  validateSync,
} from 'class-validator';
import { parsePostgresUrl } from './postgres-url';
import {
  type ParseResult,
  parseJwtSecret,
  parseOriginList,
  parseTrustProxy,
} from './security-settings';

export enum NodeEnv {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

export enum LogLevel {
  Fatal = 'fatal',
  Error = 'error',
  Warn = 'warn',
  Info = 'info',
  Debug = 'debug',
  Trace = 'trace',
  Silent = 'silent',
}

/**
 * Environment variables arrive as strings. Only the exact words below are accepted, so a typo
 * such as `SWAGGER_ENABLED=ture` fails validation instead of silently becoming `false`.
 */
function toBoolean({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  return value;
}

function toInteger({ value }: { value: unknown }): unknown {
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return value;
}

/** class-validator rule backed by parsePostgresUrl; its message never echoes the value. */
@ValidatorConstraint({ name: 'isPostgresUrl' })
class IsPostgresUrlConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && parsePostgresUrl(value).ok;
  }

  defaultMessage(args: ValidationArguments): string {
    if (typeof args.value !== 'string') {
      return `${args.property} must be a string`;
    }
    const result = parsePostgresUrl(args.value);
    return `${args.property} ${result.ok ? 'is invalid' : result.reason}`;
  }
}

/** Wraps a parser from security-settings.ts; like the URL rule, its message never echoes the value. */
function parserConstraint(name: string, parse: (value: string) => ParseResult<unknown>) {
  @ValidatorConstraint({ name })
  class ParserConstraint implements ValidatorConstraintInterface {
    validate(value: unknown): boolean {
      return typeof value === 'string' && parse(value).ok;
    }

    defaultMessage(args: ValidationArguments): string {
      if (typeof args.value !== 'string') {
        return `${args.property} must be a string`;
      }
      const result = parse(args.value);
      return `${args.property} ${result.ok ? 'is invalid' : result.reason}`;
    }
  }
  return ParserConstraint;
}

const IsJwtSecretConstraint = parserConstraint('isJwtSecret', parseJwtSecret);
const IsOriginListConstraint = parserConstraint('isOriginList', parseOriginList);
const IsTrustProxyConstraint = parserConstraint('isTrustProxy', parseTrustProxy);

/**
 * The single source of truth for the API configuration.
 * Every variable the API reads must be declared here; anything else in process.env is ignored.
 */
export class EnvironmentVariables {
  @Expose()
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @Expose()
  @Transform(toInteger)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 4000;

  @Expose()
  @IsString()
  @Validate(IsPostgresUrlConstraint)
  DATABASE_URL!: string;

  @Expose()
  @IsEnum(LogLevel)
  LOG_LEVEL: LogLevel = LogLevel.Info;

  @Expose()
  @Transform(toBoolean)
  @IsBoolean()
  LOG_PRETTY = false;

  /** Optional: when not set, Swagger is enabled everywhere except in production. */
  @Expose()
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  SWAGGER_ENABLED?: boolean;

  /** HMAC key that signs access tokens (HS256). Random, at least 32 characters, never shared. */
  @Expose()
  @IsString()
  @Validate(IsJwtSecretConstraint)
  JWT_ACCESS_SECRET!: string;

  /** Web origins allowed to call /auth/* (comma-separated); checked against the Origin header. */
  @Expose()
  @IsString()
  @Validate(IsOriginListConstraint)
  APP_ORIGINS!: string;

  /** Which proxies may set X-Forwarded-For (see parseTrustProxy). */
  @Expose()
  @IsString()
  @Validate(IsTrustProxyConstraint)
  TRUST_PROXY = 'loopback';

  /**
   * Seconds between two runs of the job that expires booking holds and deletes old idempotency
   * keys (M6). 0 turns the job off (the e2e tests run it by hand); bookings still expire the
   * holds that block their own slot, so a stopped job never blocks a booking.
   */
  @Expose()
  @Transform(toInteger)
  @IsInt()
  @Min(0)
  @Max(3600)
  BOOKING_EXPIRY_INTERVAL_SECONDS = 60;
}

function describeErrors(errors: ValidationError[]): string {
  return errors
    .map((error) => {
      const reasons = Object.values(error.constraints ?? {}).join('; ');
      return `  - ${error.property}: ${reasons}`;
    })
    .join('\n');
}

/**
 * Used by ConfigModule at startup. Throwing here stops the application before it accepts any
 * request, which is the intended behaviour for a missing or malformed variable.
 */
export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, config, {
    excludeExtraneousValues: true,
    exposeDefaultValues: true,
  });
  const errors = validateSync(env, { forbidUnknownValues: true });

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n${describeErrors(errors)}`);
  }
  return env;
}
