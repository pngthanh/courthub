'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { accountFields, PASSWORD_HINT } from '@/features/auth/auth-schemas';
import { AdminPath } from '@/lib/auth/roles';
import { applyServerErrors } from '@/lib/forms/server-errors';
import { useFocusAfterSubmit } from '@/lib/forms/use-focus-after-submit';
import { zodResolver } from '@/lib/forms/zod-resolver';
import { createStaff } from './admin-users-api';
import { ADMIN_USERS_QUERY_KEY, userQueryKey } from './use-admin-users';

export const staffSchema = z
  .object({
    fullName: accountFields.fullName,
    email: accountFields.email,
    phone: accountFields.phone,
    password: accountFields.newPassword,
    confirmPassword: z.string().min(1, 'Vui lòng nhập lại mật khẩu.'),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Mật khẩu nhập lại không khớp.',
  });

type StaffValues = z.input<typeof staffSchema>;

const EMPTY: StaffValues = {
  fullName: '',
  email: '',
  phone: '',
  password: '',
  confirmPassword: '',
};

/**
 * /admin/users/new (API-43): a staff account. The form has no role field: this endpoint always
 * creates STAFF; a later role change goes through the account page.
 */
export function CreateStaffForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string>();

  const form = useForm({
    resolver: zodResolver(staffSchema),
    defaultValues: EMPTY,
    mode: 'onTouched',
  });
  const { isSubmitting } = form.formState;
  const focusAfterSubmit = useFocusAfterSubmit(form);

  const onSubmit = form.handleSubmit(async ({ fullName, email, phone, password }) => {
    setFormError(undefined);
    try {
      const created = await createStaff({ fullName, email, phone, password });
      queryClient.setQueryData(userQueryKey(created.id), created);
      await queryClient.invalidateQueries({ queryKey: ADMIN_USERS_QUERY_KEY, exact: false });
      router.push(`${AdminPath.Users}/${created.id}?created=1`);
    } catch (error) {
      const result = applyServerErrors(error, {
        setError: form.setError,
        fields: ['fullName', 'email', 'phone', 'password'],
      });
      setFormError(result.formMessage);
      focusAfterSubmit(result.firstField);
    }
  });

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild className="-ml-3">
        <Link href={AdminPath.Users}>
          <ArrowLeft aria-hidden="true" />
          Danh sách người dùng
        </Link>
      </Button>

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl font-semibold">Tạo tài khoản nhân viên</h1>
          </CardTitle>
          <CardDescription>
            Tài khoản mới có vai trò Nhân viên. Hãy gửi mật khẩu ban đầu cho nhân viên qua kênh
            riêng và nhắc họ đổi mật khẩu ở trang Tài khoản của tôi sau lần đăng nhập đầu tiên.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={(event) => void onSubmit(event)} noValidate className="grid gap-5">
              <FormAlert message={formError} />
              <fieldset disabled={isSubmitting} className="m-0 grid min-w-0 gap-4 border-0 p-0">
                <legend className="sr-only">Thông tin nhân viên</legend>
                <FormField
                  control={form.control}
                  name="fullName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Họ và tên</FormLabel>
                      <FormControl>
                        <Input autoComplete="off" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Email đăng nhập</FormLabel>
                        <FormControl>
                          <Input type="email" autoComplete="off" {...field} />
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
                            autoComplete="off"
                            maxLength={10}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Mật khẩu ban đầu</FormLabel>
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
                </div>
              </fieldset>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button variant="outline" asChild>
                  <Link href={AdminPath.Users}>Hủy</Link>
                </Button>
                <SubmitButton pending={isSubmitting} pendingLabel="Đang tạo tài khoản…">
                  Tạo tài khoản
                </SubmitButton>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
