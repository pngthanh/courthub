import { z } from 'zod';

/**
 * Form rules, identical to the API's (apps/api/src/modules/users/user-input.ts): the browser
 * gives instant feedback, and the API still checks everything again.
 */

export const PHONE_PATTERN = /^0\d{9}$/;
export const EMAIL_MAX_LENGTH = 255;
export const FULL_NAME_MAX_LENGTH = 100;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

const email = z
  .string()
  .trim()
  .min(1, 'Vui lòng nhập email.')
  .max(EMAIL_MAX_LENGTH, `Email tối đa ${EMAIL_MAX_LENGTH} ký tự.`)
  .pipe(z.email('Email chưa đúng định dạng, ví dụ: ten@example.com.'))
  .transform((value) => value.toLowerCase());

const phone = z
  .string()
  .trim()
  .regex(PHONE_PATTERN, 'Số điện thoại gồm 10 chữ số và bắt đầu bằng 0.');

const fullName = z
  .string()
  .transform((value) => value.normalize('NFC').trim().replace(/\s+/g, ' '))
  .pipe(
    z
      .string()
      .min(1, 'Vui lòng nhập họ và tên.')
      .max(FULL_NAME_MAX_LENGTH, `Họ và tên tối đa ${FULL_NAME_MAX_LENGTH} ký tự.`),
  );

/** BR-30. Passwords are never trimmed: spaces are part of the secret. */
const newPassword = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Mật khẩu cần ít nhất ${PASSWORD_MIN_LENGTH} ký tự.`)
  .max(PASSWORD_MAX_LENGTH, `Mật khẩu tối đa ${PASSWORD_MAX_LENGTH} ký tự.`)
  .regex(/\p{L}/u, 'Mật khẩu cần có ít nhất một chữ cái.')
  .regex(/\p{Nd}/u, 'Mật khẩu cần có ít nhất một chữ số.');

/** A password that is only compared with the stored one: no policy, so old passwords still work. */
const existingPassword = z
  .string()
  .min(1, 'Vui lòng nhập mật khẩu.')
  .max(PASSWORD_MAX_LENGTH, `Mật khẩu tối đa ${PASSWORD_MAX_LENGTH} ký tự.`);

/** Field rules shared with other account forms (the staff account form of M4). */
export const accountFields = { email, phone, fullName, newPassword };

export const PASSWORD_HINT = `Ít nhất ${PASSWORD_MIN_LENGTH} ký tự, gồm cả chữ cái và chữ số.`;

export const loginSchema = z.object({ email, password: existingPassword });

export const registerSchema = z
  .object({
    fullName,
    email,
    phone,
    password: newPassword,
    confirmPassword: z.string().min(1, 'Vui lòng nhập lại mật khẩu.'),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Mật khẩu nhập lại không khớp.',
  });

export const profileSchema = z.object({ fullName, phone });

export const changePasswordSchema = z
  .object({
    currentPassword: existingPassword,
    newPassword,
    confirmPassword: z.string().min(1, 'Vui lòng nhập lại mật khẩu mới.'),
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Mật khẩu nhập lại không khớp.',
  })
  .refine((values) => values.newPassword !== values.currentPassword, {
    path: ['newPassword'],
    message: 'Mật khẩu mới phải khác mật khẩu hiện tại.',
  });

export type LoginValues = z.input<typeof loginSchema>;
export type RegisterValues = z.input<typeof registerSchema>;
export type ProfileValues = z.input<typeof profileSchema>;
export type ChangePasswordValues = z.input<typeof changePasswordSchema>;
