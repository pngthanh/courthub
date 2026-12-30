# User management and facility settings

What admins and staff can do in the admin area from M4, and how the API keeps the rules true
under concurrent requests. The rules come from the project design (FR-24, FR-25, BR-31 to BR-34,
UC-22, UC-23, section 12); this page explains how the code implements them.

Courts, maintenance, the price table and holidays are module M5. M4 only reads the price table
and the bookings, to check a change of opening hours.

## Who can do what

| Action                                   | Customer | Staff | Admin |
| ---------------------------------------- | :------: | :---: | :---: |
| List, search and open accounts           |    —     |   —   |  Yes  |
| Create a staff account                   |    —     |   —   |  Yes  |
| Change a role, lock or unlock an account |    —     |   —   |  Yes  |
| Change their own role or lock themselves |    —     |   —   |  No   |
| Find a customer by full phone number     |    —     |  Yes  |  Yes  |
| Read and change the facility settings    |    —     |   —   |  Yes  |

The API enforces this table: a staff or customer token gets 403 `FORBIDDEN`, a missing token 401.
The web app hides what a role cannot use (`canVisit` in `lib/auth/roles.ts`), which only shapes
navigation. Registration still creates customers only; staff accounts come from an admin, and
an admin account from an admin changing a role (or from the seed).

## Endpoints

| Endpoint                        | Success | Notable errors                                                                                    |
| ------------------------------- | ------- | ------------------------------------------------------------------------------------------------- |
| `GET /admin/users`              | 200     | 400 unknown `role`/`status`, `page` < 1, `pageSize` > 100, unknown parameter                      |
| `GET /admin/users/:id`          | 200     | 404 (also for an id that is not a UUID)                                                           |
| `POST /admin/users`             | 201     | 400 (a `role` field too), 409 `EMAIL_TAKEN`/`PHONE_TAKEN`, 403 actor demoted                      |
| `PATCH /admin/users/:id/role`   | 200     | 404, 422 `SELF_ACTION_NOT_ALLOWED`, 422 `LAST_ADMIN`, 403 actor demoted, 503                      |
| `PATCH /admin/users/:id/status` | 200     | 404, 422 `SELF_ACTION_NOT_ALLOWED`, 422 `LAST_ADMIN`, 403 actor demoted, 503                      |
| `GET /admin/customers?phone=`   | 200     | 400 unless the number is 10 digits starting with 0                                                |
| `GET /admin/settings`           | 200     | 404 when the seed has not created the row                                                         |
| `PATCH /admin/settings`         | 200     | 400, 409 `CONFLICT` (stale form), 409 `OPENING_HOURS_CONFLICT`, 422 `PRICE_TABLE_INCOMPLETE`, 503 |

Every endpoint also answers 401 and 403 as described in [authentication.md](authentication.md).
Swagger UI (`/api/docs`) shows one example body per error.

### Accounts

An account is returned as `{ id, email, fullName, phone, role, status, createdAt, updatedAt }`.
Password hashes, `token_version` and refresh tokens never leave the API.

`GET /admin/users` accepts `q` (part of the email, name or phone, case-insensitive, at most 100
characters), `role`, `status`, `page` (from 1) and `pageSize` (1 to 100, default 20), and answers
`{ items, pagination: { page, pageSize, totalItems, totalPages } }`. Accounts come newest first,
then by id, so the order is the same on every request and no account appears on two pages while
nothing changes. `%` and `_` in `q` are plain characters. Search is not accent-insensitive:
`nguyen` does not find `Nguyễn` (a possible extension with the `unaccent` extension).

`GET /admin/customers` matches the full number exactly, active customer accounts only, and
returns `{ items: [{ id, fullName, phone }] }`: the counter can attach a booking to the account
(front-desk module) without browsing the customer list (BR-32).

## Role changes and locks

| Change              | `token_version` | Refresh tokens                 | Effect on the user's devices                         |
| ------------------- | --------------- | ------------------------------ | ---------------------------------------------------- |
| New role            | +1              | kept                           | Next request: 401 `TOKEN_REVOKED`, refresh, new role |
| Lock                | +1              | all revoked (`ACCOUNT_LOCKED`) | Next request: 403 `ACCOUNT_LOCKED`; signed out       |
| Unlock              | unchanged       | stay revoked                   | Sign in again with the current password              |
| Same role or status | unchanged       | unchanged                      | Nothing: the API answers 200 without writing         |

Locking keeps the account's bookings and data (BR-31). After an unlock, an old refresh cookie
answers 401 (`REFRESH_TOKEN_REUSED`: it was revoked) and the web app asks the user to sign in.

The web app notices a change made from another device on the next API call. A tab that only
stays open also checks `GET /me` when it comes back into view (`lib/auth/session-recheck.ts`, at
most every 30 seconds): a demoted staff member leaves the admin area, a locked user lands on the
login page.

### At least one active admin (BR-31, T-AUTHZ-03)

Every change of an account takes its row locks in the order of section 12 of the design, the
same order as M3's session code (user rows before token rows):

1. all `ACTIVE` `ADMIN` rows, `FOR UPDATE`, in id order;
2. the target account, `FOR NO KEY UPDATE`;
3. its refresh tokens, only when locking.

Under those locks the API reads the decision time and decides (`account-change.ts`, a pure
function with unit tests):

1. **Last admin:** the target is an active admin, the change removes it, and no other active
   admin is locked → 422 `LAST_ADMIN`.
2. **Actor:** the admin who asked is no longer among the locked active admins (demoted or locked
   while the request waited) → 403 `FORBIDDEN`.
3. **Same value** → 200, nothing written.
4. Otherwise the change is written.

Self changes are refused before any lock: 422 `SELF_ACTION_NOT_ALLOWED`, even for the current
value. When two admins demote each other at the same moment, the second transaction waits for
the first, counts again, finds a single admin and gets `LAST_ADMIN`. Under READ COMMITTED a row
that becomes an admin while the list is locked can be missed, never an admin that is gone, so the
count can only be too low: the rule never lets the last admin go.

Creating a staff account takes the same admin locks to re-check the actor. The password is hashed
before the transaction so no lock waits on Argon2.

## Facility settings

One row (`facility_settings.id = 1`). Times of day are minutes after midnight in Vietnam time
(`Asia/Ho_Chi_Minh`, fixed by a CHECK and not editable): `300` = 05:00, `1440` = 24:00. Stored
timestamps stay in UTC.

| Field                                       | Limits (BR-33)                                                                            |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `name`, `address`, `phone`                  | not blank; 100, 255, 20 characters; phone: digits, spaces, `+ . ( ) -`, at least 6 digits |
| `openMinute`, `closeMinute`                 | multiples of 30; `open < close ≤ 1440`                                                    |
| `minDurationMinutes`, `maxDurationMinutes`  | multiples of 30; `30 ≤ min ≤ max ≤ 360`                                                   |
| `minLeadMinutes`                            | 0–1440                                                                                    |
| `maxAdvanceDays`                            | 1–60                                                                                      |
| `maxPendingPerCustomer`                     | 1–5                                                                                       |
| `depositPercent`                            | 10–100                                                                                    |
| `holdMinutes`                               | 5–30                                                                                      |
| `cancelCutoffHours`                         | 0–168                                                                                     |
| `earlyCheckInMinutes`, `noShowGraceMinutes` | 0–60                                                                                      |

The database has the same limits as CHECK constraints; the API checks them first so the error
names the field. A `PATCH` sends only the fields that change. Relations between fields are
checked on the settings as they will be after the change (sending only `minDurationMinutes`
still checks it against the stored maximum), and the opening hours must be at least as long as
the shortest booking. `null` is refused like a wrong type.

`updatedById` comes from the session and `updatedAt` from the database clock; neither can be
sent. Sending the current values answers 200 without a write.

### Concurrent edits

The settings row is locked `FOR UPDATE`, so saves run one after the other. The web app sends the
`updatedAt` it loaded as `expectedUpdatedAt`; when someone saved in between, the API answers 409
`CONFLICT` with the new `updatedAt` instead of overwriting their change, and the page offers to
load the newest values. Without `expectedUpdatedAt` (API clients that choose so) the last save
wins.

### Changing the opening hours (BR-34, T-CFG-02)

Existing bookings are never changed. When `openMinute` or `closeMinute` changes, the API checks,
under the settings lock:

1. **The price table covers the new hours** for every day type (`WEEKDAY`, `WEEKEND`, `HOLIDAY`):
   otherwise 422 `PRICE_TABLE_INCOMPLETE` with `details.dayTypes`. Bookable time without a price
   would break price quotes.
2. **No future booking falls outside them:** bookings that still occupy a court
   (`CONFIRMED`, `CHECKED_IN`, and `PENDING_DEPOSIT` whose hold has not expired) and end after
   now. Otherwise 409 `OPENING_HOURS_CONFLICT` with
   `details: { total, bookings: [{ id, code, courtName, startAt, endAt, status }] }` (at most 50
   listed, `total` counts all). The admin moves or cancels them first.

Times are compared in Vietnam time against the date the booking starts on: 23:00–24:00 fits a
closing time of 24:00 but not 23:30, and a booking starting at 05:00 (22:00 UTC the day before)
fits an opening time of 05:00. Ranges are `[start, end)`: a booking ending exactly at the new
closing time is fine. Cancelled bookings, expired holds and bookings that already ended are
ignored.

### Lock contract for later modules

These rules hold only if every writer takes the settings row in the global lock order
(settings → user → court → booking, by id within a type):

- **M5 price table saves** lock the settings row `FOR UPDATE` before changing `price_rules`, so a
  price change and an opening-hours change never check each other's old data (implemented in M5,
  see [courts-and-pricing.md](courts-and-pricing.md#locks)).
- **M6 booking creation** reads the settings `FOR SHARE` before checking the hours and inserting:
  a booking being created and an opening-hours change wait for each other, so no booking slips in
  outside hours that were just narrowed (implemented in M6, see
  [bookings.md](bookings.md#transaction-and-locks)).

## Web app

| Page                | Roles        | Notes                                                                    |
| ------------------- | ------------ | ------------------------------------------------------------------------ |
| `/admin`            | Staff, Admin | Areas ready to use and areas still being built                           |
| `/admin/users`      | Admin        | Filters in the address (`?q=&role=&status=&page=`): reload and Back work |
| `/admin/users/new`  | Admin        | Staff account form                                                       |
| `/admin/users/[id]` | Admin        | Details; role and lock actions behind a confirmation dialog              |
| `/admin/customers`  | Staff, Admin | Phone lookup                                                             |
| `/admin/settings`   | Admin        | Grouped form; opening-hours changes ask for confirmation                 |

The pages of courts, maintenance, prices, holidays and quotes (M5) are listed in
[courts-and-pricing.md](courts-and-pricing.md#web-app).

Tables become cards below 768 px. Confirmation dialogs keep the focus inside until they close,
stay open while the request runs (the confirm button cannot be pressed twice) and show the
API's reason when it refuses. After a settings save the page scrolls to the result.

## Tests

- API unit tests: `account-change.spec.ts` (every decision), `settings-rules.spec.ts` (relations,
  price coverage), DTO validation of every endpoint, the UUID pipe and paging.
- API e2e tests with PostgreSQL: `test/admin-users.e2e-spec.ts` (permissions per role, search
  escaping, stable paging, staff creation, session effects of role and status changes, a refresh
  racing a lock, two admins demoting or locking each other at the same time, deterministic
  re-count under a held lock) and `test/facility-settings.e2e-spec.ts` (limits, relations, stale
  forms, two saves at once, Vietnam-time boundaries, adjacent ranges, expired holds, cancelled
  and past bookings, at most 50 listed, price coverage, lock timeout).
- Web tests: route rules per role, the navigation, the session re-check, each page with the
  fake API (loading, empty, error, success, confirmation and refusal paths).
