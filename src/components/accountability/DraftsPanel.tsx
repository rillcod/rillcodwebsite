import Link from 'next/link';
import type { DraftPile } from '@/lib/accountability/types';
import { BTN, CARD, Section } from './look';

/** Results a teacher wrote and nobody published. Old terms are kept apart, each with its own year. */
export default function DraftsPanel({ drafts }: { drafts: DraftPile[] | null }) {
  if (!drafts) return <p className={`${CARD} p-4 text-sm text-muted-foreground`}>This list could not be read. Press Refresh to try again.</p>;
  if (!drafts.length) return <p className={`${CARD} p-4 text-sm font-semibold text-emerald-700 dark:text-emerald-300`}>Every written result is published.</p>;
  const parts = [
    { key: 'now', title: 'This term', about: 'Written, but families cannot see them yet.', list: drafts.filter((d) => d.current) },
    { key: 'old', title: 'Earlier terms', about: 'Not part of this term’s figures.', list: drafts.filter((d) => !d.current) },
  ];
  return (
    <div className="space-y-6">
      {parts.filter((part) => part.list.length).map((part) => {
        const list = (
        <Section key={part.key} title={`${part.title} (${part.list.reduce((sum, d) => sum + d.results, 0)})`} about={part.about}
          action={part.key === 'now' ? <Link href="/dashboard/results" className={BTN}>Open results</Link> : undefined}>
          <ul className={`${CARD} divide-y divide-border overflow-hidden`}>
            {part.list.map((d) => (
              <li key={`${d.teacher}${d.term}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 p-4">
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">{d.teacher}</p>
                  <p className="break-words text-xs text-muted-foreground">{[d.term, ...d.courses].join(', ')}</p>
                </div>
                <div className="sm:text-right">
                  <p className="text-sm font-semibold tabular-nums text-foreground">{d.results} result{d.results === 1 ? '' : 's'}</p>
                  <p className="text-xs text-muted-foreground">
                    {[d.oldest_days !== null ? `oldest ${d.oldest_days} days` : null, d.not_here ? `${d.not_here} for learners not here now` : null].filter(Boolean).join(', ')}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Section>
        );
        // Old terms stay shut, so nobody takes them for this term’s work.
        return part.key === 'now' ? list : <details key={part.key} className="rounded-2xl border border-border p-4"><summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-foreground">Old results never published ({part.list.reduce((sum, d) => sum + d.results, 0)}). Not this term.</summary><div className="mt-3">{list}</div></details>;
      })}
    </div>
  );
}
