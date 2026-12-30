# Setting up CourtHub on Windows

## Environment

| Item     | Written for                                                                     |
| -------- | ------------------------------------------------------------------------------- |
| OS       | Windows 11 (Home or Pro), 64-bit                                                |
| Shell    | Windows PowerShell 5.1 (built into Windows); PowerShell 7 also works            |
| Node.js  | 26.x (`package.json` accepts `>=26.0.0 <27.0.0`)                                |
| pnpm     | the repository pins 12.29.0 in `package.json` → `packageManager` (see step 1)   |
| Docker   | Docker Desktop with the WSL 2 backend (PostgreSQL 17 runs in a container)       |
| Database | host port 5432 by default; any free port (for example 5433) can be chosen below |

**Verification status:** the project checks (`pnpm check`, `pnpm test:e2e`) have been run on
Linux. The Windows-specific steps in this guide have not yet been run end to end on Windows;
please report any step that does not work as written.

PowerShell 5.1 notes used throughout this guide:

- Run one command per line. `&&` between commands only exists in PowerShell 7.
- `curl` is an alias of `Invoke-WebRequest` in PowerShell 5.1 and does not accept curl options.
  Type `curl.exe` for the real curl that ships with Windows, or use `Invoke-RestMethod`.

## 1. Install the tools

| Tool            | How                                                                                 | Check                    |
| --------------- | ----------------------------------------------------------------------------------- | ------------------------ |
| Git for Windows | https://git-scm.com/download/win (default options are fine)                         | `git --version`          |
| Node.js 26      | Windows installer (`.msi`) from https://nodejs.org                                  | `node -v` → `v26.x`      |
| pnpm            | `npm install --global pnpm` (skip if pnpm is already installed)                     | see below                |
| Docker Desktop  | https://www.docker.com/products/docker-desktop/ , enable the WSL 2 backend          | `docker compose version` |
| VS Code         | https://code.visualstudio.com/ , then accept the recommended extensions of the repo |                          |

**pnpm version.** The `packageManager` field of `package.json` names `pnpm@12.29.0`. A recent
global pnpm (for example 10.x) reads that field and runs 12.29.0 for this project only, so the
global version usually does not need to change. Check it from the repository folder (after
step 2):

```powershell
pnpm -v                  # inside courthub → expected 12.29.0
```

If it prints another version, install the pinned one globally:
`npm install --global pnpm@12.29.0`.

Line endings: the repository forces LF through `.gitattributes`, so Git's line-ending option does
not matter for this project.

**"running scripts is disabled on this system".** PowerShell blocks the `pnpm.ps1` launcher under
the default execution policy. Either type `pnpm.cmd` instead of `pnpm` (no setting changes), or
allow signed and local scripts for your own user once:

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

Run the terminal as a normal user. Administrator rights are not needed for any step, and files
created from an elevated terminal can later cause `EPERM` errors for your normal account.

## 2. Get the code and install dependencies

```powershell
cd $HOME\Projects        # any folder outside OneDrive, without special characters in the path
git clone <repository-url> courthub
cd courthub
pnpm install
```

## 3. Choose the database port, then configure

PostgreSQL in the container always listens on 5432. `POSTGRES_PORT` is the port on your computer
that forwards to it. Decide it **before the first `pnpm db:up`**. Check whether something on your
computer already listens on 5432:

```powershell
Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue
```

- No output: 5432 is free. Run `pnpm setup:env`.
- One or more lines (for example a PostgreSQL installed on Windows): use another port, such as
  5433, and check that one the same way. Then run `pnpm setup:env --db-port 5433`.

```powershell
pnpm setup:env                   # or: pnpm setup:env --db-port 5433
```

This creates `.env`, `apps\api\.env` and `apps\web\.env` with a random local password, the chosen
port in `POSTGRES_PORT`, matching `DATABASE_URL` and `TEST_DATABASE_URL` values, a random
`SEED_DEMO_PASSWORD` for the demo accounts and a random `JWT_ACCESS_SECRET` that signs the
sign-in tokens. It prints file names only, never a password or a secret, and it never
overwrites an existing file. If the files already exist and you need another port, edit
`POSTGRES_PORT` in `.env` and the port in both URLs of `apps\api\.env`, then run `pnpm db:up`
again: Docker recreates the container with the new port and keeps the data volume.

### Updating an existing checkout

When a new version adds environment variables (M3 added `JWT_ACCESS_SECRET`, `APP_ORIGINS` and
`TRUST_PROXY`), add them to your existing files without touching the values you already have:

```powershell
pnpm setup:env --add-missing
```

It lists the names it added (never the values) and leaves every existing line as it is.

M4 adds no environment variable and no migration: after `pnpm install`, `pnpm db:status` must
still report the two M2 migrations as applied and nothing pending.

M6 adds no migration either (it uses the `bookings`, `booking_status_histories` and
`idempotency_keys` tables of M2) and one optional variable, `BOOKING_EXPIRY_INTERVAL_SECONDS`
(default 60). `pnpm setup:env --add-missing` adds it to `apps\api\.env`; without it the API uses
the default. Existing data, the demo bookings included, is kept as it is: the first run of the job
after the update marks the holds that already ran out as `EXPIRED`.

## 4. Start the database

```powershell
pnpm db:up               # starts PostgreSQL 17 in Docker (Docker Desktop must be running)
docker compose ps        # the db service should become "healthy"
```

On the first start with an empty data volume the container also creates the end-to-end test
database (`courthub_test`, from `docker/postgres/initdb`). The tests never use the development
database `courthub`.

Then create the tables and load the demo data:

```powershell
pnpm db:setup            # = pnpm db:migrate (apply migrations) + pnpm db:seed (demo data)
```

`pnpm db:migrate` only applies migrations that are not applied yet and never deletes data.
`pnpm db:seed` only adds what is missing, so both commands are safe to run again. The demo
accounts are `admin@courthub.test`, `staff@courthub.test` and `customer@courthub.test`; their
password is `SEED_DEMO_PASSWORD` in `apps\api\.env`. See [database.md](database.md) for details.

## 5. Run the applications

```powershell
pnpm dev
```

- Web app: http://localhost:3000 — the "Trạng thái hệ thống" card should show three green
  "Hoạt động" badges.
- API health: http://localhost:4000/api/v1/health (or `curl.exe -i http://localhost:4000/api/v1/health`)
- Swagger UI: http://localhost:4000/api/docs
- Sign in: http://localhost:3000/login with a demo account (`customer@courthub.test`,
  `staff@courthub.test` or `admin@courthub.test`, password `SEED_DEMO_PASSWORD` from
  `apps\api\.env`). Customers land on the home page, staff and admins in the admin area.
- Book a court: sign in as the customer and open http://localhost:3000/booking. The demo customer
  already has one running hold right after `pnpm db:seed` (sample booking `DEMO07`) and may hold
  two at a time; a newly registered customer starts with none.

Stop with `Ctrl+C`. Stop the database with `pnpm db:down` (data is kept in the Docker volume).

## 6. Run the checks

```powershell
pnpm check               # format, lint, typecheck, unit tests, build
pnpm test:e2e            # API end-to-end tests (database must be running)
```

`pnpm test:e2e` connects only to `TEST_DATABASE_URL`. It stops before running any test when that
variable is missing, when its database name does not end with `_test`, or when it points to the
same database as `DATABASE_URL`. Each run creates its own temporary schema (`e2e_<time>_<random>`)
and drops only that schema at the end, so two runs at the same time do not interfere.

## Troubleshooting

**`Invalid environment configuration: DATABASE_URL ...`** — run `pnpm setup:env`, or fix the
variable named in the message. The message never repeats the URL itself, because it contains the
password.

**`Invalid environment configuration: JWT_ACCESS_SECRET ..., APP_ORIGINS ...`** — your
`apps\api\.env` was created before M3. Run `pnpm setup:env --add-missing`, then start the API
again. The API also refuses the example secret of `.env.example` and any secret shorter than 32
characters.

**Signing in answers "Yêu cầu không đến từ trang CourtHub nên đã bị chặn"
(`403 ORIGIN_NOT_ALLOWED`)** — the page was opened from an address that is not in `APP_ORIGINS`
(for example `http://127.0.0.1:3000` instead of `http://localhost:3000`). Open the web app at an
address from that list, or add the address you use (scheme, host and port, no trailing slash)
and restart the API.

**"Bạn thao tác quá nhanh" (`429 RATE_LIMITED`) after a few sign-in attempts** — sign-in allows
5 attempts per minute from one computer (sign-up 3). Wait one minute; the response header
`Retry-After` says how many seconds.

**Booking answers "Bạn đang có … lượt giữ chỗ chờ đặt cọc, là mức tối đa"
(`409 PENDING_LIMIT_REACHED`)** — the customer already holds `maxPendingPerCustomer` courts (2 in
the demo settings). Holds end after `holdMinutes` (10); wait, book with another customer account,
or raise the limit in "Cài đặt" as an admin. Deposits cannot be paid yet, so every hold ends.

**Bookings stay "Chờ đặt cọc" after their hold ended** — the expiry job runs inside the API every
`BOOKING_EXPIRY_INTERVAL_SECONDS` (60). The page already shows the hold as ended and the slot is
free again; if the status never changes, check that the variable is not `0` and look for
`Booking expiry job failed` in the API output.

**`SEED_DEMO_PASSWORD is not set` when running `pnpm db:seed`** — your `apps\api\.env` was
created before this variable existed. Add a line `SEED_DEMO_PASSWORD=` followed by a password you
choose (at least 8 characters with letters and digits).

**`TEST_DATABASE_URL is not set` when running `pnpm test:e2e`** — your `apps\api\.env` was
created before this variable existed. Add a line that copies `DATABASE_URL` and only changes the
database name, for example `.../courthub?schema=public` → `.../courthub_test?schema=public`.

**`database "courthub_test" does not exist`** — the data volume was created before the test
database script existed (scripts in `docker/postgres/initdb` only run for an empty volume).
Create it once; existing data is not touched (the single quotes keep PowerShell from expanding
the variables, which are read inside the container):

```powershell
docker compose exec db sh -c 'createdb -U $POSTGRES_USER ${POSTGRES_DB}_test'
```

**`pnpm db:up` fails with "ports are not available" or "port is already allocated"** — another
program uses `POSTGRES_PORT`. Choose a free port as in step 3.

**`password authentication failed for user "courthub"`** — two common causes:

1. The API reached a different PostgreSQL (for example one installed on Windows on port 5432)
   instead of the container. Check `POSTGRES_PORT` in `.env` against the port in
   `apps\api\.env`, and choose a free port as in step 3.
2. The data volume was created with an older password. PostgreSQL keeps the password from the
   first start; changing `.env` later does not change it. Keep your data and either put the old
   password back into `.env` and both URLs of `apps\api\.env`, or set the database password to
   the value now in `.env` from inside the container (the password is typed at a hidden prompt):

   ```powershell
   docker compose exec db psql -U courthub -d courthub
   ```

   Then, at the `courthub=#` prompt, run `\password courthub`, enter the value of
   `POSTGRES_PASSWORD` from `.env` twice, and leave with `\q`.

   Deleting the volume (`docker compose down -v`) also "fixes" this, but it permanently deletes
   every local database, including the test database. Use it only when you really want to start
   from an empty database.

**Health returns 503, the card shows the database as "Không phản hồi"** — start Docker Desktop,
then `pnpm db:up`; read `pnpm db:logs`.

**The card shows the API as "Không phản hồi"** — the API is not running or crashed: read the
terminal of `pnpm dev`.

**The card shows "Máy chủ trả về dữ liệu không hợp lệ"** — something answered on the API address
with data in an unexpected format, for example another program on port 4000. Check `PORT` in
`apps\api\.env` and `API_INTERNAL_URL` in `apps\web\.env`.

**`EADDRINUSE: address already in use :::4000` or `:3000`** — another process uses the port;
close it or change `PORT` (API) and `API_INTERNAL_URL` (web) together.

**`EPERM: operation not permitted` during `pnpm install` or `pnpm dev`** — usually a file locked
by another process. Stop `pnpm dev` and other terminals running in the project, close the project
in editors that keep files open, wait for antivirus or OneDrive sync to finish (or move the
project out of a OneDrive folder), then run the command again. Running as Administrator is not the
fix.
