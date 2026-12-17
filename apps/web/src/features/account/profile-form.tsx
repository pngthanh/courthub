'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useAuthActions } from '@/components/providers/auth-provider';
import { Badge } from '@/components/ui/badge';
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
import { Label } from '@/components/ui/label';
import { SubmitButton } from '@/components/ui/submit-button';
import { profileSchema, type ProfileValues } from '@/features/auth/auth-schemas';
import { ROLE_LABEL } from '@/lib/auth/roles';
import type { SessionUser } from '@/lib/auth/session-types';
import { applyServerErrors } from '@/lib/forms/server-errors';
import { useFocusAfterSubmit } from '@/lib/forms/use-focus-after-submit';
import { zodResolver } from '@/lib/forms/zod-resolver';
import { PROFILE_QUERY_KEY } from './use-profile';

/** Name and phone number (API-07). Email and role are shown, but cannot be changed here. */
export function ProfileForm({ profile }: { profile: SessionUser }) {
  const queryClient = useQueryClient();
  const { updateProfile } = useAuthActions();
  const [formError, setFormError] = useState<string>();
  const [saved, setSaved] = useState(false);

  const form = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: { fullName: profile.fullName, phone: profile.phone } satisfies ProfileValues,
  });
  const { isSubmitting, isDirty } = form.formState;
  const focusAfterSubmit = useFocusAfterSubmit(form);

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(undefined);
    setSaved(false);
    try {
      const updated = await updateProfile(values);
      queryClient.setQueryData(PROFILE_QUERY_KEY, updated);
      form.reset({ fullName: updated.fullName, phone: updated.phone });
      setSaved(true);
    } catch (error) {
      const result = applyServerErrors(error, {
        setError: form.setError,
        fields: ['fullName', 'phone'],
      });
      setFormError(result.formMessage);
      focusAfterSubmit(result.firstField);
    }
  });

  return (
    <Form {...form}>
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="grid gap-5">
        <FormAlert message={formError} />
        <FormAlert message={saved ? 'Đã lưu thông tin cá nhân.' : undefined} variant="success" />

        <div className="grid gap-2">
          <Label htmlFor="account-email">Email</Label>
          <Input
            id="account-email"
            value={profile.email}
            readOnly
            aria-describedby="account-email-hint"
          />
          <p id="account-email-hint" className="text-sm text-muted-foreground">
            Email dùng để đăng nhập và không thay đổi được.
          </p>
        </div>

        <div className="flex items-center gap-2 text-sm">
          <span className="font-medium">Vai trò:</span>
          <Badge variant="neutral">{ROLE_LABEL[profile.role]}</Badge>
        </div>

        <fieldset disabled={isSubmitting} className="m-0 grid min-w-0 gap-4 border-0 p-0">
          <legend className="sr-only">Thông tin có thể thay đổi</legend>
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
                <FormDescription>
                  Nhân viên sân dùng số này để tìm lịch đặt của bạn.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </fieldset>

        <div>
          <SubmitButton pending={isSubmitting} pendingLabel="Đang lưu…" disabled={!isDirty}>
            Lưu thay đổi
          </SubmitButton>
        </div>
      </form>
    </Form>
  );
}
