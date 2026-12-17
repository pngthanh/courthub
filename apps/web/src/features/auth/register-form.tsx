'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useAuthActions, useSession } from '@/components/providers/auth-provider';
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
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { SubmitButton } from '@/components/ui/submit-button';
import { postSignInPath, safeNextPath } from '@/lib/auth/roles';
import { applyServerErrors } from '@/lib/forms/server-errors';
import { useFocusAfterSubmit } from '@/lib/forms/use-focus-after-submit';
import { zodResolver } from '@/lib/forms/zod-resolver';
import { PASSWORD_HINT, registerSchema, type RegisterValues } from './auth-schemas';

const EMPTY: RegisterValues = {
  fullName: '',
  email: '',
  phone: '',
  password: '',
  confirmPassword: '',
};

/** Customer sign-up (FR-01). The form has no role: every new account is a customer account. */
export function RegisterForm() {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const { status, user } = useSession();
  const { signUp } = useAuthActions();
  const [formError, setFormError] = useState<string>();

  const form = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: EMPTY,
    mode: 'onTouched',
  });
  const { isSubmitting } = form.formState;
  const focusAfterSubmit = useFocusAfterSubmit(form);

  useEffect(() => {
    if (status === 'authenticated' && user !== null) {
      router.replace(postSignInPath(next, user.role));
    }
  }, [status, user, next, router]);

  const onSubmit = form.handleSubmit(async ({ fullName, email, phone, password }) => {
    setFormError(undefined);
    try {
      // confirmPassword stays in the browser: the API accepts exactly these four fields.
      const signedUp = await signUp({ fullName, email, phone, password });
      router.replace(postSignInPath(next, signedUp.role));
    } catch (error) {
      const result = applyServerErrors(error, {
        setError: form.setError,
        fields: ['fullName', 'email', 'phone', 'password'],
      });
      setFormError(result.formMessage);
      focusAfterSubmit(result.firstField);
    }
  });

  const loginHref =
    safeNextPath(next) === undefined ? '/login' : `/login?next=${encodeURIComponent(next ?? '')}`;

  return (
    <Form {...form}>
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="grid gap-5">
        <FormAlert message={formError} />

        <fieldset disabled={isSubmitting} className="m-0 grid min-w-0 gap-4 border-0 p-0">
          <legend className="sr-only">Thông tin tài khoản</legend>
          <FormField
            control={form.control}
            name="fullName"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Họ và tên</FormLabel>
                <FormControl>
                  <Input autoComplete="name" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Email</FormLabel>
                <FormControl>
                  <Input type="email" inputMode="email" autoComplete="email" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="phone"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Số điện thoại</FormLabel>
                <FormControl>
                  <Input
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    maxLength={10}
                    {...field}
                  />
                </FormControl>
                <FormDescription>10 chữ số, bắt đầu bằng 0.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Mật khẩu</FormLabel>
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
                <FormLabel>Nhập lại mật khẩu</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete="new-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </fieldset>

        <SubmitButton pending={isSubmitting} pendingLabel="Đang tạo tài khoản…" className="w-full">
          Tạo tài khoản
        </SubmitButton>

        <p className="text-center text-sm text-muted-foreground">
          Đã có tài khoản?{' '}
          <Link
            href={loginHref}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Đăng nhập
          </Link>
        </p>
      </form>
    </Form>
  );
}
