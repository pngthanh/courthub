import type { AuthenticatedUser } from './authenticated-user';

// Express's own extension point, declared by its type definitions: every Express request type,
// including the ones Nest passes to guards and parameter decorators, gets the property.
declare global {
  namespace Express {
    interface Request {
      /** Set by JwtAuthGuard on routes that require an access token. */
      user?: AuthenticatedUser;
    }
  }
}
