'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  UserIcon,
  ArrowRightIcon,
  ExclamationTriangleIcon,
  AcademicCapIcon,
  CheckCircleIcon,
} from '@/lib/icons';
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
            error: json?.error || 'No student record matches this RC code. Check the card and try again.',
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
      setError('Please enter a valid 8-character RC student number or scan code.');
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

  return (
    <ResultCheckShell>
      <div className="mx-auto max-w-xl space-y-6">
        <div className="text-center space-y-3">
          <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 ring-1 ring-primary/20 mb-1">
            <UserIcon className="h-7 w-7 text-primary" />
          </div>
          <h1 className="rc-display text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
            Link Your Child or Sibling
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed max-w-md mx-auto">
            {activeCode
              ? 'Confirm your child’s card below to unlock term results and connect all siblings under one family login.'
              : 'Enter the RC number printed on your child’s result slip or ID card. Have multiple children? Link each sibling in seconds.'}
          </p>
        </div>

        {!activeCode ? (
          <form onSubmit={handleStartClaim} className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-5 sm:p-8 shadow-xl space-y-4">
            <label htmlFor="student-code" className="block text-left text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">
              Child&apos;s RC student number
            </label>
            <div className="relative flex items-center overflow-hidden rounded-2xl border border-border bg-background focus-within:border-primary">
              <span className="pointer-events-none shrink-0 pl-4 text-lg font-black tracking-wider text-primary">
                RC-
              </span>
              <input
                id="student-code"
                autoFocus
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="search"
                value={code}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw.includes('/') || raw.toLowerCase().startsWith('http')) {
                    const extracted = resolveResultCheckTarget(raw);
                    setCode(extracted ? formatAccessCardCodeInput(extracted) : formatAccessCardCodeInput(raw));
                  } else {
                    setCode(formatAccessCardCodeInput(raw));
                  }
                  setError('');
                }}
                placeholder="1234-5678"
                maxLength={64}
                className="w-full min-h-12 border-0 bg-transparent px-3 py-4 text-center text-xl font-bold tracking-[0.25em] outline-none placeholder:tracking-normal touch-manipulation"
              />
            </div>
            {error && (
              <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
                <ExclamationTriangleIcon className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            <button
              type="submit"
              className="rc-cta rc-cta-pulse w-full flex items-center justify-center gap-2 rounded-2xl py-4 text-sm font-bold tracking-wide"
            >
              Find Student Card <ArrowRightIcon className="h-4 w-4" />
            </button>
            <p className="text-center text-xs text-muted-foreground">
              Already have a parent login? Sign in or enter any sibling&apos;s RC code above to link them in one tap.
            </p>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-primary/25 bg-primary/5 p-4">
              <div className="flex items-start gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <AcademicCapIcon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
                      {formattedActive}
                    </p>
                    {preview.found && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        <CheckCircleIcon className="h-3 w-3" /> Card matched
                      </span>
                    )}
                  </div>
                  {preview.loading ? (
                    <p className="text-xs text-muted-foreground mt-0.5">Checking student card…</p>
                  ) : preview.found ? (
                    <>
                      <p className="text-base font-black text-foreground truncate mt-0.5">
                        {preview.displayName}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {[preview.schoolName, preview.classLabel].filter(Boolean).join(' · ') || 'Rillcod Technologies'}
                      </p>
                    </>
                  ) : preview.error ? (
                    <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 mt-0.5">{preview.error}</p>
                  ) : (
                    <p className="text-sm font-bold text-foreground mt-0.5">Student Card</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={resetForAnotherCode}
                className="min-h-10 shrink-0 self-start sm:self-center rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground hover:bg-muted transition-colors"
              >
                Change RC Code
              </button>
            </div>

            {preview.found === false ? (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-center space-y-3">
                <ExclamationTriangleIcon className="mx-auto h-8 w-8 text-rose-500" />
                <p className="text-sm font-bold text-foreground">We couldn&apos;t find a student for {formattedActive}</p>
                <p className="text-xs text-muted-foreground">
                  Double-check the 8 characters printed after <span className="font-mono font-bold text-foreground">RC-</span> on your child&apos;s card or report slip.
                </p>
                <button
                  type="button"
                  onClick={resetForAnotherCode}
                  className="rc-cta inline-flex min-h-11 items-center justify-center rounded-xl px-5 py-2.5 text-xs font-bold"
                >
                  Enter Another RC Code
                </button>
              </div>
            ) : (
              <ParentClaim
                key={activeCode}
                code={activeCode}
                recordGaps={preview.recordGaps}
                autoOpen
                onClaimAnotherSibling={resetForAnotherCode}
              />
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-4 text-center pt-2">
          <Link href="/result-check" className="text-xs font-bold text-muted-foreground hover:text-foreground">
            ← Result Check Home
          </Link>
          <span className="text-border">·</span>
          <Link href="/dashboard/my-children" className="text-xs font-bold text-primary hover:underline">
            My Children Portal →
          </Link>
        </div>
      </div>
    </ResultCheckShell>
  );
}

export default function ParentClaimPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-background flex items-center justify-center p-4 public-page-root overflow-x-clip">
        <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Loading parent setup form…</p>
      </div>
    }>
      <ParentClaimContent />
    </Suspense>
  );
}
