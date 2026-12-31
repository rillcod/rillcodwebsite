'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { WeekStrip } from '@/components/classes/WeekStrip';
import { Sheet } from '@/components/people/Sheet';
import { MoreMenu } from '@/components/ui/MoreMenu';
import { Field, boxLook } from '@/components/forms/FormKit';
import { CardBoxes, type CardWords } from '@/components/flashcards/CardBoxes';
import { ShowCards } from '@/components/flashcards/ShowCards';
import FlashcardMarkdown from '@/components/flashcards/FlashcardMarkdown';
import { readPastedCards } from '@/lib/flashcards/paste';
import { cardSheetHtml } from '@/lib/flashcards/card-sheet';
import { printHtml } from '@/lib/print/print-document';

type Card = CardWords & { id: string };
type Draft = CardWords & { key: number };
type Deck = { id: string; title: string; is_public?: boolean | null; lesson_plan_id?: string | null; curriculum_week_number?: number | null; class_id?: string | null; classes?: { name?: string } | null };

const MAIN = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60';
const PLAIN = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50';
const ITEM = 'flex min-h-11 w-full items-center px-4 text-left text-sm font-medium';
const same = (words: string) => words.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const full = (card: CardWords) => !!card.front.trim() && !!card.back.trim();

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'It did not work. Please try again.');
  return json;
}
const said = (cause: unknown) => (cause instanceof Error && cause.message ? cause.message : 'It did not work. Please try again.');

/** One set of practice cards: read them, change them, add to them, show them to the class or print them. */
export default function FlashcardDeckPage() {
  const { deckId } = useParams() as { deckId: string };
  const router = useRouter();
  const params = useSearchParams();
  const { profile, loading: authLoading } = useAuth();
  const canEdit = profile?.role === 'admin' || profile?.role === 'teacher';
  const learner = profile?.role === 'student';

  const [deck, setDeck] = useState<Deck | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [problem, setProblem] = useState('');
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [editing, setEditing] = useState<Card | null>(null);
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState<'' | 'ai' | 'paste' | 'name'>(params.get('autoGenerate') === 'true' ? 'ai' : '');
  const [showing, setShowing] = useState(false);
  const [topic, setTopic] = useState(params.get('topic') ?? '');
  const [count, setCount] = useState('10');
  const [hard, setHard] = useState('medium');
  const [pasted, setPasted] = useState('');
  const [name, setName] = useState('');
  const next = useRef(1);
  const draftBox = useRef<HTMLElement>(null);

  const load = useCallback(async () => {
    setProblem('');
    try {
      const [set, list] = await Promise.all([send(`/api/flashcards/decks/${deckId}`, 'GET'), send(`/api/flashcards/decks/${deckId}/cards`, 'GET')]);
      setDeck(set.data); setCards(list.data ?? []); setName(set.data.title);
      // The name of a weekly set starts with its week. The topic is what comes after.
      setTopic((now) => now || String(set.data.title).replace(/^Week \d+[^:]*:\s*/i, ''));
    } catch (cause) { setProblem(said(cause)); } finally { setLoading(false); }
  }, [deckId]);
  useEffect(() => {
    if (!profile?.id) return;
    // A learner practises; the list with every answer is for teachers.
    if (learner) { router.replace(`/dashboard/flashcards/${deckId}/review`); return; }
    void load();
  }, [profile?.id, learner, deckId, load, router]);

  const unsaved = drafts.some((d) => d.front.trim() || d.back.trim());
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  if (authLoading || learner || (loading && !problem)) return <div aria-busy="true" className="mx-auto max-w-4xl space-y-4 p-6">{[1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-muted" />)}</div>;
  if (!deck) return (
    <div className="mx-auto max-w-md space-y-4 p-8 text-center">
      <h1 className="text-xl font-bold">These cards did not open</h1><p className="text-sm text-muted-foreground">{problem || 'They may have been deleted.'}</p>
      <div className="flex justify-center gap-2"><button type="button" onClick={() => { setLoading(true); void load(); }} className={MAIN}>Try again</button><Link href="/dashboard/flashcards" className={PLAIN}>All cards</Link></div>
    </div>
  );

  const run = async (what: string, job: () => Promise<void>) => { setBusy(what); try { await job(); } catch (cause) { toast.error(said(cause)); } finally { setBusy(''); } };
  /** New cards wait here to be read. Ones that are already in the set are left out. */
  const addDrafts = (list: CardWords[]) => {
    const had = new Set([...cards, ...drafts].map((c) => same(c.front)));
    const fresh = list.filter((c) => { const key = same(c.front); if (key && had.has(key)) return false; had.add(key); return true; });
    setDrafts((now) => [...now.filter((d) => d.front.trim() || d.back.trim()), ...fresh.map((c) => ({ ...c, key: next.current++ }))]);
    setTimeout(() => draftBox.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    return fresh.length;
  };
  const writeWithAi = () => run('ai', async () => {
    const json = await send('/api/ai/generate', 'POST', { type: 'flashcard', topic: topic.trim(), questionCount: Number(count), difficulty: hard });
    const list = (json.data?.cards ?? []).map((c: any) => ({ front: String(c.front ?? ''), back: String(c.back ?? ''), tags: Array.isArray(c.tags) ? c.tags : [], difficulty_level: hard })).filter(full);
    if (!list.length) throw new Error('The AI wrote nothing this time. Try again, or change the topic.');
    const added = addDrafts(list);
    setOpen('');
    if (!added) toast.info('The AI wrote only cards you already have. Try a narrower topic.');
  });
  const usePasted = () => {
    const list = readPastedCards(pasted);
    if (!list.length) { toast.error('No cards found. Put the question first, then the answer.'); return; }
    const added = addDrafts(list);
    setPasted(''); setOpen('');
    if (!added) toast.info('All of those cards are already in this set.');
  };
  const saveDrafts = () => run('drafts', async () => {
    const ready = drafts.filter(full);
    const json = await send(`/api/flashcards/decks/${deckId}/import`, 'POST', { format: 'json', data: ready.map(({ key: _key, ...c }) => c) });
    setCards((now) => [...now, ...json.data]);
    setDrafts((now) => now.filter((d) => !full(d) && (d.front.trim() || d.back.trim())));
    toast.success(`${ready.length} ${ready.length === 1 ? 'card is' : 'cards are'} saved.`);
  });
  const saveCard = () => editing && run('card', async () => {
    const json = await send(`/api/flashcards/cards/${editing.id}`, 'PATCH', editing);
    setCards((now) => now.map((c) => (c.id === editing.id ? json.data : c)));
    setEditing(null);
  });
  const removeCard = (card: Card) => {
    if (!confirm('Delete this card? It cannot be brought back.')) return;
    void run('card', async () => { await send(`/api/flashcards/cards/${card.id}`, 'DELETE'); setCards((now) => now.filter((c) => c.id !== card.id)); setEditing(null); });
  };
  const share = (is_public: boolean) => run('share', async () => { await send(`/api/flashcards/decks/${deckId}`, 'PATCH', { is_public }); setDeck((d) => d && { ...d, is_public }); toast.success(is_public ? 'Learners can see these cards now.' : 'Learners cannot see these cards now.'); });
  const rename = () => run('name', async () => { await send(`/api/flashcards/decks/${deckId}`, 'PATCH', { title: name }); setDeck((d) => d && { ...d, title: name.trim() }); setOpen(''); });
  const removeSet = () => {
    if (!confirm(`Delete "${deck.title}" and its ${cards.length} cards? They cannot be brought back.`)) return;
    void run('set', async () => { await send(`/api/flashcards/decks/${deckId}`, 'DELETE'); router.push('/dashboard/flashcards'); });
  };

  const back = params.get('return_class_id');
  const withWeek = !!deck.lesson_plan_id && !!deck.curriculum_week_number;
  const seen = !(deck.is_public === false && deck.lesson_plan_id);
  const ready = drafts.filter(full).length;
  const spin = <Loader2 className="h-4 w-4 animate-spin" />;

  return (
    <div className="mobile-page-root min-h-screen bg-background text-foreground">
      {showing && <ShowCards title={deck.title} cards={cards.map((c) => ({ ...c, template: c.template ?? undefined }))} onClose={() => setShowing(false)} />}
      {open === 'ai' && (
        <Sheet title="Let the AI write cards" note="You read them before they are saved." onClose={() => setOpen('')} foot={<button type="button" onClick={() => void writeWithAi()} disabled={!topic.trim() || busy === 'ai'} className={`${MAIN} w-full`}>{busy === 'ai' ? <>{spin} Writing…</> : 'Write them'}</button>}>
          <div className="space-y-4">
            <Field label="Topic, or your notes"><textarea rows={4} value={topic} onChange={(e) => setTopic(e.target.value)} className={boxLook()} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="How many"><select value={count} onChange={(e) => setCount(e.target.value)} className={boxLook()}>{[5, 10, 15, 20, 30].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
              <Field label="How hard"><select value={hard} onChange={(e) => setHard(e.target.value)} className={boxLook()}><option value="easy">Easy</option><option value="medium">Middle</option><option value="hard">Hard</option></select></Field>
            </div>
          </div>
        </Sheet>
      )}
      {open === 'paste' && (
        <Sheet title="Paste many cards" note="Copy two columns from Excel or Google Sheets: question, then answer. Or write one on each line." onClose={() => setOpen('')} foot={<button type="button" onClick={usePasted} disabled={!pasted.trim()} className={`${MAIN} w-full`}>Read them</button>}>
          <Field label="Your cards"><textarea rows={8} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={'What is a loop? = Something that repeats\nWhat is a sprite? = A character in Scratch'} className={boxLook()} /></Field>
        </Sheet>
      )}
      {open === 'name' && (
        <Sheet title="Change the name" onClose={() => setOpen('')} foot={<button type="button" onClick={() => void rename()} disabled={!name.trim() || busy === 'name'} className={`${MAIN} w-full`}>Save</button>}>
          <Field label="Name of the set"><input value={name} onChange={(e) => setName(e.target.value)} className={boxLook()} /></Field>
        </Sheet>
      )}

      <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6">
        <WeekStrip kind="cards" id={deckId} current="cards" />
        <header>
          <Link href={back ? `/dashboard/classes/${back}?operation=teaching` : '/dashboard/flashcards'} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> {back ? 'Back to class' : 'All cards'}</Link>
          <h1 className="break-words text-2xl font-bold tracking-tight sm:text-3xl">{deck.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{[deck.classes?.name, `${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`, seen ? 'learners can see them' : withWeek ? 'they go out with their week' : 'learners cannot see them yet'].filter(Boolean).join(', ')}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {cards.length > 0 && <button type="button" onClick={() => setShowing(true)} className={MAIN}>Show the class</button>}
            {canEdit && !seen && !withWeek && cards.length > 0 && <button type="button" onClick={() => void share(true)} disabled={busy === 'share'} className={PLAIN}>Let learners see them</button>}
            {cards.length > 0 && <button type="button" onClick={() => printHtml(cardSheetHtml({ title: deck.title, about: deck.classes?.name, cards }, window.location.origin))} className={PLAIN}>Print to cut out</button>}
            {canEdit && (
              <MoreMenu label="More" className={PLAIN}>
                <button type="button" onClick={() => setOpen('name')} className={ITEM}>Change the name</button>
                {deck.lesson_plan_id && withWeek && <Link href={`/dashboard/lesson-plans/${deck.lesson_plan_id}`} className={ITEM}>Open the class plan</Link>}
                {deck.lesson_plan_id && !withWeek && seen && <button type="button" onClick={() => void share(false)} className={ITEM}>Hide from learners</button>}
                {cards.length > 0 && <a href={`/api/flashcards/decks/${deckId}/export?format=csv`} download className={ITEM}>Save a copy for Excel</a>}
                <button type="button" onClick={removeSet} className={`${ITEM} text-rose-600 dark:text-rose-400`}>Delete the set</button>
              </MoreMenu>
            )}
          </div>
        </header>

        {canEdit && (
          <section ref={draftBox} className="scroll-mt-20 space-y-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
            <h2 className="text-lg font-bold">{drafts.length ? 'New cards, not saved yet' : cards.length ? 'Add cards' : 'Add the first cards'}</h2>
            {drafts.map((draft, i) => (
              <div key={draft.key} className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
                <div className="flex items-center justify-between"><p className="font-bold">New card {i + 1}</p><button type="button" onClick={() => setDrafts((now) => now.filter((d) => d.key !== draft.key))} className="min-h-11 px-2 text-sm font-semibold text-rose-700 underline underline-offset-2 dark:text-rose-400">Leave out</button></div>
                <CardBoxes card={draft} onChange={(patch) => setDrafts((now) => now.map((d) => (d.key === draft.key ? { ...d, ...patch } : d)))} />
              </div>
            ))}
            {ready > 0 && <button type="button" onClick={() => void saveDrafts()} disabled={busy === 'drafts'} className={`${MAIN} w-full`}>{busy === 'drafts' && spin} Save {ready} {ready === 1 ? 'card' : 'cards'}</button>}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setDrafts((now) => [...now, { key: next.current++, front: '', back: '' }])} className={PLAIN}>Write {drafts.length ? 'one more' : 'a card'}</button>
              <button type="button" onClick={() => setOpen('ai')} className={PLAIN}>Let the AI write</button>
              <button type="button" onClick={() => setOpen('paste')} className={PLAIN}>Paste many</button>
            </div>
          </section>
        )}
        {!canEdit && !cards.length && <p className="rounded-2xl border border-border bg-card p-8 text-center font-semibold">There are no cards in this set yet.</p>}

        <ol className="space-y-3">
          {cards.map((card, i) => (
            <li key={card.id} className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
              {editing?.id === card.id ? (
                <div className="space-y-4">
                  <CardBoxes card={editing} onChange={(patch) => setEditing((now) => now && { ...now, ...patch })} />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => void saveCard()} disabled={!full(editing) || busy === 'card'} className={MAIN}>Save</button>
                    <button type="button" onClick={() => setEditing(null)} className={PLAIN}>Cancel</button>
                    <button type="button" onClick={() => removeCard(card)} className="ml-auto min-h-11 px-2 text-sm font-semibold text-rose-700 underline underline-offset-2 dark:text-rose-400">Delete</button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-3">
                  <span className="w-6 shrink-0 text-sm font-semibold text-muted-foreground">{i + 1}</span>
                  <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2 sm:gap-6">
                    <div className="min-w-0">{card.front_image_url && <img src={card.front_image_url} alt="" className="mb-2 max-h-28 rounded-lg object-contain" />}<FlashcardMarkdown content={card.front} className="break-words text-base font-bold" /></div>
                    <div className="min-w-0">{card.back_image_url && <img src={card.back_image_url} alt="" className="mb-2 max-h-28 rounded-lg object-contain" />}<FlashcardMarkdown content={card.back} className="break-words text-base" /></div>
                  </div>
                  {canEdit && <button type="button" onClick={() => setEditing(card)} aria-label={`Change card ${i + 1}`} className="min-h-11 shrink-0 px-2 text-sm font-semibold text-primary underline underline-offset-2">Change</button>}
                </div>
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
