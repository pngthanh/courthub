# CourtHub

CourtHub is a booking and facility management system for badminton courts. Players book and pay
for a court in a few steps. Staff run the front desk from a live schedule grid, and owners follow
revenue and court utilization.

> **Status:** under active development. The project foundation (M1), the database schema (M2),
> accounts with sign-in and roles (M3), user management with facility settings (M4), courts,
> maintenance, prices and price quotes (M5), online booking with a deposit hold (M6) and its
> customer screens (M7) exist today. Paying the deposit, counter operations, cancellation and
> reports do not exist yet; they are built module by module, see the [roadmap](#roadmap). By
> design, CourtHub will never process real money: online payments are planned against the VNPay
> **sandbox** and a demo wallet.

## What works today (M1–M7)

- **Booking screens (M7).** The customer picks a Vietnam date, then a start on a grid of courts ×
  30-minute slots (one court at a time on phones), with paging and a court search for large
  facilities; the price is asked once, in a confirmation dialog that survives a reload. If the
  slot is taken meanwhile, the schedule refreshes and nearby free slots are suggested. "Lịch đặt
  của tôi" shows each hold with its countdown and waits for the server before calling it expired.
  See the web app part of [docs/bookings.md](docs/bookings.md).
- **Online booking (M6).** A signed-in customer sees the free courts of a date, gets the price of
  a slot with the deposit, the hold and the cancellation terms, and books it: the booking holds the
  court for a few minutes while it waits for the deposit, then expires on its own (paying the
  deposit comes with M9). Every rule is checked again on the server under row locks taken in one
  global order, the price is recomputed and must match the one the customer confirmed, and the
  price is frozen on the booking. Two customers on one slot get one booking and one clear
  refusal; a retried request (double click, timeout, lost response) never books twice, thanks to
  an `Idempotency-Key`. The customer follows the hold with a countdown on the server's clock and
  sees their bookings. Details, examples and the lock timelines in
  [docs/bookings.md](docs/bookings.md).

- **Courts and maintenance (M5).** Admins add courts (a fixed upper-case code), edit them and
  deactivate or reactivate them; a court is never deleted, and deactivation is refused, with the
  list, while bookings hold it now or later. Maintenance windows on the 30-minute grid close a
  court for a period, may cross midnight, are refused when they overlap another window or a
  booking that holds the court, and stay in the history when cancelled. Staff see both read-only.
- **Price list and holidays (M5).** One list of time bands per day type (weekday, weekend,
  holiday), saved as a whole and checked while typing: no overlap, a price for every minute of
  the opening hours, whole thousands of đồng. Two admins cannot overwrite each other, and a price
  save and an opening-hours change can never leave hours without a price. Holidays by year; a
  holiday on a weekend is priced as a holiday. Prices and holidays never change bookings already
  made.
- **Price quotes (M5).** Every signed-in user picks a date and a time slot and sees the day type,
  the price of each band, the total, the deposit (rounded up to 1,000 đ) and the rest — a quote
  for reference that holds no court. Details, examples and the lock contract for the booking
  engine in [docs/courts-and-pricing.md](docs/courts-and-pricing.md).
- **User management (M4).** Admins list and search every account (email, name or phone; role and
  status filters; stable paging), create staff accounts, change roles and lock or unlock
  accounts, each after a confirmation. There is always at least one active admin, even when two
  admins demote each other at the same moment, and nobody can lock or demote themselves. A role
  change takes effect on the user's next request; locking ends every session at once and keeps
  the account's bookings. Staff and admins can look a customer up by full phone number.
- **Facility settings (M4).** Admins edit the facility's name, contact, opening hours and booking
  rules within fixed limits. A change of opening hours is refused, with the list of bookings in
  the way, while future bookings would fall outside the new hours, and refused while the price
  table does not cover them; existing bookings are never changed. Two admins saving the same form
  cannot overwrite each other. Details in [docs/administration.md](docs/administration.md).
- **Accounts and sign-in (M3).** Customers create an account and sign in with email and password;
  admins create staff accounts (M4), and the seed adds one account per role. A reload keeps
  the user signed in, every tab of the browser signs out together, and each role lands on its own
  home: customers on the site, staff and admins in the admin area.
- **Sessions built to resist token theft.** Short-lived access tokens (15 minutes) kept in memory
  only, refresh tokens in an HttpOnly, SameSite=Strict cookie, stored as SHA-256 hashes and
  rotated on every use. Reusing an old refresh token revokes the whole session; two tabs
  refreshing at the same moment are handled without signing anyone out. Locking an account, a
  role change or a password change takes effect on the very next request. Details in
  [docs/authentication.md](docs/authentication.md).
- **Authorization by default.** Every API route needs a valid access token unless it is
  explicitly public, and role checks use the role stored in the database, never a value from the
  client. Registration cannot choose a role.
- **Abuse protection.** Argon2id password hashes, the same answer for an unknown email and a
  wrong password, per-IP rate limits on sign-in, sign-up and password change, an Origin check on
  the cookie endpoints (CSRF) and security headers (helmet).

- **Monorepo foundation.** pnpm workspace with a NestJS API, a Next.js web app and PostgreSQL in
  Docker Compose; one command each to set up, run, test and build.
- **Validated configuration.** The API checks every environment variable at startup, including
  the structure of `DATABASE_URL`, and refuses to start with a list of what is wrong. Error
  messages never repeat a connection string.
- **Health check.** `GET /api/v1/health` reports the API and PostgreSQL. The database check has
  its own time limit and never runs more than one query at a time, even when PostgreSQL hangs.
- **One error format** with stable machine-readable codes and an `X-Request-Id` on every
  response, including requests rejected before routing (malformed JSON, body too large).
- **Structured logs** (JSON in production) that record the request path and query parameter
  names, never query values, headers, cookies or connection strings.
- **Transaction helper** for later modules: retries a transaction that PostgreSQL aborted because
  of a deadlock or serialization conflict, and reports `SERVICE_BUSY` when a lock wait times out.
- **System status page.** The web app checks the API response at runtime and shows a clear
  Vietnamese message instead of crashing when the API is down or answers unexpectedly.
- **Database schema and migrations (M2).** Users, courts, maintenance, prices, holidays, settings,
  bookings, payments, booking history and idempotency keys. The rules that matter most are
  enforced by PostgreSQL itself, whatever writes the data: an exclusion constraint makes two
  bookings of the same court at the same time impossible, CHECK constraints guard amounts,
  times, status fields and required text, and a trigger keeps the payment ledger append-only. See
  [docs/database.md](docs/database.md).
- **Demo data.** `pnpm db:seed` loads the default settings, 6 courts, the demo price list, the 2027
  public holidays, one account per role and sample bookings in all 7 statuses. It only adds what
  is missing, so it is safe to run again.
- **Tests and CI.** Unit and component tests, API end-to-end tests against a real PostgreSQL in a
  separate `*_test` database (covering each database rule and two transactions racing for the
  same court), and a GitHub Actions workflow running all checks, migrations and the seed.

## Design goals (planned)

The full product is designed around these goals; the modules that deliver them are not built yet:

- **No double booking, even under concurrency:** the exclusion constraint above as the last line
  of defence, row locks taken in a fixed order and the transaction helper.
- **Money handled like money:** append-only ledgers, idempotent write endpoints, payment results
  accepted only from signed gateway callbacks or reconciliation, never from a browser redirect.

## Tech stack

| Layer   | Technology                                                               |
| ------- | ------------------------------------------------------------------------ |
| Web     | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui |
| API     | NestJS 12 (CommonJS), TypeScript, class-validator, Swagger / OpenAPI     |
| Data    | PostgreSQL 17, Prisma ORM 7 with the `pg` driver adapter                 |
| Quality | ESLint, Prettier, Jest, Supertest, Testing Library, GitHub Actions       |
| Tooling | Node.js 26 LTS, pnpm 12 workspaces, Docker Compose                       |

## Architecture

A **modular monolith** in a pnpm monorepo: one API process organised in business modules, one web
application, one PostgreSQL database.

```
courthub/
├── apps/
│   ├── api/                  NestJS REST API
│   │   ├── prisma/           Prisma schema and migrations (with hand-written SQL rules)
│   │   ├── src/
│   │   │   ├── bootstrap/    HTTP setup shared by main.ts and tests (prefix, Swagger, logger)
│   │   │   ├── common/       auth decorators and guards, errors, logging, validation, Swagger
│   │   │   ├── config/       environment validation and typed configuration
│   │   │   ├── database/     seed (demo and reference data)
│   │   │   ├── modules/      business modules: health, users, auth (courts, bookings planned)
│   │   │   └── prisma/       PrismaService
│   │   └── test/             end-to-end tests (HTTP + real PostgreSQL test database)
│   └── web/                  Next.js application
│       └── src/
│           ├── app/          routes, layout, design tokens (globals.css)
│           ├── components/   ui/ (shadcn/ui based), brand/, layout/, auth/, providers/
│           ├── features/     feature code: auth, account, admin, admin-users,
│           │                 facility-settings, system-status
│           └── lib/          API client, session (auth/), forms, error messages, formatting
├── docker/postgres/initdb/   creates the test database when the data volume is new
├── docs/                     database, design system and setup guides
├── scripts/                  developer scripts (env setup)
└── docker-compose.yml        local PostgreSQL
```

The browser only talks to the web origin. Next.js forwards `/api/*` to the API, so cookies stay
first-party and the API does not need to be exposed with permissive CORS.

## API conventions

- Base path: `/api/v1`. Interactive documentation: `/api/docs` (OpenAPI JSON at `/api/docs-json`).
- Every response carries an `X-Request-Id` header; error bodies repeat the same value in
  `requestId`. A well-formed id sent by the caller (letters, digits, `.`, `_`, `-`, up to 64
  characters) is reused, anything else is replaced by a new UUID.
- Every error has the same shape:

```json
{
  "statusCode": 503,
  "code": "SERVICE_UNAVAILABLE",
  "message": "A required dependency is unavailable",
  "details": { "checks": { "database": { "status": "down" } } },
  "requestId": "3f0c8f5e-2b1d-4b7a-9a43-7d0c2f1e9b6a",
  "timestamp": "2027-01-05T10:00:00.000Z"
}
```

`code` is stable and is what clients react to; the web app maps it to a Vietnamese message.
Unexpected errors return `500 INTERNAL_ERROR` without internal details; the stack trace is logged.

### Authentication

| Endpoint               | Purpose                                               |
| ---------------------- | ----------------------------------------------------- |
| `POST /auth/register`  | Create a customer account and sign in                 |
| `POST /auth/login`     | Sign in with email and password                       |
| `POST /auth/refresh`   | New access token from the refresh cookie (rotates it) |
| `POST /auth/logout`    | Sign this browser out                                 |
| `GET /me`, `PATCH /me` | Profile of the signed-in user; change name and phone  |
| `PATCH /me/password`   | Change the password; other devices are signed out     |

Protected endpoints expect `Authorization: Bearer <access token>`. The `/auth/*` endpoints use
the refresh cookie and therefore also require an `Origin` listed in `APP_ORIGINS`. Swagger UI
documents every status code with the exact error body. How sessions, rotation and roles work is
described in [docs/authentication.md](docs/authentication.md).

### Administration

| Endpoint                        | Roles        | Purpose                                     |
| ------------------------------- | ------------ | ------------------------------------------- |
| `GET /admin/users`              | Admin        | List accounts: `q`, `role`, `status`, pages |
| `GET /admin/users/:id`          | Admin        | One account                                 |
| `POST /admin/users`             | Admin        | Create a staff account                      |
| `PATCH /admin/users/:id/role`   | Admin        | Change the role                             |
| `PATCH /admin/users/:id/status` | Admin        | Lock or unlock                              |
| `GET /admin/customers?phone=`   | Staff, Admin | Find a customer by full phone number        |
| `GET /admin/settings`           | Admin        | Facility settings                           |
| `PATCH /admin/settings`         | Admin        | Change facility settings                    |

Rules, error codes, locking and concurrency are described in
[docs/administration.md](docs/administration.md).

### Online booking

| Endpoint               | Roles     | Purpose                                                   |
| ---------------------- | --------- | --------------------------------------------------------- |
| `GET /availability`    | signed in | Free time of the active courts on a date (`date`, pages)  |
| `POST /pricing/quote`  | signed in | Price of a slot, with the booking terms and a fingerprint |
| `POST /bookings`       | Customer  | Book a slot; requires an `Idempotency-Key` header         |
| `GET /me/bookings`     | Customer  | Own bookings, newest first (`status`, pages)              |
| `GET /me/bookings/:id` | Customer  | One own booking with its status history                   |

Request and response examples, every error code, the retry rules and the transaction design are
in [docs/bookings.md](docs/bookings.md).

## Getting started

### Prerequisites

- Node.js 26
- pnpm. The repository pins pnpm 12.29.0 in `package.json` (`packageManager`); a recent global
  pnpm (for example 10.x) switches to that version inside the repository. Check with `pnpm -v`
  in the repository folder; if it does not print 12.29.0, run
  `npm install --global pnpm@12.29.0`.
- Docker Desktop (or Docker Engine with the Compose plugin)
- Git

Windows users: see the step-by-step guide in [docs/setup-windows.md](docs/setup-windows.md).

### Run locally

```bash
pnpm install          # install all workspace dependencies
pnpm setup:env        # create .env files from the templates (random local DB password)
pnpm db:up            # start PostgreSQL in Docker
pnpm db:setup         # create the tables (migrations) and load the demo data
pnpm dev              # start the API (port 4000) and the web app (port 3000)
```

PostgreSQL is published on port 5432 of your computer by default. If another PostgreSQL already
uses that port, pick a free one **before the first `pnpm db:up`**:
`pnpm setup:env --db-port 5433`.

| URL                                 | What                                   |
| ----------------------------------- | -------------------------------------- |
| http://localhost:3000               | Web app                                |
| http://localhost:3000/login         | Sign in (demo accounts below)          |
| http://localhost:3000/register      | Create a customer account              |
| http://localhost:3000/account       | Profile and password (signed-in users) |
| http://localhost:3000/admin         | Admin area (staff and admins)          |
| http://localhost:4000/api/v1/health | API health check                       |
| http://localhost:4000/api/docs      | Swagger UI                             |

### Configuration

Each app reads its own `.env` file; the committed `.env.example` files document every variable.

| File            | Used by              | Main variables                                                                                                                                                       |
| --------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.env`          | `docker-compose.yml` | `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT`                                                                                                 |
| `apps/api/.env` | API, seed, e2e tests | `DATABASE_URL`, `TEST_DATABASE_URL`, `SEED_DEMO_PASSWORD`, `JWT_ACCESS_SECRET`, `APP_ORIGINS`, `TRUST_PROXY`, `BOOKING_EXPIRY_INTERVAL_SECONDS`, `PORT`, `LOG_LEVEL` |
| `apps/web/.env` | Web app              | `API_INTERNAL_URL`, `NEXT_TELEMETRY_DISABLED`                                                                                                                        |

`TEST_DATABASE_URL` is used only by `pnpm test:e2e`. It must name a database ending in `_test`
that differs from `DATABASE_URL`; the tests refuse to start otherwise. `NEXT_TELEMETRY_DISABLED=1`
turns off the anonymous usage data that Next.js otherwise sends during `next dev` and
`next build`; it applies to this project only.

`SEED_DEMO_PASSWORD` is the password of the demo accounts that `pnpm db:seed` creates
(`admin@courthub.test`, `staff@courthub.test`, `customer@courthub.test`); `pnpm setup:env`
generates a random one. The seed refuses to run with `NODE_ENV=production`.

`JWT_ACCESS_SECRET` signs the access tokens (at least 32 characters; `pnpm setup:env`
generates one). `APP_ORIGINS` lists the web origins allowed to call the cookie endpoints
`/api/v1/auth/*`. `TRUST_PROXY` says which proxies may report the client IP used by the rate
limits; the default `loopback` fits the Next.js server forwarding `/api/*` on the same machine.

`BOOKING_EXPIRY_INTERVAL_SECONDS` (default 60, `0` = off) is how often the API marks unpaid holds
`EXPIRED` and deletes idempotency keys older than 24 hours; see
[docs/bookings.md](docs/bookings.md#the-job).

After pulling a version that adds variables, `pnpm setup:env --add-missing` appends the new ones
to your existing `.env` files (generating secrets where needed) without touching the others.

The API validates its configuration at startup and refuses to start, listing every invalid
variable, when something is missing or malformed. Error messages never repeat a secret.

## Database

```bash
pnpm db:migrate       # apply pending migrations (prisma migrate deploy); never deletes data
pnpm db:seed          # add the reference and demo data that is missing
pnpm db:setup         # both of the above
pnpm db:status        # which migrations are applied
pnpm db:check         # fail if the database and prisma/schema.prisma disagree
```

How the schema is organised, every hand-written rule and the workflow for the next migration are
in [docs/database.md](docs/database.md).

## Quality checks

```bash
pnpm format:check     # Prettier
pnpm lint             # ESLint (type-aware rules on the API)
pnpm typecheck        # TypeScript, strict mode
pnpm test             # unit and component tests
pnpm test:e2e         # API end-to-end tests (needs PostgreSQL running; uses TEST_DATABASE_URL)
pnpm build            # production builds of both apps
pnpm check            # all of the above except the e2e tests
```

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs all of these steps,
including the end-to-end tests against a PostgreSQL service container, then applies the
migrations to an empty database, checks them against `schema.prisma` and runs the seed twice, on
every push to `main` and on every pull request.

## Roadmap

| Module  | Scope                                                             | Status    |
| ------- | ----------------------------------------------------------------- | --------- |
| M1      | Project foundation                                                | Done      |
| M2      | Database schema, migrations and demo data                         | Done      |
| M3      | Authentication (JWT access + rotating refresh tokens) and roles   | Done      |
| M4      | User management, customer lookup and facility settings            | Done      |
| M5      | Courts, maintenance, price table, holidays and price quotes       | Done      |
| M6      | Booking engine: availability, online booking with a hold, expiry  | Done      |
| M7      | Customer booking screens: date, grid, confirmation, my bookings   | In review |
| M8      | Front-desk operations, extra time                                 | Planned   |
| M9      | CourtHub wallet, VNPay sandbox, combined payments, reconciliation | Planned   |
| M10     | Reports                                                           | Planned   |
| M11–M13 | Customer and admin interfaces                                     | Planned   |
| M14     | Quality hardening and deployment                                  | Planned   |

## License

No license has been chosen yet; all rights reserved by the author until one is added.
Third-party components keep their own licenses, listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
