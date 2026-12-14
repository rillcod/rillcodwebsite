'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowRightIcon,
  ExclamationTriangleIcon,
  XMarkIcon,
} from '@/lib/icons';
import { resolveResultCheckTarget, formatAccessCardCodeInput } from '@/lib/access-card-code';
import ResultCheckShell from '@/components/result-check/ResultCheckShell';
import RcQrScannerModal from '@/components/result-check/RcQrScannerModal';
import { QrCode } from 'lucide-react';

export default function ResultCheckEntryPage() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [recentCodes, setRecentCodes] = useState<string[]>([]);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Support deep links like /result-check?code=RC-1234-5678
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const qp = new URLSearchParams(window.location.search).get('code')?.trim();
    if (!qp) return;
    const target = resolveResultCheckTarget(qp) || qp;
    router.replace(`/result-check/${encodeURIComponent(target)}?via=link`);
  }, [router]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('rillcod_recent_rc_codes');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setRecentCodes(parsed.filter((x) => typeof x === 'string').slice(0, 3));
      }
    } catch { /* ignore storage restrictions */ }
  }, []);

  function rememberAndOpen(rawCode: string, via: 'typed' | 'link' | 'qr' = 'typed') {
    const target = resolveResultCheckTarget(rawCode);
    if (!target) {
      setError('Enter the 8-character RC code printed on your child’s access card (e.g. RC-1234-5678).');
      return;
    }
    try {
      const formatted = formatAccessCardCodeInput(target) || target;
      const next = [formatted, ...recentCodes.filter((c) => c !== formatted)].slice(0, 3);
      localStorage.setItem('rillcod_recent_rc_codes', JSON.stringify(next));
      setRecentCodes(next);
    } catch { /* ignore */ }
    setBusy(true);
    router.push(`/result-check/${encodeURIComponent(target)}?via=${via}`);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    rememberAndOpen(code, 'typed');
  }

  async function handlePasteFromClipboard() {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip) return;
      const formatted = formatAccessCardCodeInput(clip);
      if (formatted) {
        setCode(formatted);
        setError('');
        // If clipboard held a complete valid RC code, open immediately for 1-tap parent ease
        if (resolveResultCheckTarget(formatted)) {
          rememberAndOpen(formatted, 'typed');
        }
      }
    } catch {
      /* clipboard permission denied — user can long-press paste normally */
    }
  }

  return (
    <ResultCheckShell>
      <section className="mx-auto max-w-lg">
        <div className="rc-fade-up space-y-3 text-center">
          <p className="rc-display text-3xl font-extrabold tracking-tight text-foreground sm:text-5xl">
            RILLCOD
          </p>
          <h1 className="rc-display text-xl font-bold tracking-tight text-foreground sm:text-3xl">
            Check your child&apos;s result
          </h1>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-muted-foreground">
            Enter or paste the <span className="font-semibold text-foreground">8-character RC code</span> from your child&apos;s access card (or scan the QR code on the card).
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rc-fade-up-delay rc-panel mt-6 space-y-4 rounded-[1.75rem] p-5 sm:mt-8 sm:p-7"
        >
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="result-code" className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              RC student code
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-primary dark:text-primary-foreground px-2.5 py-1 text-[11px] font-black text-white shadow-xs transition-colors"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>Scan QR</span>
              </button>
              <button
                type="button"
                onClick={() => void handlePasteFromClipboard()}
                className="rounded-lg border border-border bg-card/80 px-2.5 py-1 text-[11px] font-bold text-foreground hover:bg-muted transition-colors"
              >
                Paste code
              </button>
            </div>
          </div>

          <div className="relative flex items-center overflow-hidden rounded-2xl border border-border bg-background focus-within:border-primary">
            <span className="pointer-events-none shrink-0 pl-4 text-lg font-black tracking-wider text-primary sm:text-xl">
              RC-
            </span>
            <input
              id="result-code"
              aria-describedby={error ? 'result-code-error result-code-help' : 'result-code-help'}
              aria-invalid={!!error}
              value={code}
              onChange={(event) => {
                setCode(formatAccessCardCodeInput(event.target.value));
                setError('');
              }}
              placeholder="1234-5678"
              inputMode="text"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              autoFocus
              maxLength={16}
              className="rc-input w-full border-0 bg-transparent px-2 py-4 text-center text-xl font-bold tracking-[0.22em] outline-none transition placeholder:tracking-normal sm:text-2xl"
            />
            {code ? (
              <button
                type="button"
                onClick={() => {
                  setCode('');
                  setError('');
                }}
                aria-label="Clear code"
                className="mr-2 inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <XMarkIcon className="h-5 w-5" />
              </button>
            ) : null}
          </div>

          {error && (
            <div
              id="result-code-error"
              role="alert"
              className="flex items-start gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-left text-sm text-rose-600 dark:text-rose-300"
            >
              <ExclamationTriangleIcon className="mt-0.5 h-5 w-5 shrink-0" />
              <p>{error}</p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="submit"
              disabled={busy}
              className="rc-cta rc-cta-pulse flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-bold tracking-wide disabled:opacity-70 sm:text-base"
            >
              {busy ? 'Opening…' : 'Open Result'}
              {!busy && <ArrowRightIcon className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-800 dark:border-slate-700 px-5 py-3.5 text-sm font-black text-white shadow-sm transition-colors sm:text-base"
            >
              <QrCode className="h-5 w-5" />
              <span>Scan QR Card</span>
            </button>
          </div>
          <RcQrScannerModal
            open={scannerOpen}
            onClose={() => setScannerOpen(false)}
            onDetected={(target) => {
              setScannerOpen(false);
              rememberAndOpen(target, 'qr');
            }}
          />

          {recentCodes.length > 0 && (
            <div className="pt-1 space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground text-center">
                Recently checked on this device
              </p>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {recentCodes.map((rc) => (
                  <button
                    key={rc}
                    type="button"
                    onClick={() => rememberAndOpen(rc, 'typed')}
                    className="min-h-8 rounded-lg border border-border bg-card px-2.5 py-1 font-mono text-xs font-bold text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                  >
                    RC-{rc}
                  </button>
                ))}
              </div>
            </div>
          )}

          <p id="result-code-help" className="text-center text-xs leading-relaxed text-muted-foreground">
            Works with both numeric codes (<span className="font-mono font-semibold text-foreground">RC-1234-5678</span>) and older alphanumeric cards (<span className="font-mono font-semibold text-foreground">RC-AB12-CD34</span>). First-time parents will link their details on the next screen.
          </p>

          <div className="pt-3 border-t border-border/60 text-center">
            <Link
              href="/login?type=parent"
              className="inline-flex min-h-10 items-center justify-center text-xs font-bold text-primary hover:underline"
            >
              Already have a Parent or Student login? Sign in →
            </Link>
          </div>
        </form>
      </section>
    </ResultCheckShell>
  );
}
