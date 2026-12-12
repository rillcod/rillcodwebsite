'use client';

import { Suspense, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { liveSessionLike, sessionLabel } from '@/lib/reports/session-scope';

function CentralResultsRedirectInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const targetHref = (() => {
    const params = new URLSearchParams();
    const passThrough = ['class_id', 'course_id', 'student', 'report', 'school_id', 'term', 'year', 'report_term', 'report_period'];
    for (const key of passThrough) {
      const value = searchParams.get(key);
      if (value) params.set(key, value);
    }
    const qs = params.toString();
    return qs ? `/dashboard/results?${qs}` : '/dashboard/results';
  })();

  const writeHref = (() => {
    const params = new URLSearchParams();
    for (const key of ['class_id', 'course_id', 'student', 'school_id']) {
      const value = searchParams.get(key);
      if (value) params.set(key, value);
    }
    const qs = params.toString();
    return qs ? `/dashboard/reports/builder?${qs}` : '/dashboard/reports/builder';
  })();

  useEffect(() => {
    router.replace(targetHref);
  }, [router, targetHref]);

  const currentSession = sessionLabel(liveSessionLike());

  return (
    <div className="mx-auto max-w-xl px-4 py-12 text-center space-y-4">
      <h1 className="text-lg font-black text-foreground">Opening Get &amp; Print Results…</h1>
      <p className="text-xs font-medium text-muted-foreground">
        Class reports have been consolidated into Get &amp; Print Results and Write Reports ({currentSession}).
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
        <Link
          href={targetHref}
          className="inline-flex min-h-10 items-center justify-center rounded-xl bg-primary px-4 py-2 text-xs font-black text-primary-foreground shadow-sm hover:opacity-95"
        >
          Get &amp; Print Results
        </Link>
        <Link
          href={writeHref}
          className="inline-flex min-h-10 items-center justify-center rounded-xl border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-muted"
        >
          Write Reports
        </Link>
      </div>
    </div>
  );
}

export default function CentralResultsPage() {
  return (
    <Suspense fallback={null}>
      <CentralResultsRedirectInner />
    </Suspense>
  );
}
