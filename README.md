# CourtHub

CourtHub is a booking and facility management system for badminton courts. Players book and pay
for a court in a few steps. Staff run the front desk from a live schedule grid, and owners follow
revenue and court utilization.

> **Status:** under active development. The project foundation (M1) and the database schema (M2)
> exist today: there is no booking, payment or reporting feature yet. Those are built module by module; see the
> [roadmap](#roadmap). By design, CourtHub will never process real money: online payments are
> planned against the VNPay **sandbox** and a demo wallet.

## What works today (M1–M2)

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
- **Role-based access** for players, staff and owners, with short-lived access tokens.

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
│   │   │   ├── common/       errors, logging, validation, database helpers
│   │   │   ├── config/       environment validation and typed configuration
│   │   │   ├── database/     seed (demo and reference data)
│   │   │   ├── modules/      business modules (health today; auth, courts, bookings planned)
│   │   │   └── prisma/       PrismaService
│   │   └── test/             end-to-end tests (HTTP + real PostgreSQL test database)
│   └── web/                  Next.js application
│       └── src/
│           ├── app/          routes, layout, design tokens (globals.css)
│           ├── components/   ui/ (shadcn/ui based), brand/, providers/
│           ├── features/     feature code (system-status today)
│           └── lib/          API client, error messages, formatting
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

| URL                                 | What             |
| ----------------------------------- | ---------------- |
| http://localhost:3000               | Web app          |
| http://localhost:4000/api/v1/health | API health check |
| http://localhost:4000/api/docs      | Swagger UI       |

### Configuration

Each app reads its own `.env` file; the committed `.env.example` files document every variable.

| File            | Used by              | Main variables                                                                 |
| --------------- | -------------------- | ------------------------------------------------------------------------------ |
| `.env`          | `docker-compose.yml` | `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT`           |
| `apps/api/.env` | API, seed, e2e tests | `DATABASE_URL`, `TEST_DATABASE_URL`, `SEED_DEMO_PASSWORD`, `PORT`, `LOG_LEVEL` |
| `apps/web/.env` | Web app              | `API_INTERNAL_URL`, `NEXT_TELEMETRY_DISABLED`                                  |

`TEST_DATABASE_URL` is used only by `pnpm test:e2e`. It must name a database ending in `_test`
that differs from `DATABASE_URL`; the tests refuse to start otherwise. `NEXT_TELEMETRY_DISABLED=1`
turns off the anonymous usage data that Next.js otherwise sends during `next dev` and
`next build`; it applies to this project only.

`SEED_DEMO_PASSWORD` is the password of the demo accounts that `pnpm db:seed` creates
(`admin@courthub.test`, `staff@courthub.test`, `customer@courthub.test`); `pnpm setup:env`
generates a random one. The seed refuses to run with `NODE_ENV=production`.

The API validates its configuration at startup and refuses to start, listing every invalid
variable, when something is missing or malformed.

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
| M1      | Project foundation                                                | In review |
| M2      | Database schema, migrations and demo data                         | In review |
| M3      | Authentication (JWT access + rotating refresh tokens) and roles   | Planned   |
| M4–M5   | Facility settings, courts, maintenance, pricing                   | Planned   |
| M6–M8   | Booking engine, booking UI, front-desk operations, extra time     | Planned   |
| M9      | CourtHub wallet, VNPay sandbox, combined payments, reconciliation | Planned   |
| M10     | Reports                                                           | Planned   |
| M11–M13 | Customer and admin interfaces                                     | Planned   |
| M14     | Quality hardening and deployment                                  | Planned   |

## License

No license has been chosen yet; all rights reserved by the author until one is added.
Third-party components keep their own licenses, listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
