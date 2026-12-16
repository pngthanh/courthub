import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CommonErrors } from '../../../common/errors/common-errors';
import { toException } from '../../../common/errors/error-definition';

/**
 * Rate limit per client IP for the endpoints that check passwords or create accounts (NFR-07):
 * slows down password guessing and mass sign-ups.
 *
 * The limits come from @Throttle on each route (see RateLimits). The client IP is `req.ip`, which
 * honours X-Forwarded-For only from the proxies listed in TRUST_PROXY, so a client cannot pick
 * its own IP by sending that header directly. The parent class sets `Retry-After` (seconds) on
 * the 429 response; this subclass only replaces its error body with the common error format.
 *
 * Counters live in memory, which is enough for a single API process. Several API instances
 * would need a shared store (for example Redis); see docs/authentication.md.
 */
@Injectable()
export class AuthThrottlerGuard extends ThrottlerGuard {
  protected override throwThrottlingException(): Promise<void> {
    return Promise.reject(toException(CommonErrors.rateLimited));
  }
}
