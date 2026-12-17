'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useAuthActions, useSession } from '@/components/providers/auth-provider';
import {
  Form,
  FormControl,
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
import { loginSchema, type LoginValues } from './auth-schemas';

export function LoginForm() {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const { status, user } = useSession();
  const { signIn } = useAuthActions();
  const [formError, setFormError] = useState<string>();

  const form = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' } satisfies LoginValues,
    mode: 'onTouched',
  });
  const { isSubmitting } = form.formState;
  const focusAfterSubmit = useFocusAfterSubmit(form);

  // Already signed in (restored session, or signed in from another tab): continue.
  useEffect(() => {
    if (status === 'authenticated' && user !== null) {
      router.replace(postSignInPath(next, user.role));
    }
  }, [status, user, next, router]);

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(undefined);
    try {
      const signedIn = await signIn(values);
      router.replace(postSignInPath(next, signedIn.role));
    } catch (error) {
      form.resetField('password');
      const result = applyServerErrors(error, {
        setError: form.setError,
        fields: ['email', 'password'],
      });
      setFormError(result.formMessage);
      // Most failures mean "type the password again".
      focusAfterSubmit(result.firstField ?? 'password');
    }
  });

  const registerHref =
    safeNextPath(next) === undefined
      ? '/register'
      : `/register?next=${encodeURIComponent(next ?? '')}`;

  return (
    <Form {...form}>
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="grid gap-5">
        {safeNextPath(next) !== undefined && formError === undefined && (
          <p className="rounded-md bg-info-subtle px-3 py-2 text-sm text-info-subtle-foreground">
            Vui lòng đăng nhập để tiếp tục.
          </p>
        )}
        <FormAlert message={formError} />

        <fieldset disabled={isSubmitting} className="m-0 grid min-w-0 gap-4 border-0 p-0">
          <legend className="sr-only">Thông tin đăng nhập</legend>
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
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Mật khẩu</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete="current-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </fieldset>

        <SubmitButton pending={isSubmitting} pendingLabel="Đang đăng nhập…" className="w-full">
          Đăng nhập
        </SubmitButton>

        <p className="text-center text-sm text-muted-foreground">
          Chưa có tài khoản?{' '}
          <Link
            href={registerHref}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Đăng ký
          </Link>
        </p>
      </form>
    </Form>
  );
}
