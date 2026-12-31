'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { SiteSwitch } from '@/components/lab/SiteSwitch';
import { languageName } from '@/lib/lab/work';

type Work = { id: string; kind: 'code' | 'folio'; title: string; about: string; at: string; learner: string; className: string };
const FIRST = 12;

/** What learners made by themselves, newest first. It is shown for encouragement and gives no marks. */
export function LearnersOwnWork() {
  const [work, setWork] = useState<Work[] | null>(null);
  const [problem, setProblem] = useState(false);
  const [all, setAll] = useState(false);
  const load = () => { setProblem(false); fetch('/api/project-groups?work=1', { cache: 'no-store' }).then(async (res) => { if (!res.ok) throw new Error(); setWork((await res.json()).work); }).catch(() => setProblem(true)); };
  useEffect(load, []);
  if (problem) return <p role="alert" className="px-4 py-6 text-[15px] sm:px-6 md:px-10">Learners’ own work could not be loaded. <button type="button" onClick={load} className="min-h-11 font-semibold text-primary">Try again</button></p>;
  if (!work) return null;
  return (
    <section aria-label="Made by learners" className="space-y-3 px-4 py-6 sm:px-6 md:px-10">
      <h2 className="text-xl font-bold">Made by learners themselves</h2>
      {!work.length && <p className="text-[15px] text-muted-foreground">Nothing yet. Work saved in the Playground or a portfolio shows here.</p>}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {(all ? work : work.slice(0, FIRST)).map((one) => (
          <li key={one.id} className="rounded-2xl border border-border bg-card p-4">
            <p className="break-words font-bold">{one.title}</p>
            <p className="text-sm text-muted-foreground">{one.learner}{one.className ? `, ${one.className}` : ''}</p>
            <p className="text-sm text-muted-foreground">{one.kind === 'code' ? languageName(one.about) : one.about}{one.at ? `, ${new Date(one.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</p>
            {one.kind === 'code' && <Link href={`/dashboard/playground?project=${one.id}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">Open and run it</Link>}
            {one.kind === 'code' && one.about.toLowerCase() === 'html' && <SiteSwitch projectId={one.id} staff />}
          </li>
        ))}
      </ul>
      {!all && work.length > FIRST && <button type="button" onClick={() => setAll(true)} className="min-h-11 font-semibold text-primary">Show all {work.length}</button>}
    </section>
  );
}
