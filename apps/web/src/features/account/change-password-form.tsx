'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useAuthActions } from '@/components/providers/auth-provider';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { FormAlert } from '@/components/ui/form-alert';
import { PasswordInput } from '@/components/ui/password-input';
import { SubmitButton } from '@/components/ui/submit-button';
import {
  changePasswordSchema,
  type ChangePasswordValues,
  PASSWORD_HINT,
} from '@/features/auth/auth-schemas';
import { applyServerErrors } from '@/lib/forms/server-errors';
import { useFocusAfterSubmit } from '@/lib/forms/use-focus-after-submit';
import { zodResolver } from '@/lib/forms/zod-resolver';

const EMPTY: ChangePasswordValues = { currentPassword: '', newPassword: '', confirmPassword: '' };

/**
 * Password change (API-08). The API signs every other device out; this tab continues with the
 * new session it returns, so the user is not interrupted.
 */
export function ChangePasswordForm() {
  const { changePassword } = useAuthActions();
  const [formError, setFormError] = useState<string>();
  const [changed, setChanged] = useState(false);

  const form = useForm({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: EMPTY,
    mode: 'onTouched',
  });
  const { isSubmitting } = form.formState;
  const focusAfterSubmit = useFocusAfterSubmit(form);

  const onSubmit = form.handleSubmit(async ({ currentPassword, newPassword }) => {
    setFormError(undefined);
    setChanged(false);
    try {
      await changePassword({ currentPassword, newPassword });
      form.reset(EMPTY);
      setChanged(true);
    } catch (error) {
      const result = applyServerErrors(error, {
        setError: form.setError,
        fields: ['currentPassword', 'newPassword'],
        codeFields: { CURRENT_PASSWORD_INCORRECT: 'currentPassword' },
      });
      setFormError(result.formMessage);
      focusAfterSubmit(result.firstField);
    }
  });

  return (
    <Form {...form}>
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="grid gap-5">
        <FormAlert message={formError} />
        <FormAlert
          message={
            changed
              ? 'Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất; thiết bị này vẫn đăng nhập.'
              : undefined
          }
          variant="success"
        />

        <fieldset disabled={isSubmitting} className="m-0 grid min-w-0 gap-4 border-0 p-0">
          <legend className="sr-only">Đổi mật khẩu</legend>
          <FormField
            control={form.control}
            name="currentPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Mật khẩu hiện tại</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete="current-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="newPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Mật khẩu mới</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete="new-password" {...field} />
                </FormControl>
                <FormDescription>{PASSWORD_HINT}</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="confirmPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Nhập lại mật khẩu mới</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete="new-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </fieldset>

        <div>
          <SubmitButton pending={isSubmitting} pendingLabel="Đang đổi mật khẩu…">
            Đổi mật khẩu
          </SubmitButton>
        </div>
      </form>
    </Form>
  );
}
