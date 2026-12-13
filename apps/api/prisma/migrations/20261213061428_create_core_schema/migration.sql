-- CreateEnum
CREATE TYPE "role" AS ENUM ('CUSTOMER', 'STAFF', 'ADMIN');

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('ACTIVE', 'LOCKED');

-- CreateEnum
CREATE TYPE "court_status" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "day_type" AS ENUM ('WEEKDAY', 'WEEKEND', 'HOLIDAY');

-- CreateEnum
CREATE TYPE "booking_status" AS ENUM ('PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'EXPIRED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "booking_source" AS ENUM ('ONLINE', 'COUNTER');

-- CreateEnum
CREATE TYPE "cancel_category" AS ENUM ('CUSTOMER_REQUEST', 'FACILITY_MAINTENANCE', 'FACILITY_INCIDENT', 'BOOKING_MISTAKE', 'OTHER');

-- CreateEnum
CREATE TYPE "payment_kind" AS ENUM ('DEPOSIT', 'COLLECTION', 'CANCELLATION_REFUND', 'CORRECTION_REFUND');

-- CreateEnum
CREATE TYPE "payment_method" AS ENUM ('CASH', 'BANK_TRANSFER', 'SIMULATED_ONLINE');

-- CreateEnum
CREATE TYPE "actor_type" AS ENUM ('USER', 'SYSTEM');

-- CreateEnum
CREATE TYPE "token_revoke_reason" AS ENUM ('ROTATED', 'LOGOUT', 'REUSE_DETECTED', 'ACCOUNT_LOCKED', 'PASSWORD_CHANGED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" VARCHAR(255) NOT NULL,
    "phone" VARCHAR(10) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "full_name" VARCHAR(100) NOT NULL,
    "role" "role" NOT NULL DEFAULT 'CUSTOMER',
    "status" "user_status" NOT NULL DEFAULT 'ACTIVE',
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "family_id" UUID NOT NULL,
    "replaced_by_id" UUID,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_reason" "token_revoke_reason",
    "user_agent" TEXT,
    "ip" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "facility_settings" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "name" VARCHAR(100) NOT NULL,
    "address" VARCHAR(255) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "timezone" VARCHAR(50) NOT NULL,
    "open_minute" SMALLINT NOT NULL,
    "close_minute" SMALLINT NOT NULL,
    "min_duration_minutes" SMALLINT NOT NULL,
    "max_duration_minutes" SMALLINT NOT NULL,
    "min_lead_minutes" SMALLINT NOT NULL,
    "max_advance_days" SMALLINT NOT NULL,
    "max_pending_per_customer" SMALLINT NOT NULL,
    "deposit_percent" SMALLINT NOT NULL,
    "hold_minutes" SMALLINT NOT NULL,
    "cancel_cutoff_hours" SMALLINT NOT NULL,
    "early_check_in_minutes" SMALLINT NOT NULL,
    "no_show_grace_minutes" SMALLINT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,

    CONSTRAINT "facility_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(10) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "description" TEXT,
    "status" "court_status" NOT NULL DEFAULT 'ACTIVE',
    "sort_order" SMALLINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "courts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "court_maintenances" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "court_id" UUID NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" VARCHAR(255) NOT NULL,
    "created_by" UUID NOT NULL,
    "cancelled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "court_maintenances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "day_type" "day_type" NOT NULL,
    "start_minute" SMALLINT NOT NULL,
    "end_minute" SMALLINT NOT NULL,
    "price_per_hour" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "date" DATE NOT NULL,
    "name" VARCHAR(100) NOT NULL,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(12) NOT NULL,
    "court_id" UUID NOT NULL,
    "customer_id" UUID,
    "contact_name" VARCHAR(100) NOT NULL,
    "contact_phone" VARCHAR(10) NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "booking_status" NOT NULL,
    "source" "booking_source" NOT NULL,
    "total_amount" INTEGER NOT NULL,
    "deposit_amount" INTEGER NOT NULL,
    "paid_amount" INTEGER NOT NULL DEFAULT 0,
    "pricing_snapshot" JSONB NOT NULL,
    "cancel_deadline_at" TIMESTAMPTZ(3) NOT NULL,
    "refund_percent" SMALLINT NOT NULL,
    "hold_expires_at" TIMESTAMPTZ(3),
    "checked_in_at" TIMESTAMPTZ(3),
    "checked_out_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_category" "cancel_category",
    "cancel_note" VARCHAR(500),
    "cancelled_by" UUID,
    "created_by" UUID NOT NULL,
    "note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_id" UUID NOT NULL,
    "kind" "payment_kind" NOT NULL,
    "method" "payment_method" NOT NULL,
    "amount" INTEGER NOT NULL,
    "reverses_payment_id" UUID,
    "reason" VARCHAR(255),
    "reference" VARCHAR(50),
    "recorded_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_status_histories" (
    "id" BIGSERIAL NOT NULL,
    "booking_id" UUID NOT NULL,
    "from_status" "booking_status",
    "to_status" "booking_status" NOT NULL,
    "actor_type" "actor_type" NOT NULL,
    "changed_by" UUID,
    "reason_code" VARCHAR(40) NOT NULL,
    "note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_status_histories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "user_id" UUID NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "response_status" SMALLINT,
    "response_body" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("user_id","key")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");

-- CreateIndex
CREATE INDEX "users_role_status_idx" ON "users"("role", "status");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_replaced_by_id_key" ON "refresh_tokens"("replaced_by_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");

-- CreateIndex
CREATE UNIQUE INDEX "courts_code_key" ON "courts"("code");

-- CreateIndex
CREATE UNIQUE INDEX "price_rules_day_type_start_minute_key" ON "price_rules"("day_type", "start_minute");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_code_key" ON "bookings"("code");

-- CreateIndex
CREATE INDEX "bookings_start_at_idx" ON "bookings"("start_at");

-- CreateIndex
CREATE INDEX "bookings_customer_id_start_at_idx" ON "bookings"("customer_id", "start_at" DESC);

-- CreateIndex
CREATE INDEX "bookings_contact_phone_idx" ON "bookings"("contact_phone");

-- CreateIndex
CREATE INDEX "payments_booking_id_idx" ON "payments"("booking_id");

-- CreateIndex
CREATE INDEX "payments_created_at_idx" ON "payments"("created_at");

-- CreateIndex
CREATE INDEX "payments_reverses_payment_id_idx" ON "payments"("reverses_payment_id");

-- CreateIndex
CREATE INDEX "booking_status_histories_booking_id_created_at_idx" ON "booking_status_histories"("booking_id", "created_at");

-- CreateIndex
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys"("expires_at");

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_replaced_by_id_fkey" FOREIGN KEY ("replaced_by_id") REFERENCES "refresh_tokens"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facility_settings" ADD CONSTRAINT "facility_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "court_maintenances" ADD CONSTRAINT "court_maintenances_court_id_fkey" FOREIGN KEY ("court_id") REFERENCES "courts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "court_maintenances" ADD CONSTRAINT "court_maintenances_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_court_id_fkey" FOREIGN KEY ("court_id") REFERENCES "courts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_reverses_payment_id_fkey" FOREIGN KEY ("reverses_payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_status_histories" ADD CONSTRAINT "booking_status_histories_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_status_histories" ADD CONSTRAINT "booking_status_histories_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =============================================================================================
-- Hand-written rules
--
-- schema.prisma cannot describe the objects below (CHECK and exclusion constraints, partial
-- indexes and a trigger), so they are written by hand. Prisma Migrate leaves objects it does not
-- model out of the diff it uses for later migrations, so they stay in place. The command
-- `pnpm --filter @courthub/api db:check` confirms that the database and schema.prisma agree, and
-- docs/database.md lists every rule.
--
-- Times are checked in UTC. A multiple of 30 minutes in UTC is also one in Vietnam time because
-- the business time zone (Asia/Ho_Chi_Minh, UTC+7, no daylight saving) is pinned below.
--
-- Comments in this file contain no semicolons. Some SQL clients split scripts on every semicolon.
-- =============================================================================================

-- GiST operator classes for plain equality (uuid, enum), so a court id or a day type can sit next
-- to a time range in an exclusion constraint. A trusted extension: the database owner may install it.
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

-- users -----------------------------------------------------------------------------------------
ALTER TABLE "users"
  ADD CONSTRAINT "users_email_lowercase_check" CHECK (email = lower(email)),
  ADD CONSTRAINT "users_phone_format_check" CHECK (phone ~ '^0[0-9]{9}$'),
  ADD CONSTRAINT "users_token_version_check" CHECK (token_version >= 0);

-- refresh_tokens --------------------------------------------------------------------------------
ALTER TABLE "refresh_tokens"
  ADD CONSTRAINT "refresh_tokens_token_hash_format_check" CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "refresh_tokens_revoked_together_check"
    CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL)),
  ADD CONSTRAINT "refresh_tokens_not_self_replaced_check" CHECK (replaced_by_id <> id);

-- facility_settings: one row, every parameter within its allowed range ---------------------------
ALTER TABLE "facility_settings"
  ADD CONSTRAINT "facility_settings_single_row_check" CHECK (id = 1),
  ADD CONSTRAINT "facility_settings_timezone_check" CHECK (timezone = 'Asia/Ho_Chi_Minh'),
  ADD CONSTRAINT "facility_settings_opening_hours_check" CHECK (
    open_minute % 30 = 0 AND close_minute % 30 = 0
    AND 0 <= open_minute AND open_minute < close_minute AND close_minute <= 1440
  ),
  ADD CONSTRAINT "facility_settings_duration_check" CHECK (
    min_duration_minutes % 30 = 0 AND max_duration_minutes % 30 = 0
    AND 30 <= min_duration_minutes AND min_duration_minutes <= max_duration_minutes
    AND max_duration_minutes <= 360
  ),
  ADD CONSTRAINT "facility_settings_min_lead_check" CHECK (min_lead_minutes BETWEEN 0 AND 1440),
  ADD CONSTRAINT "facility_settings_max_advance_check" CHECK (max_advance_days BETWEEN 1 AND 60),
  ADD CONSTRAINT "facility_settings_max_pending_check" CHECK (max_pending_per_customer BETWEEN 1 AND 5),
  ADD CONSTRAINT "facility_settings_deposit_percent_check" CHECK (deposit_percent BETWEEN 10 AND 100),
  ADD CONSTRAINT "facility_settings_hold_minutes_check" CHECK (hold_minutes BETWEEN 5 AND 30),
  ADD CONSTRAINT "facility_settings_cancel_cutoff_check" CHECK (cancel_cutoff_hours BETWEEN 0 AND 168),
  ADD CONSTRAINT "facility_settings_early_check_in_check" CHECK (early_check_in_minutes BETWEEN 0 AND 60),
  ADD CONSTRAINT "facility_settings_no_show_grace_check" CHECK (no_show_grace_minutes BETWEEN 0 AND 60);

-- courts ----------------------------------------------------------------------------------------
ALTER TABLE "courts"
  ADD CONSTRAINT "courts_sort_order_check" CHECK (sort_order >= 0);

-- court_maintenances: 30-minute grid, active ranges of one court never overlap -------------------
ALTER TABLE "court_maintenances"
  ADD CONSTRAINT "court_maintenances_time_range_check" CHECK (end_at > start_at),
  ADD CONSTRAINT "court_maintenances_time_step_check" CHECK (
    mod(extract(epoch FROM start_at), 1800) = 0 AND mod(extract(epoch FROM end_at), 1800) = 0
  ),
  ADD CONSTRAINT "court_maintenances_no_overlap" EXCLUDE USING gist (
    court_id WITH =,
    tstzrange(start_at, end_at, '[)') WITH &&
  ) WHERE (cancelled_at IS NULL);

-- price_rules: bands on the 30-minute grid, bands of one day type never overlap ------------------
ALTER TABLE "price_rules"
  ADD CONSTRAINT "price_rules_time_range_check" CHECK (
    start_minute % 30 = 0 AND end_minute % 30 = 0
    AND 0 <= start_minute AND start_minute < end_minute AND end_minute <= 1440
  ),
  ADD CONSTRAINT "price_rules_price_check" CHECK (price_per_hour > 0 AND price_per_hour % 1000 = 0),
  ADD CONSTRAINT "price_rules_no_overlap" EXCLUDE USING gist (
    day_type WITH =,
    int4range(start_minute, end_minute) WITH &&
  );

-- bookings --------------------------------------------------------------------------------------
ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_time_range_check" CHECK (end_at > start_at),
  ADD CONSTRAINT "bookings_time_step_check" CHECK (
    mod(extract(epoch FROM start_at), 1800) = 0 AND mod(extract(epoch FROM end_at), 1800) = 0
  ),
  ADD CONSTRAINT "bookings_contact_phone_format_check" CHECK (contact_phone ~ '^0[0-9]{9}$'),
  ADD CONSTRAINT "bookings_online_customer_check" CHECK (source <> 'ONLINE' OR customer_id IS NOT NULL),
  -- Money: whole dong, the deposit and the amount paid never exceed the total, and a completed
  -- booking is fully paid.
  ADD CONSTRAINT "bookings_total_amount_check" CHECK (total_amount > 0),
  ADD CONSTRAINT "bookings_deposit_amount_check" CHECK (deposit_amount BETWEEN 0 AND total_amount),
  ADD CONSTRAINT "bookings_paid_amount_check" CHECK (paid_amount BETWEEN 0 AND total_amount),
  ADD CONSTRAINT "bookings_completed_paid_check" CHECK (status <> 'COMPLETED' OR paid_amount = total_amount),
  -- Policy stored with the booking.
  ADD CONSTRAINT "bookings_refund_percent_check" CHECK (refund_percent BETWEEN 0 AND 100),
  ADD CONSTRAINT "bookings_cancel_deadline_check" CHECK (cancel_deadline_at <= start_at),
  -- Columns that belong to a status are set exactly when the booking is (or was) in it.
  ADD CONSTRAINT "bookings_pending_hold_check" CHECK (status <> 'PENDING_DEPOSIT' OR hold_expires_at IS NOT NULL),
  ADD CONSTRAINT "bookings_hold_source_check" CHECK (hold_expires_at IS NULL OR source = 'ONLINE'),
  ADD CONSTRAINT "bookings_hold_before_start_check" CHECK (hold_expires_at IS NULL OR hold_expires_at <= start_at),
  ADD CONSTRAINT "bookings_checked_in_at_check" CHECK (
    (checked_in_at IS NOT NULL) = (status IN ('CHECKED_IN', 'COMPLETED'))
  ),
  ADD CONSTRAINT "bookings_checked_out_at_check" CHECK (
    (checked_out_at IS NOT NULL) = (status = 'COMPLETED')
    AND (checked_out_at IS NULL OR checked_out_at >= checked_in_at)
  ),
  ADD CONSTRAINT "bookings_cancellation_check" CHECK (
    (status = 'CANCELLED') = (cancelled_at IS NOT NULL)
    AND (cancelled_at IS NULL) = (cancel_category IS NULL)
    AND (cancelled_at IS NULL) = (cancelled_by IS NULL)
    AND (cancel_note IS NULL OR cancelled_at IS NOT NULL)
  ),
  ADD CONSTRAINT "bookings_cancel_note_check" CHECK (cancel_category IS DISTINCT FROM 'OTHER' OR cancel_note IS NOT NULL),
  -- The last line of defence against double booking: on one court, bookings that occupy it
  -- (PENDING_DEPOSIT, CONFIRMED, CHECKED_IN) never share a moment. '[)' makes 17:00–18:00 and
  -- 18:00–19:00 adjacent, not overlapping. A violation raises SQLSTATE 23P01.
  ADD CONSTRAINT "bookings_no_overlap" EXCLUDE USING gist (
    court_id WITH =,
    tstzrange(start_at, end_at, '[)') WITH &&
  ) WHERE (status IN ('PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_IN'));

-- Partial indexes: only the rows the background job and the per-customer limit look at.
-- Pending bookings of one customer (limit of open holds per customer).
CREATE INDEX "bookings_pending_customer_idx" ON "bookings" ("customer_id")
  WHERE (status = 'PENDING_DEPOSIT');
-- Holds that expire (the job that marks them EXPIRED).
CREATE INDEX "bookings_pending_hold_expires_idx" ON "bookings" ("hold_expires_at")
  WHERE (status = 'PENDING_DEPOSIT');
-- Confirmed bookings by end time (the job that marks no-shows).
CREATE INDEX "bookings_confirmed_end_idx" ON "bookings" ("end_at")
  WHERE (status = 'CONFIRMED');

-- payments: an append-only ledger --------------------------------------------------------------
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_check" CHECK (amount > 0),
  ADD CONSTRAINT "payments_correction_target_check" CHECK (
    (kind = 'CORRECTION_REFUND') = (reverses_payment_id IS NOT NULL)
  ),
  ADD CONSTRAINT "payments_correction_reason_check" CHECK (kind <> 'CORRECTION_REFUND' OR reason IS NOT NULL),
  ADD CONSTRAINT "payments_not_self_reversing_check" CHECK (reverses_payment_id <> id);

CREATE FUNCTION "payments_reject_change"() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'payments is an append-only ledger: % is not allowed', TG_OP
    USING ERRCODE = 'restrict_violation',
          HINT = 'Record a refund or a correction as a new payment instead.';
END;
$$;

CREATE TRIGGER "payments_append_only"
  BEFORE UPDATE OR DELETE ON "payments"
  FOR EACH ROW EXECUTE FUNCTION "payments_reject_change"();

CREATE TRIGGER "payments_no_truncate"
  BEFORE TRUNCATE ON "payments"
  FOR EACH STATEMENT EXECUTE FUNCTION "payments_reject_change"();

-- booking_status_histories ---------------------------------------------------------------------
ALTER TABLE "booking_status_histories"
  ADD CONSTRAINT "booking_status_histories_actor_check" CHECK ((actor_type = 'SYSTEM') = (changed_by IS NULL)),
  ADD CONSTRAINT "booking_status_histories_transition_check" CHECK (from_status IS DISTINCT FROM to_status),
  ADD CONSTRAINT "booking_status_histories_reason_code_check" CHECK (reason_code ~ '^[A-Z][A-Z_]*$');

-- idempotency_keys: only successful responses are stored (failed requests roll back their key) --
ALTER TABLE "idempotency_keys"
  ADD CONSTRAINT "idempotency_keys_request_hash_format_check" CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "idempotency_keys_response_check" CHECK (
    (response_status IS NULL) = (response_body IS NULL)
    AND (response_status IS NULL OR response_status BETWEEN 200 AND 299)
  ),
  ADD CONSTRAINT "idempotency_keys_expiry_check" CHECK (expires_at > created_at);
