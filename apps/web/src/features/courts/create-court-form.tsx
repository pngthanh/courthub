'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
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
import { SubmitButton } from '@/components/ui/submit-button';
import { Textarea } from '@/components/ui/textarea';
import { AdminPath } from '@/lib/auth/roles';
import { applyServerErrors } from '@/lib/forms/server-errors';
import { useFocusAfterSubmit } from '@/lib/forms/use-focus-after-submit';
import { zodResolver } from '@/lib/forms/zod-resolver';
import {
  COURT_CODE_MAX,
  COURT_DESCRIPTION_MAX,
  COURT_NAME_MAX,
  EMPTY_COURT,
  newCourtSchema,
  SORT_ORDER_MAX,
  toNewCourt,
} from './court-schema';
import { createCourt } from './courts-api';
import { COURTS_QUERY_KEY, courtQueryKey } from './use-courts';

/** /admin/courts/new: a new court, active from the start. Its code cannot change later. */
export function CreateCourtForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string>();

  const form = useForm({
    resolver: zodResolver(newCourtSchema),
    defaultValues: EMPTY_COURT,
    mode: 'onTouched',
  });
  const { isSubmitting } = form.formState;
  const focusAfterSubmit = useFocusAfterSubmit(form);

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(undefined);
    try {
      const created = await createCourt(toNewCourt(values));
      queryClient.setQueryData(courtQueryKey(created.id), created);
      await queryClient.invalidateQueries({ queryKey: COURTS_QUERY_KEY, exact: false });
      router.push(`${AdminPath.Courts}/${created.id}?created=1`);
    } catch (error) {
      const result = applyServerErrors(error, {
        setError: form.setError,
        fields: ['code', 'name', 'description', 'sortOrder'],
        codeFields: { COURT_CODE_TAKEN: 'code' },
      });
      setFormError(result.formMessage);
      focusAfterSubmit(result.firstField);
    }
  });

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild className="-ml-3">
        <Link href={AdminPath.Courts}>
          <ArrowLeft aria-hidden="true" />
          Danh sách sân
        </Link>
      </Button>

      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Thêm sân</h1>

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Thông tin sân</CardTitle>
          <CardDescription>
            Sân mới ở trạng thái Đang hoạt động. Mã sân dùng trên lịch và hóa đơn nên không đổi được
            sau khi tạo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={(event) => void onSubmit(event)} noValidate className="grid gap-5">
              <FormAlert message={formError} />
              <fieldset disabled={isSubmitting} className="m-0 grid min-w-0 gap-4 border-0 p-0">
                <legend className="sr-only">Thông tin sân</legend>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="code"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Mã sân</FormLabel>
                        <FormControl>
                          <Input
                            autoComplete="off"
                            autoCapitalize="characters"
                            spellCheck={false}
                            maxLength={COURT_CODE_MAX + 10}
                            className="font-mono uppercase"
                            {...field}
                          />
                        </FormControl>
                        <FormDescription>
                          Tối đa {COURT_CODE_MAX} ký tự: chữ không dấu, số, dấu gạch ngang. Ví dụ
                          S07.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="sortOrder"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Thứ tự hiển thị</FormLabel>
                        <FormControl>
                          <Input
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            maxLength={6}
                            {...field}
                          />
                        </FormControl>
                        <FormDescription>
                          Số nhỏ đứng trước; từ 0 đến {SORT_ORDER_MAX.toLocaleString('vi-VN')}.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Tên sân</FormLabel>
                      <FormControl>
                        <Input autoComplete="off" maxLength={COURT_NAME_MAX + 20} {...field} />
                      </FormControl>
                      <FormDescription>Tối đa {COURT_NAME_MAX} ký tự.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Mô tả (không bắt buộc)</FormLabel>
                      <FormControl>
                        <Textarea rows={3} maxLength={COURT_DESCRIPTION_MAX + 20} {...field} />
                      </FormControl>
                      <FormDescription>
                        Ví dụ: thảm mới, gần cửa ra vào. Tối đa {COURT_DESCRIPTION_MAX} ký tự.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </fieldset>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button variant="outline" asChild>
                  <Link href={AdminPath.Courts}>Hủy</Link>
                </Button>
                <SubmitButton pending={isSubmitting} pendingLabel="Đang tạo…">
                  Tạo sân
                </SubmitButton>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
