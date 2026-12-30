# Courts, maintenance, prices, holidays and quotes

Module M5. Admins manage the courts, close them for maintenance, keep the price list and the
holiday list, and anyone signed in can ask what a time slot costs. Nothing here creates, holds,
pays or changes a booking: online booking is M6, see [bookings.md](bookings.md).

All times are Vietnam time (`Asia/Ho_Chi_Minh`, UTC+7 all year). Business dates (a holiday, the
day of a quote) are calendar dates `YYYY-MM-DD`; instants are UTC `timestamptz`. Time ranges are
half-open, `[start, end)`: a range ending at 12:00 and one starting at 12:00 do not overlap.

## Who can do what

| Action                                                  | Customer | Staff | Admin |
| ------------------------------------------------------- | :------: | :---: | :---: |
| See courts and maintenance windows (incl. reasons)      |          |   ✓   |   ✓   |
| Add, edit, deactivate or reactivate a court             |          |       |   ✓   |
| Schedule or cancel maintenance                          |          |       |   ✓   |
| See and change the price list, see and change holidays  |          |       |   ✓   |
| Ask for a quote, read the bookable hours (`/pricing/*`) |    ✓     |   ✓   |   ✓   |

Visitors get `401` everywhere in this module. Every change re-checks the acting Admin inside its
transaction, after its locks (`users` row `FOR SHARE`): an Admin demoted or locked while the
request waited gets `403` and nothing is written. The author of a maintenance window is the
session user; the API refuses `createdById`, a role, a price, a day type, a total or a deposit
sent by the client (`400`, unknown fields are rejected). Text with a NUL character, which PostgreSQL
cannot store, is `400` as well, in every module.

## Endpoints

All under `/api/v1`, documented in Swagger (`/api/docs`) with every status they can answer.

| Method and path                                       | Roles        | Answers                                    |
| ----------------------------------------------------- | ------------ | ------------------------------------------ |
| `GET /admin/courts?q=&status=&page=`                  | Staff, Admin | 200 page, 400                              |
| `GET /admin/courts/:id`                               | Staff, Admin | 200, 404 (also for a malformed id)         |
| `POST /admin/courts`                                  | Admin        | 201, 400, 409 `COURT_CODE_TAKEN`           |
| `PATCH /admin/courts/:id`                             | Admin        | 200, 400, 404, 409 `CONFLICT` (stale form) |
| `PATCH /admin/courts/:id/status`                      | Admin        | 200, 400, 404, 409 `COURT_HAS_BOOKINGS`    |
| `GET /admin/maintenances?courtId=&date=&state=&page=` | Staff, Admin | 200 page, 400                              |
| `GET /admin/maintenances/:id`                         | Staff, Admin | 200, 404                                   |
| `POST /admin/maintenances`                            | Admin        | 201, 400, 404, 409, 422                    |
| `POST /admin/maintenances/:id/cancel`                 | Admin        | 200, 404, 409 `MAINTENANCE_ENDED`          |
| `GET /admin/price-rules`                              | Admin        | 200                                        |
| `PUT /admin/price-rules/:dayType`                     | Admin        | 200, 400, 409 `CONFLICT`, 422, 503         |
| `GET /admin/holidays?year=`                           | Admin        | 200, 400                                   |
| `POST /admin/holidays`                                | Admin        | 201, 400, 409 `HOLIDAY_EXISTS`             |
| `PATCH /admin/holidays/:date`                         | Admin        | 200, 400, 404                              |
| `DELETE /admin/holidays/:date`                        | Admin        | 204, 404                                   |
| `GET /pricing/hours`                                  | all roles    | 200                                        |
| `POST /pricing/quote`                                 | all roles    | 200, 400, 422                              |

Every changing endpoint may also answer `503 SERVICE_BUSY` when a row lock is held for more than
3 seconds; nothing is written then.

## Courts

- **Code:** 1–10 characters, `A–Z`, `0–9` and `-`, starting with a letter or digit, stored in
  upper case (`s-07` → `S-07`). Unique whatever the case. It is printed on bookings, so it
  **cannot be changed** after creation (`PATCH` refuses the field).
- **Name:** 1–50 characters after trimming and folding runs of spaces; **description:**
  optional, up to 500 characters, an empty value clears it; **sort order:** 0–32,767.
- **List order:** `sort_order`, then `code`, then `id`, so pages never repeat or skip a court.
  `q` searches code and name (`%` and `_` are taken literally).
- **No hard delete.** A court that is no longer used is set `INACTIVE`; its bookings and history
  stay. `INACTIVE` means "not bookable until further notice"; a closure for a known period is a
  maintenance window instead.
- **Stale forms:** an edit sends `expectedUpdatedAt`; if someone saved in between, the answer is
  `409 CONFLICT` and nothing is overwritten. An edit or status change that changes nothing writes
  nothing.

### Deactivation and the bookings that hold a court

Deactivation is refused (`409 COURT_HAS_BOOKINGS`, with the total and up to 50 bookings) while a
booking **holds** the court now or later:

- `CONFIRMED` or `CHECKED_IN` and not ended yet, or
- `PENDING_DEPOSIT` whose hold has not expired (`hold_expires_at` after the database time).

The database's own `bookings_no_overlap` exclusion constraint looks at the **status only**
(`PENDING_DEPOSIT`, `CONFIRMED`, `CHECKED_IN`): a `PENDING_DEPOSIT` booking whose hold ran out
still blocks the slot in PostgreSQL until it becomes `EXPIRED` (the M6 expiry job, or a new
booking of that slot, see [bookings.md](bookings.md#hold-expiry)). The business rule above reads
the clock, so such an expired hold does **not** keep a court from being deactivated or closed for
maintenance. M5 never changes a booking.

## Maintenance windows

- On the 30-minute grid, `end > start`, at most **31 days** long, ending at most **366 days**
  ahead; a window may cross midnight and may be scheduled on an `INACTIVE` court (repairs while
  closed). The reason is 1–255 characters after trimming; it is internal (staff and admins only).
- A window may **start no earlier than the current half hour** (`422 MAINTENANCE_IN_PAST`, with
  `earliestStartAt`): an urgent closure "from now" is possible, history cannot be invented.
- Refused while it overlaps another **non-cancelled** window of the same court
  (`409 MAINTENANCE_OVERLAP`, with those windows) or a booking that holds the court
  (`409 MAINTENANCE_BOOKING_CONFLICT`, with those bookings). Exact, partial, containing and
  contained overlaps are all refused; adjacent windows, other courts and cancelled windows are
  not. The exclusion constraint `court_maintenances_no_overlap` backs the rule up.
- **State** is derived from the database time: `SCHEDULED`, `IN_PROGRESS`, `COMPLETED`,
  `CANCELLED`. The `date` filter returns the windows that touch that Vietnam day
  (`start < day end` and `end > day start`).
- **Cancelling** sets `cancelled_at`; the window stays in the history. A scheduled or in-progress
  window can be cancelled (an in-progress one ends its closure now); a completed one cannot
  (`409 MAINTENANCE_ENDED`). Cancelling twice answers 200 with the first `cancelledAt`.

## Locks

Global order, by id within each type: **idempotency key → `facility_settings` → `users` →
`courts` → `bookings`**. Each transaction takes only what it needs, then reads the decision time
(`clock_timestamp()`) after its locks.

| Operation                     | Locks                                                        |
| ----------------------------- | ------------------------------------------------------------ |
| Court edit / status change    | actor `FOR SHARE` → court `FOR UPDATE`                       |
| Maintenance create            | actor `FOR SHARE` → court `FOR UPDATE`                       |
| Maintenance cancel            | actor `FOR SHARE` → court `FOR UPDATE` → window `FOR UPDATE` |
| Price list save               | settings `FOR UPDATE` → actor `FOR SHARE`                    |
| Opening-hours change (M4)     | settings `FOR UPDATE` → actor `FOR SHARE` → …                |
| Holiday add / rename / delete | settings `FOR UPDATE` → actor `FOR SHARE` (since M6)         |
| Booking (M6)                  | key → settings `FOR SHARE` → customer → court `FOR UPDATE`   |
| Quote, price list read        | none: one `REPEATABLE READ` snapshot                         |

Holidays took only the actor's lock in M5 (the date's unique key decides duplicates). Since M6
they take the settings row first like every other pricing writer, so a booking that holds the
settings `FOR SHARE` prices a date either before or after a holiday change, never in between.

### Contract for the booking writer (M6)

A booking is created with this sequence, in one transaction (implemented by `BookingsService`,
explained step by step in [bookings.md](bookings.md#transaction-and-locks)):

1. lock the idempotency key, if any;
2. read `facility_settings` `FOR SHARE` (waits for an hours or price change in progress);
3. lock the customer / actor row as needed;
4. lock the court row `FOR UPDATE` (`lockCourt` in `court-occupancy.ts`);
5. read the decision time, then re-check: the court is `ACTIVE`, no non-cancelled maintenance
   overlaps the slot, no booking holds the slot (`occupyingBookings`), the slot is within the
   opening hours and booking rules; then price it with `quotePrice` and insert it with the
   `pricing_snapshot`.

Because maintenance creation, court deactivation and booking creation all lock the same court row,
whichever comes second sees what the first committed: a window can never be scheduled over a
booking created at the same moment, and the reverse. The M5 e2e tests use a compliant stand-in
writer (`test/support/booking-writer.ts`) that can stop between two steps; since M6,
`booking-concurrency.e2e-spec.ts` races the real `POST /bookings` against these endpoints.

**Limits:** the guarantee holds only for writers that follow the sequence. The seed and manual
SQL do not take these locks; the exclusion constraints still stop two overlapping maintenance
windows or two overlapping holding bookings, but nothing in the database stops a booking inside a
maintenance window if a writer skips the court lock.

## Price list

- One list per day type (`WEEKDAY`, `WEEKEND`, `HOLIDAY`), saved **as a whole**
  (`PUT /admin/price-rules/:dayType` with all its bands); the other day types are not touched. A
  failed save changes nothing.
- A band: `startMinute` 0–1410 and `endMinute` 30–1440 on the 30-minute grid (`1440` = 24:00, as
  an end only), `start < end`; `pricePerHour` an integer number of đồng, 1,000–10,000,000, a
  multiple of 1,000. At most 48 bands; bands of a day type never overlap.
- Every day type must price **every minute of the opening hours** `[openMinute, closeMinute)`
  (`422 PRICE_TABLE_INCOMPLETE`, with the gaps). Bands outside the opening hours are allowed.
  The same check (`uncoveredDayTypes`, shared with M4) runs on the final state of both a price
  save and an opening-hours change.
- **Stale editors:** each day type has a `version`, the SHA-256 of its sorted bands. A save sends
  `expectedVersion`; anything saved in between, including a band that was only removed, gives
  `409 CONFLICT` with the current version. A save of the same bands writes nothing.
- **Concurrency:** a price save locks `facility_settings` `FOR UPDATE` first, as the hours change
  does, then re-reads the hours and the bands. Two saves, or a save and an hours change, run one
  after the other, and the second one checks what the first committed. Example: the hours change
  to 05:00–24:00 while an Admin saves holiday prices that stop at 23:00 — exactly one of the two
  is refused with `422`, and the final state always prices every bookable minute.

## Holidays

- A holiday is a Vietnam calendar date (PostgreSQL `DATE`, read back as `YYYY-MM-DD`, never as
  an instant) with a name of 1–100 characters. `2027-02-29` or `30/04/2027` is refused; one
  holiday per date (`409 HOLIDAY_EXISTS`).
- The list is by year (2000–2099; default: the current year in Vietnam). Holidays are renamed in
  place; to move one, delete it and add the new date.
- **Priority:** `HOLIDAY` > `WEEKEND` (Saturday, Sunday) > `WEEKDAY`. A holiday on a Saturday is
  priced with the holiday list.
- **Seed:** holidays are loaded only into an **empty** table, so a holiday an Admin deleted is not
  brought back by the next `pnpm db:seed`. To restore the demo list on a demo database, delete
  all holidays and run the seed again.

## Quotes

`POST /api/v1/pricing/quote` with `{ "date": "2027-01-06", "startTime": "15:30", "endTime":
"16:30" }` (`endTime` may be `24:00`). The API reads the settings, the holiday of that date and the
bands of its day type in one `REPEATABLE READ` snapshot: a quote during a price save sees the old
list or the new one, never a mix, and does not wait for the save.

Checked for a quote: the date (today in Vietnam up to 365 days ahead, `422
QUOTE_DATE_OUT_OF_RANGE`), the 30-minute grid and `end > start` (`400`), the opening hours (`422
OUTSIDE_OPENING_HOURS`), the minimum and maximum duration (`422 DURATION_OUT_OF_RANGE`), and a
complete, valid price list (`422 PRICE_TABLE_INCOMPLETE` / `PRICE_TABLE_INVALID`, never a price of
0). Checked **only when booking (M6):** the minimum lead time, the advance-booking window,
whether the court is free and active, and the pending-booking limit. A quote never holds or
guarantees a court. Since M6 the answer also carries `terms` (hold minutes, cancellation deadline,
refund percent) and a `fingerprint` that `POST /bookings` compares with the price it recomputes.

### Price function

`quotePrice` (`apps/api/src/modules/pricing/pricing.ts`) is pure: no database, network or clock,
it does not change its inputs, and business code never imports the seed. It walks the slot band by
band; each minute is priced exactly once.

- segment amount = minutes × pricePerHour / 60 (always a whole number on the 30-minute grid;
  checked);
- total = sum of the segments;
- deposit = `min(total, ceilDiv(total × depositPercent, 100000) × 1000)` — the deposit rounded
  **up** to the next 1,000 đ and never above the total;
- remaining = total − deposit. Every amount is checked against the database limit
  (2,147,483,647).

Examples with the demo prices (weekday 60,000 đ/h before 16:00, 100,000 đ/h after; weekend and
holiday 100,000 đ/h; deposit 30%):

| Slot                                                            | Segments                                            | Total   | Deposit | Rest    |
| --------------------------------------------------------------- | --------------------------------------------------- | ------- | ------- | ------- |
| Wednesday 15:30–16:30                                           | 30 min × 60,000 = 30,000; 30 min × 100,000 = 50,000 | 80,000  | 24,000  | 56,000  |
| Saturday 15:30–16:30                                            | 60 min × 100,000 = 100,000                          | 100,000 | 30,000  | 70,000  |
| Saturday that is a holiday, with a holiday price of 150,000 đ/h | 60 min × 150,000                                    | 150,000 | 45,000  | 105,000 |
| A total of 65,000 at 30%                                        | 19,500 → rounded up                                 | 65,000  | 20,000  | 45,000  |
| A total of 500 at 30%                                           | 150 → 1,000, capped at the total                    | 500     | 500     | 0       |

The answer:

```json
{
  "date": "2027-01-06",
  "dayType": "WEEKDAY",
  "holidayName": null,
  "startAt": "2027-01-06T08:30:00.000Z",
  "endAt": "2027-01-06T09:30:00.000Z",
  "durationMinutes": 60,
  "segments": [
    {
      "startAt": "2027-01-06T08:30:00.000Z",
      "endAt": "2027-01-06T09:00:00.000Z",
      "pricePerHour": 60000,
      "amount": 30000
    },
    {
      "startAt": "2027-01-06T09:00:00.000Z",
      "endAt": "2027-01-06T09:30:00.000Z",
      "pricePerHour": 100000,
      "amount": 50000
    }
  ],
  "totalAmount": 80000,
  "depositPercent": 30,
  "depositAmount": 24000,
  "remainingAmount": 56000,
  "quotedAt": "2027-01-05T03:00:00.000Z"
}
```

`dayType` and `segments` are what a booking stores in `pricing_snapshot` (`snapshotOf`), with the
same shape as the seed's sample bookings. A booking keeps its snapshot, total and deposit for
good: changing prices, holidays or the deposit percentage never touches existing bookings (an e2e
test changes all three and compares the booking row before and after).

## Web app

| Page                 | Roles        | Notes                                                                               |
| -------------------- | ------------ | ----------------------------------------------------------------------------------- |
| `/admin/courts`      | Staff, Admin | Filters in the address (`?q=&status=&page=`); table from 768 px, cards below        |
| `/admin/courts/new`  | Admin        | Code shown in upper case; a taken code is reported under the field                  |
| `/admin/courts/[id]` | Staff, Admin | Admins edit and change the status behind a confirmation; staff read                 |
| `/admin/maintenance` | Staff, Admin | Filters in the address (`?courtId=&date=&state=&page=`); admins schedule and cancel |
| `/admin/prices`      | Admin        | One editor per day type, checked while typing (gaps, overlaps, prices)              |
| `/admin/holidays`    | Admin        | Year in the address (`?year=`); rename in place; delete after a confirmation        |
| `/admin/quote`       | Staff, Admin | Quote at the counter                                                                |
| `/quote`             | signed in    | Header link "Xem giá" (from 640 px; in the account menu on phones since M6)         |

The price editor never replaces rows the Admin is typing: a newer version of a day type is
adopted only when that editor has no unsaved change, or after "Tải bảng giá mới nhất". The quote
page shows a price only for the exact choice it was asked for: changing the date or a time hides
it, and the answer to an older request that arrives late is dropped.

The court form follows the same rule and says when a colleague saved meanwhile. A background
refresh that fails never closes a form: what was typed stays on the page.

## Tests

- Unit: `pricing.spec.ts` (acceptance cases on fixed dates, 24:00, the UTC day shift, every minute
  priced once, gaps, overlaps, overflow, deposit rounding, unchanged inputs, agreement with the
  seed's own pricing), `price-bands.spec.ts`, `court-rules.spec.ts`, `vietnam-time.spec.ts`,
  `m5-dto-validation.spec.ts`.
- e2e with PostgreSQL: `courts.e2e-spec.ts`, `maintenance.e2e-spec.ts`, `pricing.e2e-spec.ts`
  (roles, `401/403/404`, malformed ids and bodies, conflicts, rollbacks, stale editors, snapshots)
  and the concurrency cases, each synchronised on a held row lock (`waitForLockWaiters`), never on
  timing: two overlapping windows, a window against a booking writer (both orders), two Admins
  saving prices, a price save against an hours change, an Admin demoted while waiting, and a quote
  read during an uncommitted price save. Relative dates (`nextVietnamDateOn`) keep them valid on
  any day.
- Web: each page with the fake API (loading, empty, error, success, refusal and stale paths), the
  price editor checks, the late-quote case, role rules and navigation.
