'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import Modal from '@/components/ui/Modal';
import { ScaledIframePreview } from '@/components/finance/ops/ScaledIframePreview';
import { CardView } from '@/components/cards/CardView';
import { cardHolders, cardPaper, designFor, loadCardStuff, printClassCards, USUAL_CARDS, type CardChoice, type CardPerson, type CardRoom, type CardStuff } from '@/lib/cards/class-cards';
import { cardSheet, type CardConfig } from '@/lib/cards/printCard';
import { compareClassNames } from '@/lib/cards/exportRoster';

const INPUT = 'min-h-11 w-full min-w-0 rounded-lg border border-border bg-background px-3 text-base text-foreground focus:border-primary focus:outline-none sm:text-sm';
const ROW = 'flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2';
const STEP = 'inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border text-xl text-foreground disabled:opacity-40';
const words = (error: unknown) => (error instanceof TypeError ? 'No internet. Please try again.' : error instanceof Error && error.message ? error.message : 'The cards could not be prepared. Please try again.');
const some = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '));

/** ID and login cards of one class: see the real sheet, choose who and what, then print. */
export function CardMaker({ room, people, only, mayDesign, onClose }: {
  room: CardRoom;
  people: readonly CardPerson[];
  /** Open with just this learner ticked. */
  only?: string;
  mayDesign: boolean;
  onClose: () => void;
}) {
  const [stuff, setStuff] = useState<CardStuff | null>(null);
  const [problem, setProblem] = useState('');
  const [choice, setChoice] = useState<CardChoice>(USUAL_CARDS);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(only ? [only] : people.map((one) => one.id)));
  const [find, setFind] = useState('');
  const [grade, setGrade] = useState('');
  const [html, setHtml] = useState('');
  /** One card large enough to read, or the whole sheet. */
  const [whole, setWhole] = useState(false);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const set = (part: Partial<CardChoice>) => setChoice((now) => ({ ...now, ...part }));

  const load = useCallback(() => { setProblem(''); loadCardStuff(room.id).then(setStuff, (error) => setProblem(words(error))); }, [room.id]);
  useEffect(load, [load]);

  const grades = useMemo(() => [...new Set(people.map((one) => one.grade || '').filter(Boolean))].sort(compareClassNames), [people]);
  const shown = people.filter((one) => (!grade || one.grade === grade) && (!find.trim() || (one.full_name || '').toLowerCase().includes(find.trim().toLowerCase())));
  const going = useMemo(() => people.filter((one) => chosen.has(one.id)), [people, chosen]);
  const allShown = shown.length > 0 && shown.every((one) => chosen.has(one.id));
  const tick = (ids: string[], on: boolean) => setChosen((now) => { const next = new Set(now); for (const id of ids) if (on) next.add(id); else next.delete(id); return next; });

  const noPassword = stuff && choice.login ? going.filter((one) => !stuff.logins.find((login) => login.id === one.id)?.temp_password).map((one) => one.full_name || 'Learner') : [];
  const plan = stuff ? cardSheet(stuff.design, { fixedSize: true, large: choice.large }) : null;
  const sheets = plan ? Math.ceil(going.length / plan.perSheet) : 0;
  const size = (large: boolean) => { if (!stuff) return ''; const one = cardSheet(stuff.design, { fixedSize: true, large }); return `${Math.round(one.width * one.zoom)} × ${Math.round(one.height * one.zoom)} mm`; };

  useEffect(() => {
    if (!stuff || !going.length || !whole) return;
    let on = true;
    const wait = window.setTimeout(() => { cardPaper(stuff, going, room, choice, { look: 'sheet' }).then((page) => { if (on) setHtml(page); }, (error) => { if (on) setProblem(words(error)); }); }, 150);
    return () => { on = false; window.clearTimeout(wait); };
    // The class itself does not change while this is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stuff, going, choice, whole]);
  const cards = useMemo(() => (stuff ? cardHolders(going, stuff.logins, room, choice.order) : []), [stuff, going, room, choice.order]);
  const design = useMemo(() => (stuff ? designFor(stuff.design, { login: choice.login }) as unknown as CardConfig : null), [stuff, choice.login]);
  const seen = Math.min(at, Math.max(0, cards.length - 1));

  const print = async () => {
    if (!stuff) return;
    setBusy(true); setProblem('');
    try {
      const missed = await printClassCards(room, going, choice, stuff);
      if (missed) toast.error(`${missed} ${missed === 1 ? 'card was' : 'cards were'} not saved on record. Please print again before giving ${missed === 1 ? 'it' : 'them'} out.`);
    } catch (error) { setProblem(words(error)); } finally { setBusy(false); }
  };

  const pick = (name: string, on: boolean, title: string, about: string, go: () => void) => (
    <label key={title} className={`${ROW} rounded-xl border ${on ? 'border-primary bg-primary/10' : 'border-border'}`}>
      <input type="radio" name={name} className="h-5 w-5 shrink-0 accent-primary" checked={on} onChange={go} />
      <span className="min-w-0"><span className="block text-sm font-semibold">{title}</span><span className="block text-sm text-muted-foreground">{about}</span></span>
    </label>
  );

  return (
    <Modal
      isOpen onClose={onClose} size="xl" title="ID and login cards"
      footer={
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p aria-live="polite" className="text-sm text-muted-foreground">{going.length === 0 ? 'Choose at least one learner.' : plan ? `${going.length} ${going.length === 1 ? 'card' : 'cards'} on ${sheets} ${sheets === 1 ? 'sheet' : 'sheets'} of A4` : ''}</p>
          <button type="button" disabled={!stuff || !going.length || busy} onClick={() => void print()} className="min-h-11 rounded-lg bg-primary px-6 text-sm font-bold text-primary-foreground disabled:opacity-50">
            {busy ? 'Getting them ready…' : going.length ? `Print ${going.length} ${going.length === 1 ? 'card' : 'cards'}` : 'Print'}
          </button>
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-5 text-foreground lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start">
        <div className="min-w-0 space-y-2 lg:order-2">
          {problem && <p role="alert" className="text-sm font-semibold text-destructive">{problem} {!stuff && <button type="button" onClick={load} className="min-h-11 font-bold text-primary underline">Try again</button>}</p>}
          {noPassword.length > 0 && <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">No password is saved for {some(noPassword)}. The card will say “Ask your teacher”. You can make one under Print, Logins for the class.</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label="What to look at" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              {([[false, 'One card'], [true, 'Whole sheet']] as const).map(([on, name]) => <button key={name} type="button" aria-pressed={whole === on} onClick={() => setWhole(on)} className={`min-h-10 rounded-md px-3 text-sm font-bold ${whole === on ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'}`}>{name}</button>)}
            </div>
            {!whole && cards.length > 1 && (
              <div className="flex items-center gap-1 text-sm">
                <button type="button" aria-label="Card before" disabled={seen === 0} onClick={() => setAt(seen - 1)} className={STEP}>‹</button>
                <span className="min-w-16 text-center tabular-nums text-muted-foreground">{seen + 1} of {cards.length}</span>
                <button type="button" aria-label="Next card" disabled={seen === cards.length - 1} onClick={() => setAt(seen + 1)} className={STEP}>›</button>
              </div>
            )}
          </div>
          {!going.length || !design ? !problem && <p role="status" className="rounded-lg border border-border p-6 text-center text-sm text-muted-foreground">{going.length ? 'Getting the cards…' : 'The cards you choose show here.'}</p>
            : whole ? html && <ScaledIframePreview html={html} label={sheets > 1 ? `Sheet 1 of ${sheets}` : 'Your sheet'} minHeight={400} />
              : <div className="rounded-xl bg-muted p-3 sm:p-5"><CardView holder={cards[seen]} design={design} zoom={1.6} /></div>}
          {mayDesign && <a href={`/dashboard/card-studio?type=student&class_id=${room.id}`} className="inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline">Change the colours and design</a>}
        </div>

        <div className="min-w-0 space-y-5">
          <fieldset>
            <legend className="pb-2 text-sm font-bold">What is on the card</legend>
            <div className="grid gap-2">
              {pick('kind', choice.login, 'ID and login', 'Name, class, scan code, email and password', () => set({ login: true }))}
              {pick('kind', !choice.login, 'ID only', 'No email or password, safe to wear', () => set({ login: false }))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="pb-2 text-sm font-bold">Size</legend>
            <div className="grid grid-cols-2 gap-2">
              {pick('size', !choice.large, 'As designed', size(false), () => set({ large: false }))}
              {pick('size', choice.large, 'Larger', size(true) && `${size(true)}, same paper`, () => set({ large: true }))}
            </div>
          </fieldset>
          {grades.length > 1 && (
            <label className="block space-y-1 text-sm font-bold">Order
              <select className={`${INPUT} font-normal`} value={choice.order} onChange={(e) => set({ order: e.target.value as CardChoice['order'] })}>
                <option value="grade">Class, then A to Z</option><option value="name">A to Z</option>
              </select>
            </label>
          )}
          <fieldset>
            <legend className="pb-2 text-sm font-bold">For whom ({going.length} of {people.length})</legend>
            <div className="rounded-xl border border-border">
              {(people.length > 8 || grades.length > 1) && (
                <div className="grid gap-2 border-b border-border p-2 sm:grid-cols-2">
                  <input type="search" aria-label="Find a learner" placeholder="Find a name" value={find} onChange={(e) => setFind(e.target.value)} className={INPUT} />
                  {grades.length > 1 && <select aria-label="Show one class" value={grade} onChange={(e) => setGrade(e.target.value)} className={INPUT}><option value="">All classes</option>{grades.map((one) => <option key={one}>{one}</option>)}</select>}
                </div>
              )}
              <div className="flex items-center justify-between gap-2 border-b border-border pr-3">
                <label className={`${ROW} text-sm font-semibold`}><input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={allShown} disabled={!shown.length} onChange={() => tick(shown.map((one) => one.id), !allShown)} />{grade || find.trim() ? `All ${shown.length} shown here` : `Everyone (${people.length})`}</label>
                {(grade || find.trim()) && shown.length > 0 && <button type="button" onClick={() => setChosen(new Set(shown.map((one) => one.id)))} className="min-h-11 text-sm font-bold text-primary">Only these</button>}
              </div>
              {shown.length === 0 ? <p className="p-3 text-sm text-muted-foreground">Nobody by that name.</p> : (
                <ul className="max-h-72 divide-y divide-border overflow-y-auto overscroll-contain">
                  {shown.map((one) => (
                    <li key={one.id}><label className={ROW}>
                      <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={chosen.has(one.id)} onChange={() => tick([one.id], !chosen.has(one.id))} />
                      <span className="min-w-0 flex-1 break-words text-sm">{one.full_name || 'Learner'}</span><span className="shrink-0 text-sm text-muted-foreground">{one.grade}</span>
                    </label></li>
                  ))}
                </ul>
              )}
            </div>
          </fieldset>
        </div>
      </div>
    </Modal>
  );
}
