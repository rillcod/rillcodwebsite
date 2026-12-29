'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { call, FIELD, many, said } from '@/components/parents/PhoneContacts';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import { useAuth } from '@/contexts/auth-context';
import { chatLink } from '@/lib/inbox/chat-link';
import type { WriteRow } from '@/lib/parents/load-to-write';
import { daysAgo, type Family, type FamilyMember, type ToWrite } from '@/lib/parents/to-write';
import { manualWhatsAppUrl } from '@/lib/whatsapp/approval';

type Place = { classId?: string; schoolId?: string };
const API = '/api/parents/to-write';
const TEXT_BUTTON = 'inline-flex min-h-11 items-center font-semibold text-primary';
const called = (f: Family) => f.parent || `Parent of ${f.children.map((c) => c.name).join(' and ')}`;
const RESULT = { out: 'Out, the family can see it', written: 'Written, not published yet', none: 'Not written yet' };

/** Opens WhatsApp with the message and keeps a note. The person still presses send there. */
function SendIt({ family, words, about, place, onNoted }: { family: Family; words: string; about?: ToWrite['key']; place?: Place; onNoted?: (sent: boolean) => void }) {
  const [note, setNote] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const [problem, setProblem] = useState('');
  const where = { phone: family.phone, class_id: place?.classId, school_id: place?.schoolId };
  const keep = async () => {
    setOpened(true); setProblem('');
    try { setNote((await call(API, { ...where, words, about })).id); onNoted?.(true); } catch (cause) { setProblem(said(cause)); }
  };
  const back = async () => {
    setProblem('');
    try { await call(API, { ...where, undo: note }); setNote(null); setOpened(false); onNoted?.(false); } catch (cause) { setProblem(said(cause)); }
  };
  if (!words.trim()) return null;
  return (
    <div>
      {/* The link opens on the tap itself, so the phone lets WhatsApp open. */}
      {!opened && <a href={manualWhatsAppUrl(family.phone, words)} target="_blank" rel="noopener noreferrer" className={MAIN_BUTTON} onClick={() => void keep()}>Send on WhatsApp</a>}
      {opened && <p role="status" className="flex flex-wrap items-center gap-x-3"><span className="font-semibold text-emerald-800 dark:text-emerald-300">WhatsApp is open. Press send there.</span>{note && <button type="button" className={TEXT_BUTTON} onClick={() => void back()}>I did not send it</button>}</p>}
      {problem && <p role="alert" className="mt-1 text-destructive">{problem}</p>}
    </div>
  );
}

function Child({ c }: { c: FamilyMember }) {
  const facts: Array<[string, string]> = [['Class fee', c.paid ?? 'Nothing written for this school yet'], ['Result this term', RESULT[c.result]]];
  return (
    <li className="p-3">
      <Link href={`/dashboard/students/${c.id}`} className="inline-flex min-h-11 items-center break-words font-semibold text-primary">{c.name}</Link>
      <p className="break-words text-muted-foreground">{[c.school, c.className].filter(Boolean).join(', ')}</p>
      <dl className="mt-1">{facts.map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-0.5"><dt className="shrink-0 text-muted-foreground">{label}</dt><dd className="text-right font-medium">{value}</dd></div>)}</dl>
      {c.help.length > 0 && <p className="mt-1 font-medium text-amber-800 dark:text-amber-300">Needs help: {c.help.join('. ')}.</p>}
    </li>
  );
}

/** What we know about one family, seen before anybody writes to them. */
export function FamilyProfile({ phone, place, onClose, onChanged }: { phone: string; place?: Place; onClose: () => void; onChanged?: () => void }) {
  const role = useAuth().profile?.role;
  const [data, setData] = useState<{ family: Family; next: ToWrite | null } | null>(null);
  const [words, setWords] = useState('');
  const [problem, setProblem] = useState('');
  const { classId, schoolId } = place ?? {};
  useEffect(() => {
    let here = true;
    const query = new URLSearchParams({ phone, ...(classId ? { class_id: classId } : {}), ...(schoolId ? { school_id: schoolId } : {}) });
    call(`${API}?${query}`).then(({ data: found }) => { if (here) { setData(found); setWords(found.next?.message ?? ''); } }).catch((cause) => { if (here) setProblem(said(cause)); });
    return () => { here = false; };
  }, [phone, classId, schoolId]);
  const f = data?.family, now = new Date();
  return (
    <Sheet above title={f ? called(f) : 'About this family'} note={`+${phone}`} onClose={onClose}>
      {problem ? <p role="alert">{problem}</p> : !f ? <p className="text-muted-foreground">Opening…</p> : (
        <>
          <ul className="divide-y divide-border rounded-xl border border-border">{f.children.map((c) => <Child key={c.id} c={c} />)}</ul>
          <dl className="space-y-2">
            <div><dt className="text-muted-foreground">Our last message</dt><dd className="break-words font-medium">{f.wrote ? <>{daysAgo(f.wrote.on, now)}{f.wrote.by ? `, by ${f.wrote.by}` : ''}: “{f.wrote.words.slice(0, 160)}{f.wrote.words.length > 160 ? '…' : ''}”</> : 'None that we know of'}</dd></div>
            <div><dt className="text-muted-foreground">Their last message</dt><dd className="break-words font-medium">{f.answered ? <>{daysAgo(f.answered.on, now)}: “{f.answered.words.slice(0, 160)}”</> : 'None yet'}</dd></div>
            <div><dt className="text-muted-foreground">WhatsApp</dt><dd className="font-medium">{!f.onWhatsApp ? 'Not on WhatsApp' : f.inGroup ? 'In a parents’ group' : 'Not in a parents’ group yet'}</dd></div>
          </dl>
          {f.quiet && <p className="font-semibold text-amber-800 dark:text-amber-300">This parent asked us not to send messages.</p>}
          <div className="flex flex-wrap gap-x-4">
            <a href={`tel:+${f.phone}`} className={TEXT_BUTTON}>Call</a>
            {f.chatId && <Link href={chatLink(role, f.chatId)} className={TEXT_BUTTON}>Open the chat</Link>}
          </div>
          {f.onWhatsApp && !f.quiet && (
            <div className="space-y-2 border-t border-border pt-3">
              <label className="block font-semibold">Write to them<textarea rows={6} className={FIELD} value={words} onChange={(e) => setWords(e.target.value)} placeholder="Hello…" /></label>
              {data?.next?.message && <p className="text-muted-foreground">Ready because: {data.next.why}</p>}
              <SendIt family={f} words={words} about={data?.next?.message === words ? data.next.key : undefined} place={place} onNoted={() => onChanged?.()} />
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}

const SHOWN = 5;
/** Families with a reason to hear from us today, each with the message ready. */
export function WriteToday() {
  const role = useAuth().profile?.role;
  const [data, setData] = useState<{ rows: WriteRow[]; parents: number } | null>(null);
  const [problem, setProblem] = useState('');
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [wrote, setWrote] = useState(false);
  const load = useCallback(async () => {
    setProblem('');
    try { setData((await call(API)).data); } catch (cause) { setProblem(said(cause)); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the list is read once the page is open
  useEffect(() => { void load(); }, [load]);
  const rows = data?.rows ?? [];
  return (
    <section className="rounded-2xl border border-border bg-card p-3 text-sm">
      <h2 className="font-bold">Who to write to today</h2>
      <p className="mt-0.5 text-muted-foreground">{problem || (!data ? 'Looking through your families…' : rows.length ? `${many(rows.length, 'family').replace(/familys$/, 'families')} of ${data.parents}. Each message is ready, and you press send. Nobody is written to twice in a week.` : 'Nobody today. A family shows here when it writes to us, a result comes out, a child needs help, or a class fee is still to come.')}</p>
      {problem && <button type="button" className={`${PLAIN_BUTTON} mt-2`} onClick={() => void load()}>Try again</button>}
      {rows.length > 0 && (
        <ul className="mt-2 divide-y divide-border">
          {(all ? rows : rows.slice(0, SHOWN)).map(({ family, next }) => (
            <li key={family.phone} className="space-y-1 py-3">
              <p className="break-words font-semibold">{called(family)}</p>
              <p className="break-words">{next.why}</p>
              {next.message && <details><summary className="min-h-11 cursor-pointer py-3 font-semibold text-primary">Read the message</summary><p className="whitespace-pre-line break-words rounded-xl bg-muted p-3">{next.message}</p></details>}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {next.message ? <SendIt family={family} words={next.message} about={next.key} /> : family.chatId && <Link href={chatLink(role, family.chatId)} className={MAIN_BUTTON}>Open the chat</Link>}
                <button type="button" className={TEXT_BUTTON} onClick={() => setOpen(family.phone)}>About this family</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {rows.length > SHOWN && <button type="button" className={TEXT_BUTTON} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
      {open && <FamilyProfile phone={open} onChanged={() => setWrote(true)} onClose={() => { setOpen(null); if (wrote) { setWrote(false); void load(); } }} />}
    </section>
  );
}
