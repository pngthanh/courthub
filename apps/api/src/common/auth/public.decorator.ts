import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'courthub:isPublic';

/**
 * Every route requires a signed-in user unless it is marked with @Public() (JwtAuthGuard is
 * global). Forgetting the decorator therefore closes a route instead of opening it.
 */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);
