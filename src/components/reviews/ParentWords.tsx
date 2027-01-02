'use client';

import { useEffect, useState } from 'react';
import { signed, type Review } from '@/lib/reviews/signed';

export const Stars = ({ rating }: { rating: number }) => <span role="img" aria-label={`${rating} out of 5`} className="text-lg tracking-wide text-amber-600 dark:text-amber-400">{'★'.repeat(rating)}<span className="text-muted-foreground/50">{'★'.repeat(5 - rating)}</span></span>;

/** What parents and learners really wrote. The whole part is left out until there is one. */
export function ParentWords({ reviews, className = '' }: { /** Left out, it asks for them itself. */ reviews?: Review[]; className?: string }) {
  const [list, setList] = useState<Review[]>(reviews ?? []);
  const given = reviews !== undefined;
  useEffect(() => {
    if (given) return;
    let on = true;
    void fetch('/api/reviews').then((r) => (r.ok ? r.json() : null)).then((j) => { if (on && Array.isArray(j?.data)) setList(j.data); }).catch(() => {});
    return () => { on = false; };
  }, [given]);
  if (!list.length) return null;
  return (
    <section className={`no-print ${className}`}>
      <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{list.every((r) => r.by === 'parent') ? 'What parents say' : list.every((r) => r.by === 'learner') ? 'What learners say' : 'What parents and learners say'}</h2>
      <ul className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {list.slice(0, 6).map((r) => (
          <li key={r.id} className="flex flex-col rounded-2xl border border-border bg-card p-6">
            {r.rating ? <Stars rating={r.rating} /> : null}
            <blockquote className="mt-2 flex-1 break-words text-base leading-relaxed text-foreground">{r.words}</blockquote>
            <p className="mt-4 text-sm text-muted-foreground"><strong className="text-foreground">{signed(r)}</strong>, {r.when}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
