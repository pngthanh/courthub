# Database

CourtHub stores everything in one PostgreSQL database (version 17 in Docker and CI; 14 or newer is
required). The schema is described in [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma)
and created by the migrations in [`apps/api/prisma/migrations`](../apps/api/prisma/migrations).

Some rules cannot be expressed in `schema.prisma` (CHECK and exclusion constraints, partial
indexes, a trigger, a helper function). They are written in SQL in the migrations and are listed
[below](#rules-enforced-by-the-database). They protect the data whatever writes
it: the API, a background job, a script or someone in `psql`.

## Tables

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "signs in with"
    users ||--o{ idempotency_keys : "sends"
    users |o--o{ bookings : "is the customer of"
    users ||--o{ bookings : "creates or cancels"
    users |o--o{ payments : "records"
    users |o--o{ booking_status_histories : "changes"
    users ||--o{ court_maintenances : "schedules"
    users |o--o{ facility_settings : "last updated"
    courts ||--o{ bookings : "is booked by"
    courts ||--o{ court_maintenances : "is closed by"
    bookings ||--o{ payments : "is paid by"
    bookings ||--|{ booking_status_histories : "has"
    payments |o--o{ payments : "is corrected by"
    refresh_tokens |o--o| refresh_tokens : "is replaced by"

    users {
        uuid id PK
        varchar email UK "lower case"
        varchar phone UK "0 + 9 digits"
        text password_hash "Argon2id"
        role role "CUSTOMER, STAFF, ADMIN"
        user_status status "ACTIVE, LOCKED"
        int token_version
    }
    refresh_tokens {
        uuid id PK
        uuid user_id FK
        char token_hash UK "SHA-256, hex"
        uuid family_id
        uuid replaced_by_id FK,UK
        timestamptz expires_at
        timestamptz revoked_at
        token_revoke_reason revoked_reason
    }
    facility_settings {
        smallint id PK "always 1"
        varchar timezone "Asia/Ho_Chi_Minh"
        smallint open_minute "05:00 = 300"
        smallint close_minute "23:00 = 1380"
        smallint deposit_percent
        smallint hold_minutes
        smallint cancel_cutoff_hours
        uuid updated_by FK
    }
    courts {
        uuid id PK
        varchar code UK
        varchar name
        court_status status
        smallint sort_order
    }
    court_maintenances {
        uuid id PK
        uuid court_id FK
        timestamptz start_at
        timestamptz end_at
        uuid created_by FK
        timestamptz cancelled_at
    }
    price_rules {
        uuid id PK
        day_type day_type "WEEKDAY, WEEKEND, HOLIDAY"
        smallint start_minute
        smallint end_minute
        int price_per_hour "dong"
    }
    holidays {
        date date PK
        varchar name
    }
    bookings {
        uuid id PK
        varchar code UK
        uuid court_id FK
        uuid customer_id FK "null for walk-ins"
        timestamptz start_at
        timestamptz end_at
        booking_status status "7 statuses"
        booking_source source "ONLINE, COUNTER"
        int total_amount "dong"
        int deposit_amount
        int paid_amount
        jsonb pricing_snapshot
        timestamptz hold_expires_at
        uuid created_by FK
        uuid cancelled_by FK
    }
    payments {
        uuid id PK
        uuid booking_id FK
        payment_kind kind
        payment_method method
        int amount "always > 0"
        uuid reverses_payment_id FK
        uuid recorded_by FK
    }
    booking_status_histories {
        bigint id PK
        uuid booking_id FK
        booking_status from_status
        booking_status to_status
        actor_type actor_type "USER, SYSTEM"
        uuid changed_by FK
        varchar reason_code
    }
    idempotency_keys {
        uuid user_id PK,FK
        varchar key PK
        char request_hash
        smallint response_status
        jsonb response_body
        timestamptz expires_at
    }
```

The diagram shows the main columns; `schema.prisma` has all of them.

| Table                      | Holds                                                                  |
| -------------------------- | ---------------------------------------------------------------------- |
| `users`                    | Accounts of customers, staff and admins                                |
| `refresh_tokens`           | Hashes of refresh tokens, chained by rotation (`family_id`)            |
| `facility_settings`        | The single row of facility parameters (hours, limits, deposit, hold)   |
| `courts`                   | Courts and whether they can be booked                                  |
| `court_maintenances`       | Times when a court is closed                                           |
| `price_rules`              | Price per hour by day type and time band                               |
| `holidays`                 | Dates priced as holidays                                               |
| `bookings`                 | Bookings with the price and policy that applied when they were made    |
| `payments`                 | Append-only ledger of money received and refunded per booking          |
| `booking_status_histories` | Every status change of a booking, by a user or by the system           |
| `idempotency_keys`         | Results of write requests, so a repeated request is not executed twice |

Tables for the wallet and the VNPay sandbox payments arrive later, in their own migrations.

## Conventions

- **Names:** tables and columns in `snake_case` (mapped from camelCase in `schema.prisma`), enum
  types too (`booking_status`). Constraint names end with `_check`, `_no_overlap`, `_key`,
  `_fkey` or `_idx`, so an error message says which rule failed.
- **Keys:** `uuid` generated by PostgreSQL (`gen_random_uuid()`). The status history uses a
  `bigint` sequence instead: its rows are only reached through their booking, and the sequence
  keeps them in the order they were written.
- **Time:** `timestamptz` with millisecond precision, stored in UTC. The business time zone is
  `Asia/Ho_Chi_Minh` (UTC+7, no daylight saving), fixed by a CHECK on `facility_settings`.
  Bookings and maintenance start and end on a 30-minute grid.
- **Money:** whole Vietnamese dong in `integer` columns. No floating point anywhere.
- **Deleting:** foreign keys refuse to delete a row that others point to (`ON DELETE RESTRICT`).
  Only a user's refresh tokens and idempotency keys go with the user (`CASCADE`). Courts and
  accounts are deactivated, never deleted, once they have history.

- **Row locks:** writers take row locks in one global order — idempotency key, settings row,
  user rows, court, booking, by id within a type — so two transactions never wait for each other
  in a circle. Which module locks what is listed in
  [administration.md](administration.md#lock-contract-for-later-modules) (settings and users,
  M4), [authentication.md](authentication.md#locks-and-time) (sessions, M3),
  [courts-and-pricing.md](courts-and-pricing.md#locks) (courts and prices, M5) and
  [bookings.md](bookings.md#transaction-and-locks) (bookings and idempotency keys, M6).

## Rules enforced by the database

### No double booking

```sql
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_no_overlap" EXCLUDE USING gist (
  court_id WITH =,
  tstzrange(start_at, end_at, '[)') WITH &&
) WHERE (status IN ('PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_IN'));
```

Two bookings that hold a court (pending deposit, confirmed or checked in) can never share a moment
on the same court. `'[)'` makes 17:00–18:00 and 18:00–19:00 adjacent, not overlapping. Cancelled,
expired, no-show and completed bookings free their time. The check also runs on `UPDATE` and
between concurrent transactions: the second of two transactions inserting the same slot waits for
the first and then fails with SQLSTATE `23P01` if the first committed. The API (from the booking
module on) turns that error into a "slot already taken" response. `btree_gist` provides the
equality operators for `court_id` inside the GiST index.

Court maintenance windows and the price bands of one day type are kept apart the same way
(`court_maintenances_no_overlap`, `price_rules_no_overlap`).

### Append-only payment ledger

The trigger `payments_append_only` rejects every `UPDATE` and `DELETE` on `payments`, and
`payments_no_truncate` rejects `TRUNCATE` (SQLSTATE `23001`). A refund or a fix is a new row: a
`CORRECTION_REFUND` points to the payment it corrects (`reverses_payment_id`) and must give a
reason. The amount paid on a booking is the sum of collections minus refunds.

### Required text is never blank

`NOT NULL` and `IS NOT NULL` accept `''` and `'   '`. The function `is_not_blank(text)` returns
true when the text has at least one character that is not whitespace, using the same whitespace
characters as JavaScript's `String.prototype.trim()` (spaces, tabs, line breaks, no-break and other
Unicode spaces, byte order mark), so the database and the API agree on what blank means. It
returns false for NULL.

Every required text column without a format rule of its own has a
`<table>_<column>_not_blank_check`: `users.email`, `users.password_hash`, `users.full_name`,
`facility_settings.name`, `.address` and `.phone`, `courts.code` and `.name`,
`court_maintenances.reason`, `holidays.name`, `bookings.code` and `.contact_name`,
`idempotency_keys.key`. Columns with a format rule (phone numbers, hashes, reason codes, time zone)
reject blank text through that rule. Text is stored as written: the database does not trim it.
Optional text columns (notes, descriptions, references) keep accepting NULL.

### CHECK constraints

Each name below is the middle part of the constraint name: `amount` on `payments` is
`payments_amount_check`. The `not_blank` checks of the previous section are not repeated here.

- **`users`:** `email_lowercase`; `phone_format` (`0` + 9 digits); `token_version` (≥ 0).
- **`refresh_tokens`:** `token_hash_format` (64 hex digits); `revoked_together` (revocation time
  and reason both set or both empty); `not_self_replaced`.
- **`facility_settings`:** `single_row` (id = 1); `timezone`; `opening_hours` (30-minute grid,
  open before close); `duration` (30–360 minutes, minimum ≤ maximum); `min_lead` (0–1440
  minutes); `max_advance` (1–60 days); `max_pending` (1–5); `deposit_percent` (10–100);
  `hold_minutes` (5–30); `cancel_cutoff` (0–168 hours); `early_check_in` and `no_show_grace`
  (0–60 minutes).
- **`courts`:** `sort_order` (≥ 0).
- **`court_maintenances`:** `time_range` (end after start); `time_step` (30-minute grid).
- **`price_rules`:** `time_range` (30-minute grid within one day); `price` (> 0, multiple of
  1,000 đ).
- **`bookings`:** `time_range`; `time_step`; `contact_phone_format`; `online_customer` (an online
  booking has a customer); `total_amount` (> 0); `deposit_amount` and `paid_amount` (between 0 and
  the total); `completed_paid` (completed means fully paid); `refund_percent` (0–100);
  `cancel_deadline` (not after the start); `pending_hold` (a pending booking has a hold);
  `hold_source` (only online bookings have one); `hold_before_start`; `checked_in_at` (set exactly
  for CHECKED_IN and COMPLETED); `checked_out_at` (set exactly for COMPLETED, not before the
  check-in); `cancellation` (time, category and canceller set exactly for CANCELLED);
  `cancel_note` (a note that is not blank is required for the category OTHER).
- **`payments`:** `amount` (> 0); `correction_target` (a correction, and only a correction,
  points to a payment); `correction_reason` (a correction has a reason that is not blank);
  `not_self_reversing`.
- **`booking_status_histories`:** `actor` (a system change has no user, a user change has one);
  `transition` (the status changes); `reason_code` (an upper-case code).
- **`idempotency_keys`:** `request_hash_format`; `response` (status and body together, only 2xx
  responses are stored); `expiry` (after creation). Used by `POST /bookings` since M6, with a TTL
  of 24 hours and a cleanup job ([bookings.md](bookings.md#idempotency)).

The 30-minute grid is checked with `mod(extract(epoch FROM start_at), 1800) = 0`, which also
rejects fractional seconds (`17:00:00.400`). Rules that depend on the current settings (booking
duration limits, how far ahead one may book) are checked by the API, because the settings can
change after a booking was made.

### Indexes

Besides primary keys, unique keys and foreign-key indexes: `bookings(start_at)` for the schedule,
`bookings(customer_id, start_at DESC)` for a customer's history, `bookings(contact_phone)` for the
front desk, and three partial indexes for the background jobs and the hold limit:
`bookings(customer_id)` and `bookings(hold_expires_at)` where `status = 'PENDING_DEPOSIT'`,
`bookings(end_at)` where `status = 'CONFIRMED'`.

## Migrations

Commands run from the repository root and use `DATABASE_URL` from `apps/api/.env`.

| Command           | What it does                                                                          |
| ----------------- | ------------------------------------------------------------------------------------- |
| `pnpm db:migrate` | Applies the migrations not applied yet (`prisma migrate deploy`). Never deletes data. |
| `pnpm db:status`  | Lists applied and pending migrations.                                                 |
| `pnpm db:check`   | Fails when migrations are pending or the database and `schema.prisma` differ.         |
| `pnpm db:seed`    | Adds the reference and demo data that is missing (see [Seed data](#seed-data)).       |
| `pnpm db:setup`   | `db:migrate`, then `db:seed`.                                                         |

`db:migrate` creates the database named in `DATABASE_URL` when it does not exist yet.

### Writing the next migration

1. Change `apps/api/prisma/schema.prisma`.
2. Generate the SQL without applying it:
   `pnpm --filter @courthub/api exec prisma migrate dev --create-only --name <what_changed>`.
   Prisma compares the database with the schema in a temporary "shadow" database, so the
   database user needs the right to create databases (the Docker user has it).
3. Read the generated `migration.sql`. Add any rule `schema.prisma` cannot express at the end,
   each statement ending with a semicolon, and keep semicolons out of SQL comments (some tools
   split scripts on every semicolon). A new required text column gets a
   `<table>_<column>_not_blank_check` built on `is_not_blank`.
4. Apply it with `pnpm --filter @courthub/api exec prisma migrate dev`, then run `pnpm db:check`.
5. Commit the schema and the migration folder together.

Prisma leaves objects it does not model out of its comparison, so later migrations do not drop
the hand-written rules (this was checked when the schema was created: adding a column produced a
single `ALTER TABLE … ADD COLUMN`). Still read every generated migration: a statement that drops
and recreates a table, or changes a column a rule refers to, needs the rule written again.

Never edit a migration that has been applied to any database; fix forward with a new one. To
change a rule, the new migration drops the constraint and adds it again under the same name, in
one `ALTER TABLE` (see `20261213114853_reject_blank_text`). PostgreSQL checks a new or changed
rule against the rows already stored: if one breaks it, the migration fails and changes nothing,
so look for such rows with a `SELECT` before applying it to a database that holds data.

### Starting over on a throwaway database

`prisma migrate reset` deletes every table and row of the database it points to. Use it only on a
database whose content you do not need, for example by pointing `DATABASE_URL` at a scratch
database for one command, then run `pnpm db:seed`.

## Seed data

`pnpm db:seed` builds the API and runs `dist/database/seed/main.js`
(source: [`apps/api/src/database/seed`](../apps/api/src/database/seed)). It adds:

- the facility settings with the project defaults (05:00–23:00, 60–180 minutes, 30% deposit,
  10-minute hold, 24-hour cancellation cut-off);
- courts `C01`–`C06`;
- the demo price list: weekdays 60,000 đ/h before 16:00 and 100,000 đ/h from 16:00, weekends and
  holidays 100,000 đ/h;
- the public holidays of 2027 announced so far (admins add the rest);
- one account per role: `admin@courthub.test`, `staff@courthub.test`, `customer@courthub.test`,
  with the password from `SEED_DEMO_PASSWORD`;
- 8 sample bookings around the time of the run, with consistent payments and status history:

| Code     | Status          | What it shows                                                                          |
| -------- | --------------- | -------------------------------------------------------------------------------------- |
| `DEMO01` | EXPIRED         | A hold that ran out without a deposit (system change)                                  |
| `DEMO02` | COMPLETED       | Deposit online, check-in, rest paid in cash at check-out                               |
| `DEMO03` | NO_SHOW         | Confirmed, never checked in, marked by the system after the end time                   |
| `DEMO04` | CANCELLED       | Cancelled by the customer before the deadline, deposit refunded                        |
| `DEMO05` | CONFIRMED       | Online booking for tomorrow evening, deposit paid                                      |
| `DEMO06` | CONFIRMED       | Walk-in at the counter: a cash payment corrected and recorded again as a bank transfer |
| `DEMO07` | PENDING_DEPOSIT | Booked just now, the 10-minute hold is running                                         |
| `DEMO08` | CHECKED_IN      | On court now (outside opening hours: an evening booking in overtime)                   |

The seed only adds what is missing and never updates or deletes: settings, prices and accounts
changed in the application stay as they are, a day type that already has prices is left alone,
and an existing account keeps its password. Courts are added by code only when missing (an
Admin's edits, or a court set inactive, stay as they are). Holidays are loaded only into an empty
`holidays` table, so a holiday an Admin deleted is not brought back; to restore the demo
holidays on a demo database, delete every holiday and run the seed again. A sample booking whose court and time are already
taken by another booking is skipped. Each booking is written in one transaction with its payments
and history. The seed refuses to run when `NODE_ENV=production`.

## Tests

- Unit tests (`src/database/seed/*.spec.ts`) check the sample bookings against every database
  rule at different times of day, including after midnight and on holidays.
- End-to-end tests (`test/database-schema.e2e-spec.ts`, `test/seed.e2e-spec.ts`) apply the
  migrations to a temporary schema of the test database, insert rows that break each rule with
  plain SQL and expect the named constraint to reject them, compare `is_not_blank` with
  JavaScript's `trim()` for every character of the Basic Multilingual Plane, race two transactions
  for the same slot, and run the seed twice.
- Upgrade tests (`test/migrations.e2e-spec.ts`) apply the earlier migrations, add data, then apply
  the later ones: every row must stay, and a migration whose new rule is broken by stored data
  must fail as a whole and leave the database unchanged.
