'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { SheetLayout, SheetLook } from '@/lib/reports/office-printables';

export type PrintPaper = 'cards' | 'broadsheet' | 'summary' | 'names';
export type PrintPerson = { id: string; name: string; /** The school class, such as Basic 5. */ grade: string; /** The Rillcod class. */ className: string; schoolName: string; /** Report cards of the term shown. */ cards: number };

const PAPERS: Array<{ id: PrintPaper; name: string; about: string }> = [
  { id: 'cards', name: 'Report cards', about: 'One page for each result, to give to families' },
  { id: 'broadsheet', name: 'Class broadsheet', about: 'Every mark side by side, with positions. Each section on its own page' },
  { id: 'summary', name: 'Results summary', about: 'One line for each learner: class, section, score, grade and RC code' },
  { id: 'names', name: 'List of names', about: 'Choose the columns: grade, email, signature and others' },
];
const LAYOUTS: Array<{ id: SheetLayout; name: string; about: string }> = [
  { id: 'grouped', name: 'Grouped by class', about: 'A heading for each class, with its learners under it' },
  { id: 'list', name: 'One list', about: 'Everyone from A to Z, with the class in its own column' },
];
const learners = (n: number) => `${n} ${n === 1 ? 'learner' : 'learners'}`;

/** The one place for printing results: which paper, then for whom. */
export function PrintResults({ people, ticked, term, onPrint, onClose }: {
  /** The learners in the list on the screen. */
  people: readonly PrintPerson[];
  /** Already ticked in that list. */
  ticked: ReadonlySet<string>;
  term: string;
  /** Gives back what went wrong, in words, or nothing. */
  onPrint: (paper: PrintPaper, ids: string[], look: SheetLook) => Promise<string | void> | string | void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [paper, setPaper] = useState<PrintPaper>('cards');
  const [layout, setLayout] = useState<SheetLayout>('grouped');
  const [showStatus, setShowStatus] = useState(true);
  const [some, setSome] = useState(() => people.some((one) => ticked.has(one.id)));
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(people.filter((one) => ticked.has(one.id)).map((one) => one.id)));
  const [find, setFind] = useState('');
  const [room, setRoom] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => { const dialog = box.current; dialog?.showModal(); return () => dialog?.close(); }, []);

  const roomOf = (one: PrintPerson) => `${one.className}|${one.schoolName}`;
  const severalSchools = new Set(people.map((one) => one.schoolName)).size > 1;
  const rooms = useMemo(() => [...new Map(people.map((one) => [`${one.className}|${one.schoolName}`, one])).entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })), [people]);
  const words = find.trim().toLowerCase();
  const shown = people.filter((one) => (!room || roomOf(one) === room) && (!words || one.name.toLowerCase().includes(words)));
  const going = some ? people.filter((one) => chosen.has(one.id)) : people;
  const cards = going.reduce((n, one) => n + one.cards, 0);
  const without = going.filter((one) => one.cards === 0).length;
  const nothing = paper === 'cards' ? cards === 0 : going.length === 0;
  const allShown = shown.length > 0 && shown.every((one) => chosen.has(one.id));
  const tick = (ids: string[], on: boolean) => setChosen((now) => { const next = new Set(now); for (const id of ids) if (on) next.add(id); else next.delete(id); return next; });

  const print = async () => {
    setBusy(true); setProblem('');
    try {
      const wrong = await onPrint(paper, going.map((one) => one.id), { layout, showStatus });
      if (wrong) setProblem(wrong); else onClose();
    } finally { setBusy(false); }
  };
  const says = nothing ? (some && !going.length ? 'Choose at least one learner' : 'No result to print yet')
    : paper === 'cards' ? `Get ${cards} report ${cards === 1 ? 'card' : 'cards'} ready`
      : paper === 'names' ? `Go on with ${learners(going.length)}` : `Print for ${learners(going.length)}`;
  const ROW = 'flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2';

  return (
    <dialog ref={box} aria-labelledby="print-results-title" onClose={onClose} className="m-auto max-h-[min(92dvh,46rem)] w-[min(34rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/60 open:flex">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-2 sm:px-5">
        <h2 id="print-results-title" className="text-lg font-bold">Print{term && <span className="block text-sm font-normal text-muted-foreground">{term}</span>}</h2>
        <button type="button" onClick={() => box.current?.close()} className="min-h-11 px-2 text-sm font-semibold text-primary">Close</button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5">
        <fieldset>
          <legend className="pb-2 font-semibold">What to print</legend>
          <div className="divide-y divide-border rounded-xl border border-border">
            {PAPERS.map((one) => (
              <label key={one.id} className={`${ROW} first:rounded-t-xl last:rounded-b-xl ${paper === one.id ? 'bg-primary/10' : ''}`}>
                <input type="radio" name="paper" className="h-5 w-5 shrink-0 accent-primary" checked={paper === one.id} onChange={() => { setPaper(one.id); setProblem(''); }} />
                <span className="min-w-0"><span className="block font-semibold">{one.name}</span><span className="block text-sm text-muted-foreground">{one.about}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        {(paper === 'broadsheet' || paper === 'summary') && (
          <fieldset>
            <legend className="pb-2 font-semibold">How to arrange it</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {LAYOUTS.map((one) => (
                <label key={one.id} className={`${ROW} rounded-xl border ${layout === one.id ? 'border-primary bg-primary/10' : 'border-border'}`}>
                  <input type="radio" name="layout" className="h-5 w-5 shrink-0 accent-primary" checked={layout === one.id} onChange={() => setLayout(one.id)} />
                  <span className="min-w-0"><span className="block font-semibold">{one.name}</span><span className="block text-sm text-muted-foreground">{one.about}</span></span>
                </label>
              ))}
            </div>
            <label className={`${ROW} mt-2 rounded-xl border border-border`}>
              <input type="checkbox" role="switch" className="peer sr-only" checked={showStatus} onChange={() => setShowStatus((on) => !on)} />
              <span className="min-w-0 flex-1"><span className="block font-semibold">Show Published or Draft</span><span className="block text-sm text-muted-foreground">{showStatus ? 'The paper has a Result column' : 'The Result column is left out'}</span></span>
              <span aria-hidden="true" className={`flex h-7 w-12 shrink-0 items-center rounded-full p-1 peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 ${showStatus ? 'justify-end bg-primary' : 'justify-start bg-slate-500'}`}><span className="h-5 w-5 rounded-full bg-white" /></span>
            </label>
          </fieldset>
        )}
        <fieldset>
          <legend className="pb-2 font-semibold">For whom</legend>
          <div className="divide-y divide-border rounded-xl border border-border">
            <label className={`${ROW} rounded-t-xl ${some ? '' : 'bg-primary/10'}`}><input type="radio" name="who" className="h-5 w-5 shrink-0 accent-primary" checked={!some} onChange={() => setSome(false)} /><span className="font-semibold">Everyone in the list ({people.length})</span></label>
            <label className={`${ROW} ${some ? 'bg-primary/10' : 'rounded-b-xl'}`}><input type="radio" name="who" className="h-5 w-5 shrink-0 accent-primary" checked={some} onChange={() => setSome(true)} /><span className="font-semibold">Only those I choose{some ? ` (${going.length})` : ''}</span></label>
            {some && (
              <div className="p-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  {people.length > 8 && <input type="search" aria-label="Find a learner to print" placeholder="Find a name" value={find} onChange={(e) => setFind(e.target.value)} className="min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base" />}
                  {rooms.length > 1 && (
                    <select aria-label="Show one section" value={room} onChange={(e) => setRoom(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-background px-3 text-base">
                      <option value="">All sections</option>
                      {rooms.map(([id, one]) => <option key={id} value={id}>{[one.className || 'No section', severalSchools ? one.schoolName : ''].filter(Boolean).join(', ')}</option>)}
                    </select>
                  )}
                </div>
                <label className="mt-1 flex min-h-12 cursor-pointer items-center gap-3 border-b border-border font-semibold">
                  <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={allShown} disabled={!shown.length} onChange={() => tick(shown.map((one) => one.id), !allShown)} />
                  {words || room ? `All ${shown.length} shown here` : `All ${shown.length}`}
                </label>
                {shown.length === 0 ? <p className="py-3 text-muted-foreground">Nobody by that name.</p> : (
                  <ul className="max-h-64 divide-y divide-border overflow-y-auto overscroll-contain">
                    {shown.map((one) => (
                      <li key={one.id}>
                        <label className="flex min-h-12 cursor-pointer items-center gap-3 py-1.5">
                          <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={chosen.has(one.id)} onChange={() => tick([one.id], !chosen.has(one.id))} />
                          <span className="min-w-0"><span className="block break-words">{one.name}</span><span className="block break-words text-sm text-muted-foreground">{[one.grade, one.className, one.cards ? '' : 'no result yet'].filter(Boolean).join(', ')}</span></span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </fieldset>
      </div>
      <div className="shrink-0 space-y-2 border-t border-border p-4 sm:px-5">
        {paper === 'cards' && cards > 0 && without > 0 && <p className="text-sm text-muted-foreground">{learners(without)} {without === 1 ? 'has' : 'have'} no result yet and will be left out.</p>}
        {problem && <p role="alert" className="text-sm font-semibold text-destructive">{problem}</p>}
        <button type="button" disabled={busy || nothing} onClick={() => void print()} className="min-h-12 w-full rounded-lg bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-50">{busy ? 'Getting it ready…' : says}</button>
      </div>
    </dialog>
  );
}
