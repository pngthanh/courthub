import { ConfigService } from '@nestjs/config';
import { AppConfigService } from './app-config.service';
import { type EnvironmentVariables, validateEnv } from './env.validation';

function createConfig(values: Record<string, string>): AppConfigService {
  const env = validateEnv({
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    JWT_ACCESS_SECRET: 'k3y-for-unit-tests-only-0123456789abcdef',
    APP_ORIGINS: 'http://localhost:3000',
    ...values,
  });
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

  it('parses the allowed origins and removes duplicates', () => {
    const config = createConfig({
      APP_ORIGINS: 'http://localhost:3000, https://courthub.example,http://localhost:3000',
    });

    expect(config.appOrigins).toEqual(['http://localhost:3000', 'https://courthub.example']);
  });

  it('trusts only a local proxy by default', () => {
    expect(createConfig({}).trustProxy).toEqual(['loopback']);
    expect(createConfig({ TRUST_PROXY: 'false' }).trustProxy).toBe(false);
    expect(createConfig({ TRUST_PROXY: '2' }).trustProxy).toBe(2);
  });

  it('marks cookies Secure in production only', () => {
    expect(createConfig({ NODE_ENV: 'production' }).secureCookies).toBe(true);
    expect(createConfig({ NODE_ENV: 'development' }).secureCookies).toBe(false);
  });

  it('lets SWAGGER_ENABLED override the default', () => {
    expect(createConfig({ NODE_ENV: 'production', SWAGGER_ENABLED: 'true' }).swaggerEnabled).toBe(
      true,
    );
  });
});
