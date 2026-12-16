import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { toException } from '../../../common/errors/error-definition';
import { AppConfigService } from '../../../config/app-config.service';
import { SessionErrors } from '../auth.errors';

/**
 * CSRF protection of the cookie endpoints (/auth/*, section 12 of the design).
 *
 * Business APIs authenticate with the Authorization header, which a browser never adds to a
 * request started by another site, so they cannot be forged. The /auth/* endpoints read or set
 * the refresh cookie instead, so they also require an Origin header from APP_ORIGINS. Browsers
 * always send Origin on POST and scripts cannot change it. Login and registration are checked
 * too: otherwise another site could sign a victim's browser into the attacker's account.
 *
 * A request without Origin (curl, server-to-server) is refused as well: these endpoints are only
 * meant for the CourtHub web app.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  private readonly allowed: ReadonlySet<string>;

  constructor(config: AppConfigService) {
    this.allowed = new Set(config.appOrigins);
  }

  canActivate(context: ExecutionContext): boolean {
    const origin = context.switchToHttp().getRequest<Request>().headers.origin;
    if (origin === undefined || !this.allowed.has(origin)) {
      throw toException(SessionErrors.originNotAllowed);
    }
    return true;
  }
}
