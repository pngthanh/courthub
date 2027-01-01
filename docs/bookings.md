# Online booking

Module M6, the booking engine, and M7, its customer screens. A signed-in, active **customer**
sees which courts are free on a date, gets the price of a time slot, books it online and follows
the hold until it ends. A new
booking waits for its deposit (`PENDING_DEPOSIT`) and holds the court for a few minutes.

Not in this module: paying the deposit (online payment, wallet and VNPay come in M9), counter
bookings, cancellation, check-in and check-out, extra time and reports. Until the deposit can be
paid, every online booking ends as `EXPIRED` when its hold runs out; nothing in the app pretends a
payment happened.

All times are Vietnam time (`Asia/Ho_Chi_Minh`, UTC+7 all year) on a 30-minute grid; ranges are
half-open, `[start, end)`. Instants are UTC, and every decision uses the database clock, never
the clock of the API server or of the browser.

## Who can do what

| Endpoint                   | Visitor | Customer | Staff | Admin |
| -------------------------- | ------- | -------- | ----- | ----- |
| `GET /availability`        | 401     | yes      | yes   | yes   |
| `POST /pricing/quote` (M5) | 401     | yes      | yes   | yes   |
| `POST /bookings`           | 401     | yes      | 403   | 403   |
| `GET /me/bookings`         | 401     | own      | 403   | 403   |
| `GET /me/bookings/:id`     | 401     | own      | 403   | 403   |

Another customer's booking answers `404` (the same answer as an id that does not exist), so the
API never confirms that a booking id exists. A locked account is refused by the access-token
guard (`401`/`403 ACCOUNT_LOCKED`) and again inside the booking transaction, after the account
row is locked (`403 ACCOUNT_LOCKED`): an Admin who locks the account while the request waits
wins.

## Endpoints

Base path `/api/v1`. Errors use the common format (`statusCode`, `code`, `message`, `details`,
`requestId`, `timestamp`); `code` is stable. Swagger (`/api/docs`) documents every status of
every endpoint.

### `GET /availability?date=YYYY-MM-DD&page=1&pageSize=20&q=…`

Free time of the active courts on one Vietnam date. `pageSize` is 1–50; courts are ordered by
their display order, then code, then id, so paging never skips or repeats a court.

`q` (optional, since M7) keeps only the courts whose code or name contains the text, in any
letter case (`ILIKE`, with `%`, `_` and `\` taken literally). It is trimmed and NFC-normalised;
blank means no filter; more than 50 characters answers `400 VALIDATION_ERROR`. `pagination`
counts the matching courts. Without `q` the answer is exactly the M6 one, so older clients are
not affected.

```json
{
  "date": "2027-01-06",
  "openMinute": 300,
  "closeMinute": 1380,
  "slotMinutes": 30,
  "minDurationMinutes": 60,
  "maxDurationMinutes": 180,
  "earliestStartAt": "2027-01-05T03:30:00.000Z",
  "earliestDate": "2027-01-05",
  "latestDate": "2027-01-19",
  "courts": [
    {
      "id": "…",
      "code": "C01",
      "name": "Sân 1",
      "freeRanges": [
        { "startMinute": 300, "endMinute": 930 },
        { "startMinute": 990, "endMinute": 1380 }
      ]
    }
  ],
  "pagination": { "page": 1, "pageSize": 20, "totalItems": 6, "totalPages": 1 },
  "serverTime": "2027-01-05T03:00:00.000Z"
}
```

- A range is removed when a non-cancelled maintenance window overlaps it, or a booking holds the
  court: `CONFIRMED`, `CHECKED_IN`, or `PENDING_DEPOSIT` whose hold has not ended. Cancelled,
  expired, completed and no-show bookings, and holds that already ran out, do not count.
- Today starts at `earliestStartAt` (the lead time, see below); a date outside
  `earliestDate`–`latestDate` answers `422 BOOKING_DATE_OUT_OF_RANGE` with both dates.
- Nothing about who booked, contact details or maintenance reasons is returned.
- All reads use one `REPEATABLE READ` snapshot. The answer is information, not a promise: the
  booking checks everything again under its locks.

### `POST /pricing/quote` (M5, extended)

Unchanged request and fields; M6 adds two fields so a client can show what a booking would get
and confirm exactly that price:

```json
{
  "…": "every M5 field (dayType, segments, totalAmount, depositAmount, remainingAmount, …)",
  "terms": {
    "holdMinutes": 10,
    "cancelDeadlineAt": "2027-01-05T08:30:00.000Z",
    "refundPercent": 100
  },
  "fingerprint": "64 lower-case hex characters"
}
```

`fingerprint` is the SHA-256 of the canonical JSON of the date, the start and end instants, the
day type, the segments, the total, the deposit percent and amount, and the terms. It is a value
to compare with, never a price the server trusts: the booking prices the slot again.

### `POST /bookings`

Header `Idempotency-Key` (required, see [Idempotency](#idempotency)) and the body:

```json
{
  "courtId": "8d0e…",
  "date": "2027-01-06",
  "startTime": "15:30",
  "endTime": "16:30",
  "expectedFingerprint": "…the fingerprint of the quote the customer confirmed…"
}
```

Any other field (`customerId`, `source`, `status`, `paidAmount`, `totalAmount`, a snapshot, a
hold time, an actor) is refused with `400 VALIDATION_ERROR`: the customer, the contact name and
phone, the source (`ONLINE`), the status, the price and every time come from the database.

`201 Created` returns the booking (the same shape as `GET /me/bookings/:id` without `history`).
A repeated request answers with the stored `201` and the header `Idempotent-Replayed: true`.

| Status | `code`                                           | Meaning, what the client does                                |
| ------ | ------------------------------------------------ | ------------------------------------------------------------ |
| 400    | `VALIDATION_ERROR`, `IDEMPOTENCY_KEY_INVALID`    | Fix the request                                              |
| 401    | `UNAUTHORIZED`, `TOKEN_REVOKED`                  | Sign in again (the web app renews the token once by itself)  |
| 403    | `FORBIDDEN` (not a customer), `ACCOUNT_LOCKED`   | Stop                                                         |
| 404    | `NOT_FOUND`                                      | The court does not exist                                     |
| 409    | `BOOKING_SLOT_TAKEN`                             | Another booking holds the court: pick another court or time  |
| 409    | `COURT_UNDER_MAINTENANCE`, `COURT_NOT_BOOKABLE`  | Pick another court                                           |
| 409    | `PRICE_CHANGED`                                  | `details.quote` is the current quote: show it, confirm again |
| 409    | `PENDING_LIMIT_REACHED`                          | `details.limit`: wait until a hold is paid or ends           |
| 409    | `IDEMPOTENCY_KEY_REUSED`                         | The key was used for another request: new intent, new key    |
| 422    | `BOOKING_TOO_SOON`                               | `details.earliestStartAt`, `details.minLeadMinutes`          |
| 422    | `BOOKING_DATE_OUT_OF_RANGE`                      | `details.earliestDate`, `details.latestDate`                 |
| 422    | `OUTSIDE_OPENING_HOURS`, `DURATION_OUT_OF_RANGE` | Pick another time                                            |
| 422    | `PRICE_TABLE_INCOMPLETE`, `PRICE_TABLE_INVALID`  | The facility's price list needs fixing                       |
| 503    | `SERVICE_BUSY`                                   | Outcome unknown to the client: **retry with the same key**   |

Every refusal rolls the whole transaction back: no booking, no history row, no key.

### `GET /me/bookings?page=1&pageSize=20&status=…` and `GET /me/bookings/:id`

The customer's own bookings, newest start first (`startAt DESC, id DESC`, stable across pages),
with an optional status filter. The detail adds `history` (oldest first). Each booking carries:

- `totalAmount`, `depositAmount`, `paidAmount`, `amountDue` (= total − paid), `depositDue`;
- `pricing` (day type, holiday name, deposit percent, segments) from the snapshot;
- `cancelDeadlineAt`, `refundPercent`, `holdExpiresAt`;
- `holdActive`: `PENDING_DEPOSIT` and the hold has not ended at `serverTime`, which is true or
  false even before the expiry job wrote `EXPIRED`;
- `serverTime`: the database time of the answer, for the countdown.

No contact data and no internal ids other than the booking's and the court's.

## Rules and boundaries

The booking reads the settings once, under its lock, and checks in this order:

| Rule           | Boundary (allowed)                                                                        | Refusal                         |
| -------------- | ----------------------------------------------------------------------------------------- | ------------------------------- |
| Calendar date  | A date that exists, `YYYY-MM-DD`                                                          | 400                             |
| Grid           | Start and end on `:00`/`:30`; `24:00` only as an end; end > start                         | 400                             |
| Advance window | Today … today + `maxAdvanceDays` (both included, Vietnam dates)                           | 422 `BOOKING_DATE_OUT_OF_RANGE` |
| Lead time      | Start ≥ `earliestStartAt` = first grid instant t with t ≥ now + `minLeadMinutes`, t > now | 422 `BOOKING_TOO_SOON`          |
| Opening hours  | `openMinute` ≤ start, end ≤ `closeMinute` (a booking may end exactly at closing)          | 422 `OUTSIDE_OPENING_HOURS`     |
| Duration       | `minDurationMinutes` ≤ end − start ≤ `maxDurationMinutes`                                 | 422 `DURATION_OUT_OF_RANGE`     |
| Account        | Role `CUSTOMER`, status `ACTIVE` (re-read under the lock)                                 | 403                             |
| Court          | Exists and `ACTIVE` (re-read under the lock)                                              | 404 / 409                       |
| Pending limit  | Running holds of the customer < `maxPendingPerCustomer`                                   | 409 `PENDING_LIMIT_REACHED`     |
| Maintenance    | No non-cancelled window overlaps `[start, end)`                                           | 409 `COURT_UNDER_MAINTENANCE`   |
| Other bookings | No booking holds the court in `[start, end)`; adjacent slots are fine                     | 409 `BOOKING_SLOT_TAKEN`        |
| Price          | The price now equals the one the customer confirmed (fingerprint)                         | 409 `PRICE_CHANGED`             |

Day crossing: a slot belongs to one Vietnam date and ends at the latest at `24:00` of that date
(the next day's 00:00); a booking that crosses midnight is not possible because opening hours are
within one day. The date of a booking is its Vietnam start date, so a booking 23:00–24:00 is
listed on its own day. Example with the seed's settings (lead 30 minutes): at 10:05 the earliest
start is 11:00 (10:30 is less than 30 minutes away); at 10:00 sharp it is 10:30.

### Price, deposit, hold, cancellation

The slot is priced again inside the transaction with the M5 functions (`dayTypeOf`,
`quotePrice`, `snapshotOf`), from the settings, holiday and price bands the transaction reads
after its locks. Example, a weekday 15:30–16:30 with the seed's list: 30 minutes at 60,000 đ/h
plus 30 minutes at 100,000 đ/h = **80,000 đ**, deposit 30 % = **24,000 đ**, paid 0, owed
**80,000 đ**.

| Stored on the booking            | Value                                                             |
| -------------------------------- | ----------------------------------------------------------------- |
| `pricing_snapshot`               | Day type, holiday name, deposit percent, segments, total, deposit |
| `total_amount`, `deposit_amount` | From the snapshot; never recomputed later                         |
| `hold_expires_at`                | min(start, decision time + `holdMinutes`)                         |
| `cancel_deadline_at`             | start − `cancelCutoffHours` (BR-18, as in the seed)               |
| `refund_percent`                 | 100 (refund before the deadline; the cancel module applies it)    |
| `code`                           | `CH` + 8 characters from `23456789ABCDEFGHJKMNPQRSTUVWXYZ`        |

None of these values change when prices, holidays or settings change later. The code avoids
characters that read alike (0/O, 1/I/L); it is random (crypto), unique by constraint, and a
collision is retried up to 5 times (`INSERT … ON CONFLICT (code) DO NOTHING`; with 31⁸ ≈ 8.5 × 10¹¹
codes a retry is essentially never needed).

A new booking is `PENDING_DEPOSIT` with `paid_amount` 0 and one history row
`null → PENDING_DEPOSIT`, reason `BOOKING_CREATED`, actor the customer, at the decision time. No
payment row is written.

## Transaction and locks

One transaction (`runInTransaction`: lock timeout, retry of deadlocks and serialization
failures, `503 SERVICE_BUSY` after that). The global lock order is the one every module follows:

```
idempotency key → facility_settings (id 1) → users (by id) → courts → bookings (by id)
```

1. **Idempotency key**: claimed first (see below), so a repeated request waits here and never
   takes another lock.
2. **`facility_settings` `FOR SHARE`**: every writer of hours, prices, holidays and booking rules
   locks this row `FOR UPDATE` (M4 settings, M5 price list, and since M6 the holiday writer too).
   The booking therefore prices the slot from one version of all of them.
3. **The customer `FOR NO KEY UPDATE`**: two bookings of the same customer queue here, so the
   pending limit is counted after the other one committed. This mode does not block the
   foreign-key checks (`FOR KEY SHARE`) of tokens, keys or bookings that reference the account.
4. **The court `FOR UPDATE`**: the lock maintenance, deactivation and other bookings of the court
   take (contract in [courts-and-pricing.md](courts-and-pricing.md#locks)).
5. **Decision time** `clock_timestamp()` after the locks: a request that waited sees the time it
   is decided at, not the time it arrived.
6. Expire the ended holds of this court and slot (`FOR UPDATE`, by id), re-check every rule,
   re-price, compare the fingerprint, insert the booking and its history, store the response with
   the key, commit.

### Why each lock

**Why lock the court, when the exclusion constraint exists.** Two customers, A and B, ask for
court C01, 15:30–16:30, at the same moment:

| Time | A                                  | B                                    |
| ---- | ---------------------------------- | ------------------------------------ |
| t1   | locks C01                          | waits for C01                        |
| t2   | no booking holds the slot → insert |                                      |
| t3   | commit                             | gets C01, sees A's booking → **409** |

Without the lock, both would pass the check at t2 and the constraint would reject B's insert
anyway, but only for bookings: a **maintenance window** is not covered by `bookings_no_overlap`.
With the court lock, a maintenance window being created and a booking being created for the same
court are serialised too, and whichever comes second sees the first.

**Why the constraint is not enough.** `bookings_no_overlap` looks at the status only. A
`PENDING_DEPOSIT` booking whose hold ended still blocks the slot in PostgreSQL until it becomes
`EXPIRED`. The booking therefore expires the ended holds of its own slot inside its transaction
(step 6) instead of waiting for the job; and the constraint knows nothing about maintenance,
court status, the pending limit or prices. It stays as the last line of defence: should a writer
ever skip the court lock, the insert fails with `23P01`, which the API reports as
`409 BOOKING_SLOT_TAKEN`.

**Why lock the customer.** The pending limit is a count. Customer A has 1 hold, the limit is 2,
and A books courts C01 and C02 at the same moment (two tabs):

| Time | Request 1 (C01)             | Request 2 (C02)                         |
| ---- | --------------------------- | --------------------------------------- |
| t1   | locks A                     | waits for A                             |
| t2   | counts 1 hold < 2 → inserts |                                         |
| t3   | commit                      | locks A, counts 2 holds → **409 limit** |

The court locks are different, so without the account lock both would count 1 and both would
pass. The account lock also orders a booking against an Admin locking the account: the booking
re-reads the status after the lock.

**Why read the settings first.** An opening-hours change, a price save or a new holiday commits
either entirely before the booking reads the settings or after the booking commits. A booking
never sees the new hours with the old prices, nor a holiday that is half written.

### Deadlocks

All writers take the same order, so they cannot wait for each other in a circle. The M5 writers
were checked: maintenance (actor → court), court status (actor → court), price save and settings
(settings → actor), holidays (settings → actor since M6; before M6 the holiday writer took the
actor only, so a booking could price a date while a holiday on that date was being inserted).
Should a deadlock still happen (a later module breaking the order), `runInTransaction` retries.

## Idempotency

`POST /bookings` requires `Idempotency-Key`: 16–64 characters from `A-Z a-z 0-9 _ -` (a UUID or 32
hex characters fit). Keys are stored per user in `idempotency_keys (user_id, key)` with
`request_hash` = SHA-256 (lower-case hex) of `POST /api/v1/bookings` and the request body as
canonical JSON (sorted keys, the court id in lower case). Nothing else is stored: no token, no
header, only the response body that the user is allowed to see anyway.

| Situation                                 | Answer                                                     |
| ----------------------------------------- | ---------------------------------------------------------- |
| New key                                   | Processed; the `201` and its body are stored with the key  |
| Same key, same request, within 24 h       | The stored `201`, `Idempotent-Replayed: true`; nothing new |
| Same key, other request, within 24 h      | `409 IDEMPOTENCY_KEY_REUSED`                               |
| Same key, first request refused or failed | Processed as new: the refusal kept no key                  |
| Same key after 24 h                       | Processed as new                                           |
| Same key, another user                    | Independent: keys are per user                             |

**Atomic claim.** `SELECT … FOR UPDATE` cannot lock a row that does not exist yet, so two first
attempts would both pass it. The claim is `INSERT … ON CONFLICT (user_id, key) DO NOTHING`: a
second transaction with the same key waits on the unique index until the first one commits or
rolls back, then either finds the committed row (replay or reuse) or inserts its own. Only `2xx`
responses are stored (a CHECK constraint enforces it), and the response is written in the same
transaction as the booking, so the key and the data commit or roll back together.

**A response lost after the commit.**

| Time | Client                          | Server                                          |
| ---- | ------------------------------- | ----------------------------------------------- |
| t1   | `POST` with key K               | claims K, books, stores the 201 with K, commits |
| t2   | the connection drops: no answer |                                                 |
| t3   | `POST` again with K             | finds K with the stored 201 → same body         |

The customer gets the booking that was made, not a second one and not a "slot taken" from their
own booking. The replayed body is the original one, including its `serverTime`: clients that show
a countdown fetch the booking again (the web app opens the detail page, which does).

**TTL and cleanup.** A key lives 24 hours (`expires_at`). An expired key counts as unused: a new
request with it deletes the row under its lock and claims it again. The expiry job deletes
expired keys in batches (`FOR UPDATE SKIP LOCKED`, so it never waits for a request using one).

### In the web app

- One key per **intent**: court, date, times and the fingerprint of the confirmed price. A double
  click (the button is also disabled while the request runs), a retry after a timeout (20 s), a
  network error or a `5xx`, and a reload of the page all reuse the key.
- A new intent gets a new key: another slot or court, or the same slot at a new price (after
  `PRICE_CHANGED` the customer confirms the new price, a new decision).
- When the answer got lost **after** the server made the booking, the slot shows as taken: by the
  customer's own hold. It cannot be chosen again, so the page keeps the unanswered request and
  offers "Kiểm tra kết quả", which sends exactly that request with its key: the server returns the
  booking, or the refusal if there never was one.
- The same check is offered when the customer chooses a different slot or a new fingerprint
  arrives for the same slot. The previous outcome is checked before confirming a new booking.
- Kept in `sessionStorage` per account id (this tab, survives a reload); removed once the booking
  is made, on sign-out and when another account signs in. It holds ids, the date, the times,
  the fingerprint and the key: no token and no personal data. The choice is kept in the address
  (`/booking?date=&start=&end=&court=`, and `&step=confirm` while the confirmation is open, M7),
  so a reload rebuilds the same intent, asks the price again and finds its key.
- If the browser blocks storage or runs out of space, the current page keeps the latest request
  in memory. Reloading may lose that request. Check **Lịch đặt của tôi** before trying again
  if the browser lost the confirmation after sending a booking.

## Hold expiry

A hold is valid while `now < hold_expires_at` and ends at `hold_expires_at`. Three places agree:

- **Availability and the pending limit** ignore ended holds (they compare with the database time).
- **The booking** expires the ended holds of its own slot in its transaction, so a slot freed by
  an ended hold can be booked at once, even if the job has not run.
- **The job** moves every ended hold to `EXPIRED`.

All three use `expireHolds` (`bookings/hold-expiry.ts`): select the due rows (`PENDING_DEPOSIT`,
`hold_expires_at <= now`) `FOR UPDATE`, update them with the status checked again in the
`UPDATE`, and write exactly one history row per changed booking (`PENDING_DEPOSIT → EXPIRED`,
reason `HOLD_EXPIRED`, actor `SYSTEM`, no user).

### The job

`BookingExpiryJob` runs inside the API process (no extra infrastructure):

- every `BOOKING_EXPIRY_INTERVAL_SECONDS` (default 60; `0` turns it off, as the e2e tests do;
  maximum 3600);
- each run handles batches of 100 bookings, at most 20 batches (2,000 rows), each batch its own
  short transaction with `FOR UPDATE SKIP LOCKED`, then deletes expired idempotency keys the same
  way;
- a run never overlaps the previous one in the same process; several API instances can run it at
  once (`SKIP LOCKED`: a row is handled by one of them, never twice), and a booking that is
  expiring a hold at that moment is skipped by the job;
- a crash or restart loses nothing: committed batches are done, the rest is picked up by the
  next run; on shutdown the API waits for the running batch and starts no new one;
- it logs a line only when it changed something (`{ expiredBookings, deletedKeys }`), and an error
  line when a run failed (the next tick tries again).

Operations: if bookings stay `PENDING_DEPOSIT` long after their hold, check the API log for
`Booking expiry job failed`; the customers are not affected meanwhile (availability, the limit
and new bookings already ignore ended holds). To expire by hand, call nothing: restart the API or
wait for the next tick.

## Limits and known gaps

- The deposit cannot be paid yet (M9): every online booking expires after its hold.
- No cancellation by the customer yet; `cancelDeadlineAt` and `refundPercent` are stored for it.
- The countdown is as precise as the network: it runs on the server time of the last answer plus
  the time elapsed in the browser, and the page asks the server again at 0, on reload and when the
  tab comes back into view.
- The availability answer is not a reservation; the booking decides.
- The idempotency key protects one tab of one browser. A customer who confirms the same slot in
  two different browsers sends two keys: the second gets `409 BOOKING_SLOT_TAKEN` (one court) or
  is limited by `maxPendingPerCustomer` (two courts), never a silent double booking of a court.
- Staff cannot book for a customer yet (counter bookings, M8).
- Suggestions after a conflict look only at the courts of the page on screen (10 courts, or the
  search result); the page says which page and date were searched.

## Web app

| Page                | Roles    | Notes                                                                                     |
| ------------------- | -------- | ----------------------------------------------------------------------------------------- |
| `/booking`          | Customer | Date bar, grid of courts × 30-minute slots (or one court at a time), search, confirmation |
| `/me/bookings`      | Customer | Own bookings, newest first; status filter and page in the address, "a–b of N"             |
| `/me/bookings/[id]` | Customer | Code, state, hold countdown, amounts, price bands, history, refresh                       |

Header: "Đặt sân" for visitors and customers (visitors are sent to the login page first, and come
back to the same address with its query string), "Lịch đặt của tôi" and "Xem giá thuê sân" in
the customer's account menu. Staff and admins opening a booking page are sent to the admin area.

### `/booking` (M7)

1. **Date.** Previous/next buttons, the date field and seven quick days, all bounded by
   `earliestDate`–`latestDate` of the last answer (before the first answer: the Vietnam date of
   `GET /pricing/hours` to 60 days later). The schedule is asked for 250 ms after the date stops
   changing, so clicking "next day" four times sends one request; requests for dates the
   customer left are cancelled.
2. **Court and start.** One page of 10 courts per request. Wide screens show a grid (rows =
   courts, columns = 30-minute slots from `openMinute` to `closeMinute`, which may be 24:00);
   phones start with "Theo sân" (one court, start times grouped by morning/afternoon/evening).
   A cell is `start` (a booking of `minDurationMinutes` fits), `short` (free, too little time
   before the next booking or closing), `busy` or `past` (before `earliestStartAt`). Paging and
   the court search (`q`, sent on "Tìm" only) clear the choice.
3. **Duration and summary.** From `minDurationMinutes` to `maxDurationMinutes` by 30 minutes,
   within the free range. Nothing is priced yet: choosing cells sends no request.
4. **Confirmation dialog.** "Tiếp tục" opens it (`&step=confirm` in the address, Back closes it)
   and asks `POST /pricing/quote` once. It shows court, date, time, price bands, total, deposit,
   balance, hold and cancellation terms; "Xác nhận giữ chỗ" sends the quote's fingerprint with
   the intent's key. While the request runs the dialog cannot be closed.
5. **Outcomes.** Success opens the booking. `PRICE_CHANGED` shows the new price in the dialog to
   confirm again (new key). `BOOKING_SLOT_TAKEN` (or the court under maintenance or no longer
   bookable) and window errors (`BOOKING_TOO_SOON`, `BOOKING_DATE_OUT_OF_RANGE`, …) close the dialog, refresh that date and offer up to 5 free slots near the wanted one (same
   duration if possible), from the page on screen. An unknown outcome keeps the key: "Thử lại".

A price is shown only for the exact slot it was asked for and only after a successful answer (a
failed refresh hides it); the confirm button stays disabled while a price is loading or failed,
and while a request runs.

### `/me/bookings` and `/me/bookings/[id]` (M7)

- The list says which bookings of how many it shows; a page past the end offers the first page.
- A `PENDING_DEPOSIT` booking whose hold has ended (`holdActive: false`) reads "Hết giờ giữ chỗ,
  đang chờ xác nhận" and the page asks again every 15 s; "Hết hạn giữ chỗ" is shown only once the
  server answers `EXPIRED`. The countdown runs on `serverTime`/`holdExpiresAt` and is checked
  again at 0, on reload and when the tab comes back into view.
- Screen readers hear the countdown at 5 minutes, 1 minute and at the end only (a polite live
  region), not every second.
- A failed refresh keeps the last answer on screen with a warning; "Làm mới trạng thái" asks
  again.

## Tests

- Web (M7): the grid logic (`slot-grid.test.ts`: half-hour grid, durations, opening and closing,
  24:00, lead time, suggestions), the address, the date bar, grid keyboard and cell names, and the
  page with a fake API: one schedule request after a quick date change, no quote per cell, paging
  and search, empty/full/failed schedule, stale quote, conflict and suggestions, double click, an
  unknown outcome retried with the same key after a reload, reload of the dialog on a slot taken
  meanwhile, the Vietnam date of the server, money, hold expiry and announcements.

- Unit (API): booking rules (lead time, window, code alphabet, free ranges), view mapping
  (`holdActive`, `24:00`, no contact fields), terms and fingerprint, idempotency helpers (canonical
  JSON, hash), the job's timer (no overlap, failures, shutdown).
- e2e with PostgreSQL: `bookings.e2e-spec.ts` (the acceptance case with every row written, each
  refusal and that it leaves nothing, roles, locked account, expired token, idempotency, snapshot
  immutability, own bookings, Swagger), `availability.e2e-spec.ts`, `booking-expiry.e2e-spec.ts`
  (only due holds, one history row, batches, two workers, key cleanup) and
  `booking-concurrency.e2e-spec.ts`: every race synchronised on a held row lock
  (`waitForLockWaiters`), never on timing — two customers on one slot, one customer with one hold
  left on two courts, the same key twice (same and different request), a refused first request,
  a response lost after commit, an expired key, a hold ending while a request waits, the job
  against a booking (both orders), and a booking against maintenance, deactivation, a settings
  change, a price save, a new holiday and an account lock (both orders). Each asserts the HTTP
  statuses and the number of bookings, history rows and keys.
- Web: the booking page (acceptance, double click, retry with the same key after a reload, an
  answer lost after the server held the slot, changed price, slot taken, limit, stale and failed
  prices, keys per account), the account of a tab changing, the detail page
  (server-time countdown with a wrong device clock, refresh at 0, tab back in view, not found),
  the list, the key store, the outcome classification and the parsers.
