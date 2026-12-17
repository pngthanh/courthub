/**
 * Normalization and format rules for the account fields (BR-30), shared by every DTO that accepts
 * them. Transforms run before validation, so a DTO validates the normalized value.
 */

/** Vietnamese mobile number: 10 digits starting with 0 (same rule as CHECK users_phone_format). */
export const PHONE_PATTERN = /^0\d{9}$/;
export const EMAIL_MAX_LENGTH = 255;
export const FULL_NAME_MAX_LENGTH = 100;

/** Argon2 accepts longer input, but a bound stops a huge body from costing seconds of hashing. */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/** Emails are compared and stored in lower case (CHECK users_email_lowercase). */
export function normalizeEmail({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

/**
 * Trims a name, collapses runs of spaces and composes Vietnamese diacritics (NFC), so "Nguyễn"
 * typed on different keyboards is stored the same way.
 */
export function normalizeName({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : value;
}

export function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}
