'use client';

import Link from 'next/link';

const PLAIN = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-card px-3.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50';
const MAIN = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50';

/** What to do with the draft that is open: finish it, or publish it and go straight to the next one. */
export function DraftBar({ missing, left, nextName, busy, editHref, onPublish, onNext }: {
  /** What it still needs, in words. */
  missing: readonly string[];
  /** Other drafts still waiting. */
  left: number;
  nextName: string | null;
  busy: boolean;
  editHref: string;
  onPublish: (thenNext: boolean) => void;
  onNext: () => void;
}) {
  const ready = missing.length === 0;
  return (
    <section aria-label="This draft" className={`rounded-lg border px-3 py-2.5 ${ready ? 'border-emerald-600/40 bg-emerald-500/10' : 'border-amber-500/40 bg-amber-500/10'}`}>
      <p className="text-sm font-semibold">{ready ? 'Draft, ready to publish. The family cannot see it yet.' : 'Draft, not finished yet'}</p>
      {!ready && <ul className="list-disc pl-5 text-sm leading-6">{missing.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {ready && <button type="button" disabled={busy} onClick={() => onPublish(left > 0)} className={MAIN}>{busy ? 'Publishing…' : left > 0 ? 'Publish, then next draft' : 'Publish'}</button>}
        <Link href={editHref} className={ready ? PLAIN : 'inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground hover:opacity-90'}>{ready ? 'Edit' : 'Finish writing it'}</Link>
        {left > 0 && <button type="button" disabled={busy} onClick={onNext} className={PLAIN}>{ready ? 'Skip' : 'Next draft'}</button>}
        {ready && left > 0 && <button type="button" disabled={busy} onClick={() => onPublish(false)} className="min-h-11 px-2 text-sm font-semibold text-primary disabled:opacity-50">Publish and stay here</button>}
      </div>
      {left > 0 && <p className="mt-1 text-sm text-muted-foreground">{left} more {left === 1 ? 'draft' : 'drafts'} waiting{nextName ? `. Next is ${nextName}` : ''}.</p>}
    </section>
  );
}
