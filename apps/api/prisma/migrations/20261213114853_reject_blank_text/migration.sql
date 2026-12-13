-- =============================================================================================
-- Required text must contain a visible character
--
-- A NOT NULL column or an IS NOT NULL rule accepts '' and '   ', which are not values a person
-- can read. This migration changes no table or column, so schema.prisma does not change. It adds
-- the helper below, makes the two rules that require a reason text (cancellation category OTHER
-- and correction refunds) reject blank text, and adds the same rule to every required text
-- column that has no format rule of its own. Optional columns keep accepting NULL.
--
-- Every new rule is checked against the rows already stored. If one of them breaks it, the whole
-- migration fails and leaves the database as it was.
--
-- Comments in this file contain no semicolons. Some SQL clients split scripts on every semicolon.
-- =============================================================================================

-- True when the text has at least one character that is not whitespace. The whitespace set is the
-- one JavaScript's String.prototype.trim() removes (spaces, tabs, line breaks, no-break and other
-- Unicode spaces, byte order mark), so the database and the API agree on what blank means. NULL
-- counts as blank, so a CHECK built on it also rejects a missing value.
CREATE FUNCTION "is_not_blank"("value" text) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN coalesce(btrim("value", U&' \0009\000A\000B\000C\000D\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') <> '', false);

-- Rules that require a reason text: same names, blank text now rejected -----------------------
ALTER TABLE "bookings"
  DROP CONSTRAINT "bookings_cancel_note_check",
  ADD CONSTRAINT "bookings_cancel_note_check" CHECK (
    cancel_category IS DISTINCT FROM 'OTHER' OR is_not_blank(cancel_note)
  );

ALTER TABLE "payments"
  DROP CONSTRAINT "payments_correction_reason_check",
  ADD CONSTRAINT "payments_correction_reason_check" CHECK (
    kind <> 'CORRECTION_REFUND' OR is_not_blank(reason)
  );

-- Required text columns without a format rule ------------------------------------------------
-- Columns with a format rule (phone numbers, hashes, reason codes, time zone) already reject
-- blank text.
ALTER TABLE "users"
  ADD CONSTRAINT "users_email_not_blank_check" CHECK (is_not_blank(email)),
  ADD CONSTRAINT "users_password_hash_not_blank_check" CHECK (is_not_blank(password_hash)),
  ADD CONSTRAINT "users_full_name_not_blank_check" CHECK (is_not_blank(full_name));

ALTER TABLE "facility_settings"
  ADD CONSTRAINT "facility_settings_name_not_blank_check" CHECK (is_not_blank(name)),
  ADD CONSTRAINT "facility_settings_address_not_blank_check" CHECK (is_not_blank(address)),
  ADD CONSTRAINT "facility_settings_phone_not_blank_check" CHECK (is_not_blank(phone));

ALTER TABLE "courts"
  ADD CONSTRAINT "courts_code_not_blank_check" CHECK (is_not_blank(code)),
  ADD CONSTRAINT "courts_name_not_blank_check" CHECK (is_not_blank(name));

ALTER TABLE "court_maintenances"
  ADD CONSTRAINT "court_maintenances_reason_not_blank_check" CHECK (is_not_blank(reason));

ALTER TABLE "holidays"
  ADD CONSTRAINT "holidays_name_not_blank_check" CHECK (is_not_blank(name));

ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_code_not_blank_check" CHECK (is_not_blank(code)),
  ADD CONSTRAINT "bookings_contact_name_not_blank_check" CHECK (is_not_blank(contact_name));

ALTER TABLE "idempotency_keys"
  ADD CONSTRAINT "idempotency_keys_key_not_blank_check" CHECK (is_not_blank(key));
