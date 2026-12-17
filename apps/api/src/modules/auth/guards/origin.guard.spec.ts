import type { ExecutionContext } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import type { AppConfigService } from '../../../config/app-config.service';
import { OriginGuard } from './origin.guard';

function contextWithOrigin(origin?: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers: origin === undefined ? {} : { origin } }),
    }),
  } as unknown as ExecutionContext;
}

describe('OriginGuard', () => {
  const guard = new OriginGuard({
    appOrigins: ['http://localhost:3000', 'https://courthub.example'],
  } as AppConfigService);

  it.each(['http://localhost:3000', 'https://courthub.example'])('accepts %s', (origin) => {
    expect(guard.canActivate(contextWithOrigin(origin))).toBe(true);
  });

  it.each([
    undefined,
    'null',
    'http://localhost:3001',
    'https://localhost:3000',
    'http://LOCALHOST:3000',
    'https://courthub.example.evil.test',
    'http://localhost:3000/',
  ])('refuses %j with 403 ORIGIN_NOT_ALLOWED', (origin) => {
    expect(() => guard.canActivate(contextWithOrigin(origin))).toThrow(AppException);
    try {
      guard.canActivate(contextWithOrigin(origin));
    } catch (error) {
      expect((error as AppException).code).toBe('ORIGIN_NOT_ALLOWED');
      expect((error as AppException).getStatus()).toBe(403);
    }
  });
});
