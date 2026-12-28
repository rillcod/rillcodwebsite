'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { CARD, DayProblem, DayWaiting, MAIN } from '@/components/learning/DayParts';

type Deck = { id: string; title: string; flashcard_cards?: Array<{ count: number }> };

/** A learner's practice cards. The set that needs them most comes first; the system chooses it. */
export function MyCards({ query }: { query: string }) {
  const [decks, setDecks] = useState<Array<Deck & { cards: number; due: number }> | null>(null);
  const [problem, setProblem] = useState(false);
  const load = useCallback(async () => {
    setProblem(false);
    try {
      const get = async (url: string) => { const res = await fetch(url, { cache: 'no-store' }); if (!res.ok) throw new Error(url); return res.json(); };
      const [list, stats] = await Promise.all([get(`/api/flashcards/decks${query}`), get('/api/flashcards/stats')]);
      const due = stats.data?.due_by_deck ?? {};
      setDecks((list.data as Deck[]).map((deck) => ({ ...deck, cards: deck.flashcard_cards?.[0]?.count ?? 0, due: due[deck.id] ?? 0 })).filter((deck) => deck.cards > 0).sort((a, b) => b.due - a.due));
    } catch { setProblem(true); }
  }, [query]);
  useEffect(() => { void load(); }, [load]);

  const first = decks?.find((deck) => deck.due > 0);
  return (
    <main className="mobile-page-root min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6">
        <h1 className="text-3xl font-bold sm:text-4xl">Practice cards</h1>
        {problem ? <DayProblem retry={() => void load()} /> : !decks ? <DayWaiting /> : !decks.length ? (
          <section className={`${CARD} space-y-3`}><h2 className="text-xl font-bold">No cards yet</h2><p>Your cards open with your lesson.</p><Link href="/dashboard/learning" className={MAIN}>Go to my lessons</Link></section>
        ) : <>
          {first ? (
            <section className="kid-pop space-y-4 rounded-3xl bg-primary p-6 text-primary-foreground sm:p-8">
              <p className="text-lg font-semibold">{first.due === 1 ? '1 card is' : `${first.due} cards are`} ready for you</p>
              <h2 className="break-words text-3xl font-bold leading-tight">{first.title}</h2>
              <Link href={`/dashboard/flashcards/${first.id}/review`} className="inline-flex min-h-14 w-full items-center justify-center rounded-2xl bg-background px-8 text-lg font-bold text-foreground sm:w-auto">Practise now</Link>
            </section>
          ) : <section className="kid-pop space-y-2 rounded-3xl border-2 border-emerald-600 bg-emerald-500/10 p-6"><h2 className="text-2xl font-bold">You remember them all for now</h2><p className="text-lg">Cards come back on the day you are about to forget them.</p></section>}
          {decks.length > (first ? 1 : 0) && (
            <section className="space-y-3">
              <h2 className="text-xl font-bold">{first ? 'Other cards' : 'Practise again'}</h2>
              <ul className="grid gap-3 sm:grid-cols-2">{decks.filter((deck) => deck !== first).map((deck, i) => <li key={deck.id} className="kid-pop" style={{ '--i': Math.min(i + 1, 8) } as React.CSSProperties}><Link href={`/dashboard/flashcards/${deck.id}/review`} className={`${CARD} block h-full`}><span className="block break-words text-lg font-bold">{deck.title}</span><span className="text-muted-foreground">{deck.due ? `${deck.due} of ${deck.cards} cards ready` : `${deck.cards} cards. All done for now`}</span></Link></li>)}</ul>
            </section>
          )}
        </>}
      </div>
    </main>
  );
}
