import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';
import { SiteFooter } from '@/components/layout/site-footer';

/** Sign-in and sign-up: one focused card, no navigation that competes with the form. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <main
        id="main-content"
        className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:py-16"
      >
        <div className="w-full max-w-md space-y-6">
          <Link
            href="/"
            className="mx-auto flex w-fit rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Logo />
          </Link>
          {children}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
