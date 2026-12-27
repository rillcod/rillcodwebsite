'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import ResultCheckShell from '@/components/result-check/ResultCheckShell';
import ParentClaim from '@/components/verify/ParentClaim';
import { formatAccessCardCodeDisplay, formatAccessCardCodeInput, resolveResultCheckTarget } from '@/lib/access-card-code';

type StudentPreview = {
  loading: boolean;
  found?: boolean;
  error?: string;
  displayName?: string;
  schoolName?: string | null;
  classLabel?: string | null;
  recordGaps?: { needsGender?: boolean; needsAge?: boolean };
};

function ParentClaimContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const initialCode = searchParams.get('code') || '';
  const resolvedInitial = resolveResultCheckTarget(initialCode) || initialCode.trim();
  const [code, setCode] = useState(formatAccessCardCodeInput(initialCode) || initialCode);
  const [activeCode, setActiveCode] = useState(resolvedInitial);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<StudentPreview>({ loading: false });

  useEffect(() => {
    if (!activeCode) {
      setPreview({ loading: false });
      return;
    }
    let cancelled = false;
    setPreview({ loading: true });
    fetch(`/api/parent-claim/session-link?code=${encodeURIComponent(activeCode)}`, { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !json?.found) {
          setPreview({
            loading: false,
            found: false,
            error: json?.error || 'We did not find that number. Please look at the card and type it again.',
          });
          return;
        }
        setPreview({
          loading: false,
          found: true,
          displayName: json.student?.displayName || 'Student',
          schoolName: json.student?.schoolName || null,
          classLabel: json.student?.classLabel || null,
          recordGaps: json.recordGaps ?? undefined,
        });
      })
      .catch(() => {
        if (!cancelled) setPreview({ loading: false });
      });
    return () => {
      cancelled = true;
    };
  }, [activeCode]);

  function handleStartClaim(e: React.FormEvent) {
    e.preventDefault();
    const resolved = resolveResultCheckTarget(code) || code.trim();
    if (!resolved) {
      setError('Please type the 8 letters and numbers after RC.');
      return;
    }
    setError('');
    setActiveCode(resolved);
    router.replace(`/parent-claim?code=${encodeURIComponent(resolved)}`);
  }

  function resetForAnotherCode() {
    setCode('');
    setError('');
    setActiveCode('');
    router.replace('/parent-claim');
  }

  const formattedActive = formatAccessCardCodeDisplay(activeCode) || activeCode.toUpperCase();

  const main = 'inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground';
  return (
    <ResultCheckShell portalLabel="For parents">
      <div className="mx-auto max-w-xl space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Add your child</h1>
          <p className="mt-1 text-base text-muted-foreground">Then you can see their results and home practice in one place.</p>
        </div>

        {!activeCode || preview.found === false ? (
          <form onSubmit={handleStartClaim} className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
            {preview.found === false && (
              <p role="alert" className="text-sm text-destructive">{preview.error || `We did not find ${formattedActive}. Please check the card and type it again.`}</p>
            )}
            <label htmlFor="student-code" className="block text-sm font-medium text-foreground">The number on your child&apos;s card or result
              <span className="mt-1.5 flex items-center overflow-hidden rounded-xl border border-border bg-card focus-within:border-primary">
                <span className="shrink-0 pl-4 pr-1 text-lg font-semibold text-muted-foreground">RC-</span>
                <input
                  id="student-code" autoFocus autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="search" value={code} maxLength={64}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const link = raw.includes('/') ? resolveResultCheckTarget(raw) : null;
                    setCode(formatAccessCardCodeInput(link || raw));
                    setError('');
                  }}
                  className="min-h-12 w-full border-0 !bg-transparent px-2 text-xl font-semibold tracking-widest text-foreground outline-none"
                />
              </span>
              <span className="mt-1.5 block text-sm font-normal text-muted-foreground">It starts with RC. You can also scan the square code with your phone camera.</span>
            </label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <button type="submit" className={main}>Find my child</button>
          </form>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
              <div className="min-w-0">
                <p className="break-words text-base font-semibold text-foreground">{preview.loading ? 'Looking…' : preview.displayName || formattedActive}</p>
                <p className="break-words text-sm text-muted-foreground">{[preview.schoolName, preview.classLabel].filter(Boolean).join(' · ') || formattedActive}</p>
              </div>
              <button type="button" onClick={resetForAnotherCode} className="min-h-11 shrink-0 text-sm font-semibold text-primary underline">Not this child</button>
            </div>
            <ParentClaim key={activeCode} code={activeCode} recordGaps={preview.recordGaps} autoOpen onClaimAnotherSibling={resetForAnotherCode} />
          </>
        )}

        <p className="flex flex-wrap justify-center gap-x-6 text-center">
          <Link href="/login?type=parent" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline">I already have a login</Link>
          <Link href="/result-check" className="inline-flex min-h-11 items-center text-sm font-semibold text-muted-foreground underline">Only see a result</Link>
        </p>
      </div>
    </ResultCheckShell>
  );
}

export default function ParentClaimPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-background flex items-center justify-center p-4 public-page-root overflow-x-clip">
        <p className="text-sm text-muted-foreground">Opening…</p>
      </div>
    }>
      <ParentClaimContent />
    </Suspense>
  );
}
