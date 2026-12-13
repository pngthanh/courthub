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
