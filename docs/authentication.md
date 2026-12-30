# Authentication and authorization

How CourtHub signs users in, keeps them signed in, and decides what each role may do (M3). The
rules come from the project design (FR-01..FR-06, NFR-03..NFR-08, section 12); this page explains
how the code implements them.

## Overview

| Piece         | Where it lives                     | Lifetime   | Readable by page scripts |
| ------------- | ---------------------------------- | ---------- | ------------------------ |
| Access token  | Memory of the browser tab          | 15 minutes | Yes, by design (memory)  |
| Refresh token | HttpOnly cookie `courthub_refresh` | 7 days     | No                       |
| Password      | Argon2id hash in `users`           | —          | —                        |
| Refresh token | SHA-256 hash in `refresh_tokens`   | —          | —                        |

- The **access token** is a JWT (HS256, issuer `courthub-api`, audience `courthub-web`) with two
  claims: `sub` (user id) and `ver` (the user's `token_version`). It carries no role: the API
  reads the user from the database on every request, so a lock or a role change applies to the
  next request instead of when the token expires.
- The **refresh token** is 32 random bytes (base64url, 43 characters). The database only stores
  its SHA-256 hash; a database leak therefore exposes no usable token.
- The cookie is `HttpOnly`, `SameSite=Strict`, `Path=/api/v1/auth`, 7 days, and `Secure` when
  `NODE_ENV=production`. The browser sends it to the four `/auth/*` endpoints only.
- Tokens never appear in logs: the logger records paths and query parameter names only, and the
  security events (refresh token reuse) log user and session ids, never a token or its hash.

## Endpoints

| Endpoint              | Access         | Success                  | Notable errors                                                       |
| --------------------- | -------------- | ------------------------ | -------------------------------------------------------------------- |
| `POST /auth/register` | public, Origin | 201 session + cookie     | 400, 409 `EMAIL_TAKEN`/`PHONE_TAKEN`, 429                            |
| `POST /auth/login`    | public, Origin | 200 session + cookie     | 401 `INVALID_CREDENTIALS`, 403 `ACCOUNT_LOCKED`, 429                 |
| `POST /auth/refresh`  | cookie, Origin | 200 session + new cookie | 401 (missing, expired, `REFRESH_TOKEN_REUSED`), 403 `ACCOUNT_LOCKED` |
| `POST /auth/logout`   | cookie, Origin | 204, cookie deleted      | —                                                                    |
| `GET /me`             | access token   | 200 profile              | 401, 403 `ACCOUNT_LOCKED`                                            |
| `PATCH /me`           | access token   | 200 profile              | 400 (email, role, status cannot change), 409 `PHONE_TAKEN`           |
| `PATCH /me/password`  | access token   | 200 new session + cookie | 422 `CURRENT_PASSWORD_INCORRECT`, 400, 429                           |

A session body is `{ accessToken, tokenType: "Bearer", expiresIn: 900, user }`. Swagger UI
(`/api/docs`) shows one example per error code with the exact body the API returns; an e2e test
compares the documented examples with the real responses.

Registration has no `role` field. The validation pipe rejects unknown fields, so a request with
`"role": "ADMIN"` answers 400 and creates nothing. Staff and admin accounts are created by an
admin (M4) or the seed.

## Refresh token rotation

Every refresh replaces the cookie. The old token is marked `ROTATED` and points to its replacement
(`replaced_by_id`); all tokens of one sign-in share a `family_id`.

```
login ──► T1 ──refresh──► T2 ──refresh──► T3        (one family)
           └─ ROTATED       └─ ROTATED
```

The decision for a presented token (`decideRefresh`, a pure function with unit tests):

| Token state                                                       | Result                                                     |
| ----------------------------------------------------------------- | ---------------------------------------------------------- |
| Not revoked, not expired                                          | Rotate: new token in the same family                       |
| Not revoked, expired                                              | 401, the family is left alone                              |
| `ROTATED` at most 20 s ago and the family still has a valid token | Grace: one more token in the same family                   |
| Anything else that is revoked                                     | Reuse: revoke the whole family, 401 `REFRESH_TOKEN_REUSED` |

The grace period exists because a browser legitimately sends the same cookie twice: two tabs, or
a request that started just before another one finished refreshing. Outside it, a second use of
the same token means a copy exists somewhere, and the safe answer is to end that session
everywhere. The revocation is committed before the 401 is sent (the transaction returns a result
instead of throwing), otherwise the rollback would keep the stolen chain usable.

### Locks and time

Every transaction that issues or revokes tokens takes its locks in one order, which rules out
deadlocks between them:

1. the user row: `FOR SHARE` for login, refresh and logout (they do not block each other);
   `FOR NO KEY UPDATE` for a password change and, from M4, for the target of a lock or role
   change (which first locks the active admin rows, see
   [administration.md](administration.md#at-least-one-active-admin-br-31-t-authz-03));
2. then the token row, `FOR UPDATE`: two requests with the same token queue up, and the second
   sees what the first did.

Time comparisons use `clock_timestamp()` read once after the locks (the "decision time"), not
the API server's clock and not the transaction start, which can be seconds old after a lock wait.

## Session events

| Event               | `token_version` | Refresh tokens                                              | Effect                                                                           |
| ------------------- | --------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Logout              | unchanged       | this family → `LOGOUT`                                      | This browser signed out, other devices stay                                      |
| Password change     | +1              | all → `PASSWORD_CHANGED`, then a new family for this device | Other devices signed out at once                                                 |
| Account locked (M4) | +1              | all → `ACCOUNT_LOCKED`                                      | Every request answers 403 `ACCOUNT_LOCKED`                                       |
| Role changed (M4)   | +1              | unchanged                                                   | Old access tokens get 401 `TOKEN_REVOKED`; the next refresh carries the new role |

A wrong current password answers **422**, not 401: the web app treats 401 as "refresh and
retry", which would turn a typo into a refresh loop.

## Guards and roles

Two global guards run on every route, in this order:

1. **JwtAuthGuard** — every route needs a valid access token unless it is marked `@Public()`
   (health and `/auth/*`). Forgetting a decorator closes an endpoint instead of opening it. It
   verifies signature, algorithm, issuer, audience and expiry, reads the user, then refuses a
   missing user (401), a locked account (403 `ACCOUNT_LOCKED`) and an older `token_version`
   (401 `TOKEN_REVOKED`). 401 answers carry `WWW-Authenticate: Bearer`.
2. **RolesGuard** — routes marked `@Roles(Role.ADMIN)` (or several roles) also need one of those
   roles, read from the database by the first guard.

Controllers get the user with `@CurrentUser()`. Queries are scoped to that user's id; the client
never chooses whose data it reads.

## CSRF, brute force and headers

- **Origin check** on `/auth/*`: the `Origin` header must be one of `APP_ORIGINS`, else 403
  `ORIGIN_NOT_ALLOWED`. Browsers always send it on POST and pages cannot forge it. Login and
  registration are checked too (login CSRF). Other endpoints use the `Authorization` header,
  which a foreign site cannot make a browser send.
- **Rate limits** per client IP: login 5/min, register 3/min, password change 5/min, refresh and
  logout 60/min. The 429 body uses the common error format and `Retry-After` gives the seconds to
  wait. The client IP honours `X-Forwarded-For` only from the proxies in `TRUST_PROXY` (default:
  the Next.js server on the same machine), so a client cannot pick its own IP.
- **Timing:** an unknown email runs a full Argon2 verification against a dummy hash, so response
  times do not reveal which emails are registered. A locked account is only reported after the
  right password.
- **Passwords:** Argon2id, 64 MiB, 3 passes, 4 lanes (above the OWASP minimum). Hashes made with
  other parameters are upgraded at the next successful login. Rule BR-30: 8–128 characters with
  at least one letter and one digit; passwords are never trimmed.
- **helmet** sets the security headers (Content-Security-Policy, `nosniff`, frame protection,
  referrer policy). HSTS and `upgrade-insecure-requests` are sent in production only.
- Responses that contain tokens or personal data send `Cache-Control: no-store`.

## Web app

- `lib/auth/session-store.ts` keeps the access token in a module variable — never in
  `localStorage`, `sessionStorage` or a readable cookie. React reads status and user through
  `useSyncExternalStore`.
- On start, `AuthProvider` calls `POST /auth/refresh`: a reload restores the session from the
  HttpOnly cookie. For a visitor without a session this request answers 401, which the browser
  console lists as a failed request; that is expected.
- `authorizedRequest()` sends the token, and on a 401 renews it **once** and repeats the request
  **once**. Renewal is single-flight within a tab (ten failing requests cause one refresh) and
  uses the Web Locks API across tabs, so two tabs never send the same cookie at the same moment.
  A second 401 is returned to the caller: there is no loop.
- A session generation counter makes late results harmless: a refresh that finishes after the
  user signed out does not sign them back in.
- `BroadcastChannel` tells the other tabs about a sign-in or sign-out (the event only, never a
  token), so signing out in one tab signs out all of them.
- When the account of a tab changes, however the previous one left (sign-out, expired or revoked
  session, a sign-in in another tab), the query cache and the keys kept in the tab are emptied
  and the page starts anew: one account never sees data of another.
- `RequireAuth` shows a page only to signed-in users with an allowed role: visitors go to
  `/login?next=…` (path and query string of the page), customers who open `/admin` go to `/`, staff who open an admin-only page (M4)
  go to `/admin`. This shapes navigation only; the API checks every request again.
- When a tab comes back into view, `recheckSession()` asks `GET /me` (at most every 30 seconds),
  so a role change or a lock made by an admin from another device shows without waiting for the
  next API call (M4, see [administration.md](administration.md)).
- The `next` parameter is followed only for paths on this site (open-redirect protection).

## Configuration

| Variable            | Meaning                                                                                                                                                                                                                           |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `JWT_ACCESS_SECRET` | HMAC key of the access tokens; at least 32 characters, no whitespace. Changing it invalidates every access token at once; the web app silently gets a new one with the refresh cookie (rotate it this way if it may have leaked). |
| `APP_ORIGINS`       | Comma-separated origins allowed on `/auth/*`, e.g. `https://courthub.example`.                                                                                                                                                    |
| `TRUST_PROXY`       | `loopback` (default), `false`, a hop count, or addresses/subnets. `true` is refused.                                                                                                                                              |

The API refuses to start when a variable is missing or invalid, and its error messages never
repeat a secret. `pnpm setup:env` generates the secret; `pnpm setup:env --add-missing` adds new
variables to existing files.

## Limits and possible extensions

- Rate-limit counters live in the memory of the API process: correct for one instance. Several
  instances would need a shared store (for example Redis) for `@nestjs/throttler`.
- Not in M3 (not in the specification): a list of active sessions with remote sign-out, password
  reset by email, email verification, two-factor authentication.
- Locking accounts and changing roles are admin features of M4
  ([administration.md](administration.md)); M3's session rules give them their effect.
- A sign-in that verified the password just before an admin changed the role or locked the
  account answers 401 `INVALID_CREDENTIALS` (the `token_version` it read is no longer current);
  signing in again works, or answers 403 `ACCOUNT_LOCKED`.

## Tests

- API unit tests: rotation decisions, cookie parsing, guards, password hashing, token signing,
  configuration parsing, DTO validation, service decisions.
- API e2e tests (`test/auth.e2e-spec.ts`, `test/authorization.e2e-spec.ts`): the design's
  T-AUTH-01..09 and T-AUTHZ-01, concurrent refreshes and registrations, a password change racing
  refreshes, demo-account compatibility, the Swagger examples against real responses.
- Web tests: session store, single-flight refresh, retry-once client, cross-tab events, the
  forms, `RequireAuth` and the header.
