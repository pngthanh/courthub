import { ConfigService } from '@nestjs/config';
import { AppConfigService } from './app-config.service';
import { type EnvironmentVariables, validateEnv } from './env.validation';

function createConfig(values: Record<string, string>): AppConfigService {
  const env = validateEnv({ DATABASE_URL: 'postgresql://u:p@localhost:5432/db', ...values });
  return new AppConfigService(new ConfigService<EnvironmentVariables, true>(env));
}

describe('AppConfigService', () => {
  it('exposes typed values', () => {
    const config = createConfig({ PORT: '4100' });

    expect(config.port).toBe(4100);
    expect(config.isProduction).toBe(false);
  });

  it('enables Swagger by default outside production', () => {
    expect(createConfig({ NODE_ENV: 'development' }).swaggerEnabled).toBe(true);
  });

  it('disables Swagger by default in production', () => {
    expect(createConfig({ NODE_ENV: 'production' }).swaggerEnabled).toBe(false);
  });

  it('lets SWAGGER_ENABLED override the default', () => {
    expect(createConfig({ NODE_ENV: 'production', SWAGGER_ENABLED: 'true' }).swaggerEnabled).toBe(
      true,
    );
  });
});
