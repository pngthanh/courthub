'use client';

import { useMutation } from '@tanstack/react-query';
import { Phone, Search, UserRound } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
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
import { SubmitButton } from '@/components/ui/submit-button';
import { accountFields } from '@/features/auth/auth-schemas';
import { ApiError, ClientErrorCode } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { zodResolver } from '@/lib/forms/zod-resolver';
import { type CustomerMatch, lookupCustomer } from './admin-users-api';

const lookupSchema = z.object({ phone: accountFields.phone });

/**
 * /admin/customers (API-23, BR-32): staff type the full phone number a customer gives at the
 * counter and see whether an account exists, to attach a counter booking to it (M6). Only an
 * exact number finds an account, and only the name and number are shown.
 */
export function CustomerLookupView() {
  const form = useForm({
    resolver: zodResolver(lookupSchema),
    defaultValues: { phone: '' },
    mode: 'onTouched',
  });
  const lookup = useMutation({
    mutationFn: (phone: string) => lookupCustomer(phone),
  });

  const onSubmit = form.handleSubmit(({ phone }) => {
    lookup.mutate(phone);
  });

  const error =
    lookup.error === null
      ? undefined
      : getErrorMessage(
          lookup.error instanceof ApiError ? lookup.error.code : ClientErrorCode.UnknownError,
        );

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Tra cứu khách hàng</h1>
        <p className="text-muted-foreground">Tìm tài khoản khách hàng theo số điện thoại đầy đủ.</p>
      </div>

      <Card className="max-w-2xl">
        <CardContent>
          <Form {...form}>
            <form
              role="search"
              aria-label="Tra cứu khách hàng"
              onSubmit={(event) => void onSubmit(event)}
              noValidate
              className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-start"
            >
              <FormField
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Số điện thoại khách hàng</FormLabel>
                    <FormControl>
                      <Input
                        type="tel"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={10}
                        placeholder="0912345678"
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>10 chữ số, bắt đầu bằng 0.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <SubmitButton
                pending={lookup.isPending}
                pendingLabel="Đang tìm…"
                className="sm:mt-[1.625rem]"
              >
                <Search aria-hidden="true" />
                Tìm
              </SubmitButton>
            </form>
          </Form>
        </CardContent>
      </Card>

      <div aria-live="polite" className="max-w-2xl">
        <FormAlert message={error} />
        {lookup.isSuccess && <LookupResult phone={lookup.variables} matches={lookup.data} />}
      </div>
    </div>
  );
}

function LookupResult({ phone, matches }: { phone: string; matches: CustomerMatch[] }) {
  const match = matches[0];
  if (match === undefined) {
    return (
      <div className="rounded-lg border border-dashed bg-card px-4 py-8 text-center">
        <p className="font-medium">Không có tài khoản khách hàng nào dùng số {phone}.</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Kiểm tra lại số với khách. Khách chưa có tài khoản có thể tự đăng ký bằng số này.
        </p>
      </div>
    );
  }
  return (
    <Card data-testid="customer-match">
      <CardHeader className="grid-cols-[auto_1fr] gap-x-3">
        <span className="row-span-2 flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <UserRound className="size-5" aria-hidden="true" />
        </span>
        <CardTitle>{match.fullName}</CardTitle>
        <CardDescription className="flex items-center gap-1.5">
          <Phone className="size-3.5" aria-hidden="true" />
          {match.phone}
        </CardDescription>
      </CardHeader>
    </Card>
  );
}
