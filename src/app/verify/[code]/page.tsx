'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { brandAssets, brandContact } from '@/config/brand';
import { partLabel } from '@/lib/academic/course-part';
import { longDate, properName } from '@/lib/certificates/certificate';

type Checked = { withdrawn: boolean; name: string | null; course: string | null; programme: string | null; part: number | null; term: string | null; school: string | null; number: string; code: string; date: string };

/** What someone sees after scanning a certificate: is it real, and whose is it? */
export default function VerifyCodePage() {
  const { code } = useParams<{ code: string }>();
  const [paper, setPaper] = useState<Checked | null>(null);
  const [problem, setProblem] = useState('');
  const check = useCallback(async () => {
    setProblem('');
    try {
      const res = await fetch(`/api/public/verify-certificate?code=${encodeURIComponent(code.toUpperCase())}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.found) { setPaper(json.certificate); return; }
      // Not a certificate, so it may be the code of a result or an ID card.
      if (res.status === 404) { window.location.replace(`/result-check/${encodeURIComponent(code)}?via=qr`); return; }
      setProblem(json.error || 'The check did not work. Please try again.');
    } catch { setProblem('Check your internet and try again.'); }
  }, [code]);
  useEffect(() => { void check(); }, [check]);

  const facts = paper && ([
    ['Course', [paper.course, paper.part && partLabel(paper.part)].filter(Boolean).join(', ')], ['Programme', paper.programme], ['When', paper.term], ['School', paper.school],
    ['Date given', longDate(paper.date)], ['Code', paper.code], ['Certificate number', paper.number],
  ] as const).filter(([, value]) => value);
  return (
    <div className="public-page-root min-h-dvh bg-background text-foreground">
      <header className="border-b border-border bg-card"><div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3"><Link href="/" className="flex min-h-11 items-center gap-3 font-bold"><img src={brandAssets.logo} alt="" className="h-9 w-auto" />{brandContact.displayName}</Link></div></header>
      <main className="mx-auto max-w-2xl space-y-6 px-4 py-8">
        {!paper && !problem && <p role="status" className="py-16 text-center text-lg text-muted-foreground">Checking the certificate…</p>}
        {problem && <div className="space-y-4 py-12 text-center"><p role="alert" className="text-lg">{problem}</p><button type="button" onClick={() => void check()} className="min-h-12 rounded-xl bg-primary px-6 font-semibold text-primary-foreground">Try again</button></div>}
        {paper && facts && (
          <>
            <section className={`rounded-2xl border-2 p-5 sm:p-7 ${paper.withdrawn ? 'border-rose-600 bg-rose-500/10' : 'border-emerald-600 bg-emerald-500/10'}`}>
              <p className="text-lg font-bold">{paper.withdrawn ? 'This certificate was withdrawn' : 'This certificate is real'}</p>
              <h1 className="mt-2 break-words text-3xl font-bold sm:text-4xl">{properName(paper.name ?? 'Learner')}</h1>
              <p className="mt-2 text-[15px]">{paper.withdrawn ? 'Rillcod Technologies took it back, so it no longer counts.' : 'Rillcod Technologies gave it. Check that the name is the same on the paper.'}</p>
            </section>
            <dl className="divide-y divide-border rounded-2xl border border-border bg-card px-5">{facts.map(([label, value]) => <div key={label} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:justify-between sm:gap-6"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="break-words font-semibold sm:text-right">{value}</dd></div>)}</dl>
            <p className="text-[15px]">Is something wrong? <a href={`mailto:${brandContact.email}`} className="font-semibold text-primary underline">Write to us</a>, or <Link href="/verify" className="font-semibold text-primary underline">check another code</Link>.</p>
          </>
        )}
      </main>
    </div>
  );
}
