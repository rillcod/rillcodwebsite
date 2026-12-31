'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { TypeNumber } from '@/components/parents/TypeNumber';
import { FamilyProfile } from '@/components/parents/FamilyProfile';
import { GoogleContacts } from '@/components/parents/GoogleContacts';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import { buildWhatsAppShareHref, normalizeWhatsAppPhone } from '@/lib/finance/smart-communication';
import type { PhoneBook } from '@/lib/parents/load-phone-contacts';
import { contactFile, readyForPhone } from '@/lib/parents/phone-contacts';
import { isApplePhone, sendContactsToPhone } from '@/lib/parents/send-to-phone';
import { printHtml } from '@/lib/print/print-document';

export type Contact = PhoneBook['contacts'][number];
type Scope = { classId?: string; schoolId?: string };
export const FIELD = 'mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base text-foreground outline-none focus:border-primary';
export const many = (n: number, word: string) => `${n} ${n === 1 ? word : `${word}s`}`;
const shown = (phone: string) => (phone.startsWith('234') ? `0${phone.slice(3)}` : `+${phone}`);
export const ready = (c: Contact) => readyForPhone(c);

export async function call(url: string, body?: unknown) {
  const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'That did not work. Please try again.');
  return json;
}
/** The same save as the Parents box of a class. */
async function patchNumber(classId: string, body: { student_id: string; parent_phone: string; parent_name: string }): Promise<{ joined?: boolean }> {
  const res = await fetch(`/api/classes/${classId}/intake`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'The number could not be saved. Please try again.');
  return json;
}
export const said = (error: unknown) => (error instanceof Error ? error.message : 'That did not work. Please try again.');

export function useBook(scope: Scope & { /** Also how each school stands. */ lines?: boolean }) {
  const { classId, schoolId, lines } = scope;
  const [book, setBook] = useState<PhoneBook | null>(null);
  const [canChange, setCanChange] = useState(false);
  const [problem, setProblem] = useState('');
  const load = useCallback(async () => {
    setProblem('');
    try {
      const query = new URLSearchParams({ ...(classId ? { class_id: classId } : {}), ...(schoolId ? { school_id: schoolId } : {}), ...(lines ? { lines: '1' } : {}) });
      const json = await call(`/api/parents/phone-contacts?${query}`);
      setBook(json.data); setCanChange(!!json.can_change);
    } catch (error) { setProblem(said(error)); }
  }, [classId, schoolId, lines]);
  useEffect(() => { void load(); }, [load]);

  /** The file goes to the phone on the tap itself. What was saved is then remembered. */
  const save = async (list: Contact[], title: string) => {
    if (!list.length) return false;
    if (!await sendContactsToPhone(contactFile(list), title)) return false;
    try {
      await call('/api/parents/phone-contacts', { do: 'saved', phones: list.map((c) => c.phone), class_id: classId, school_id: schoolId });
      const done = new Set(list.map((c) => c.phone));
      setBook((now) => now && { ...now, contacts: now.contacts.map((c) => (done.has(c.phone) ? { ...c, state: 'saved', was: null } : c)) });
    } catch { toast.error('The file is on your phone, but we could not remember it. These parents may be offered again.'); }
    return true;
  };
  return { book, setBook, canChange, problem, load, save };
}

/** The first names, as the phone will show them, before anything is saved. */
export function NamesPreview({ list }: { list: Contact[] }) {
  if (!list.length) return null;
  return <div className="rounded-xl bg-muted p-3 text-sm"><p className="text-muted-foreground">On your phone they will show like this:</p><ul className="mt-1 font-semibold text-foreground">{list.slice(0, 3).map((c) => <li key={c.phone} className="break-words">{c.name}</li>)}</ul>{list.length > 3 && <p className="mt-1 text-muted-foreground">and {list.length - 3} more</p>}</div>;
}

/** On a computer: scan the square with the phone, and the parents are saved there. Nothing to download or send across. */
export function PhoneSquare({ scope, onBack }: { scope: Scope; onBack: () => Promise<void> }) {
  const [square, setSquare] = useState('');
  const [problem, setProblem] = useState('');
  const show = async () => {
    setProblem('');
    try {
      const { url } = await call('/api/parents/phone-contacts', { do: 'phone', class_id: scope.classId, school_id: scope.schoolId });
      setSquare(await (await import('qrcode')).default.toDataURL(url, { margin: 2, width: 480 }));
    } catch (cause) { setProblem(said(cause)); }
  };
  return square ? (
    <div className="rounded-xl border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-4"><img src={square} alt="Code to scan with your phone" className="h-44 w-44 rounded-lg bg-white" /><p className="min-w-0 flex-1">Point your phone&apos;s camera at this square and open the link. Tap <b>Save them all</b> there.<span className="mt-1 block text-muted-foreground">It works for 30 minutes. It opens parents&apos; numbers, so do not share it.</span></p></div>
      <button type="button" className={`${PLAIN_BUTTON} mt-3`} onClick={() => { setSquare(''); void onBack(); }}>I have saved them</button>
    </div>
  ) : <><button type="button" className={MAIN_BUTTON} onClick={() => void show()}>Save with my phone&apos;s camera</button>{problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}</>;
}
/** A phone or tablet, where a file opens straight into Contacts. */
export function useOnPhone() {
  const [on, setOn] = useState(true);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- only the device itself knows
  useEffect(() => setOn(isApplePhone(navigator) || /Android|Mobile/i.test(navigator.userAgent)), []);
  return on;
}

type Picked = Array<{ name?: string[]; tel?: string[] }>;
const phonePicker = () => (typeof navigator !== 'undefined' && (navigator as unknown as { contacts?: { select: (what: string[], how: { multiple: boolean }) => Promise<Picked> } }).contacts) || null;

/** Phones that can show their own contacts (Android) are asked who is there already. Only our parents' numbers leave the phone. */
export function CheckPhone({ book, scope, onDone }: { book: PhoneBook; scope: Scope; onDone: () => Promise<void> }) {
  const [note, setNote] = useState('');
  const [can, setCan] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- only the phone itself knows
  useEffect(() => setCan(!!phonePicker()), []);
  if (!can || !book.contacts.some(ready)) return note ? <p role="status" className="font-semibold">{note}</p> : null;
  const check = async () => {
    setNote('');
    try {
      const picked = await phonePicker()!.select(['name', 'tel'], { multiple: true });
      const ours = new Set(book.contacts.map((c) => c.phone));
      const people = picked.flatMap((p) => (p.tel ?? []).map((tel) => ({ phone: normalizeWhatsAppPhone(tel), name: p.name?.[0] ?? '' }))).filter((p) => ours.has(p.phone));
      const { found } = people.length ? await call('/api/parents/phone-contacts', { do: 'have', people, class_id: scope.classId, school_id: scope.schoolId }) : { found: 0 };
      setNote(found ? `${many(found, 'parent')} already on your phone. We will not add them again.` : 'None of these parents is on your phone yet.');
      if (found) await onDone();
    } catch (cause) { if ((cause as Error)?.name !== 'AbortError') setNote(said(cause)); }
  };
  return <div><button type="button" className={PLAIN_BUTTON} onClick={() => void check()}>Check who is already on my phone</button><p className="mt-1 text-muted-foreground">{note || 'Tap Select all when your contacts open. Nobody is then saved twice.'}</p></div>;
}

/** Every parent of every class this person works with. One tap saves the new ones to the phone. */
export function PhoneContacts({ data }: { data: ReturnType<typeof useBook> }) {
  const { book, setBook, canChange, problem, load, save } = data;
  const [open, setOpen] = useState(false);
  const [after, setAfter] = useState(false);
  const [busy, setBusy] = useState(false);
  const waiting = book?.contacts.filter(ready) ?? [], onPhone = useOnPhone();
  const title = 'Rillcod parents';
  const saveAll = async () => {
    setBusy(true);
    if (await save(waiting, title)) { setAfter(true); setOpen(true); }
    setBusy(false);
  };
  return (
    <div className="rounded-2xl border border-border bg-card p-3 text-foreground">
      <p className="text-sm font-bold">Parents on your phone</p>
      <p className="mt-0.5 text-sm text-muted-foreground">
        {problem || (!book ? 'Checking…' : waiting.length ? `${many(waiting.length, 'parent')} new since you last saved.` : book.contacts.length ? 'Everyone is saved. New parents will show here.' : 'No parent numbers yet.')}
      </p>
      {waiting.length > 0 && <div className="mt-2"><NamesPreview list={waiting} /></div>}
      {(problem || !!book?.contacts.length) && (
        <div className="mt-2 flex flex-wrap items-start gap-2">
          {problem && <button type="button" className={PLAIN_BUTTON} onClick={() => void load()}>Try again</button>}
          {waiting.length > 0 && !onPhone && <PhoneSquare scope={{}} onBack={load} />}
          {waiting.length > 0 && onPhone && <button type="button" disabled={busy} className={MAIN_BUTTON} onClick={() => void saveAll()}>{busy ? 'Saving…' : `Save all ${waiting.length} to my phone`}</button>}
          {!!book?.contacts.length && <button type="button" className={PLAIN_BUTTON} onClick={() => { setAfter(false); setOpen(true); }}>See the list</button>}
        </div>
      )}
      <GoogleContacts onUpdated={load} />
      {open && book && <ContactList book={book} oneClass={false} canChange={canChange} after={after} title={title} scope={{}}
        onClose={() => setOpen(false)} onReload={load} onSave={async (list, name) => { const done = await save(list, name); if (done) setAfter(true); }}
        onMark={(phone, on) => setBook({ ...book, contacts: book.contacts.map((c) => (c.phone === phone ? { ...c, onWhatsApp: on } : c)) })} />}
    </div>
  );
}

export function ContactList({ book, oneClass, canChange, after, title, scope, onClose, onReload, onSave, onMark, onGroup, inGroup = [] }: {
  book: PhoneBook; oneClass: boolean; canChange: boolean; after: boolean; title: string; scope: Scope;
  onClose: () => void; onReload: () => Promise<void>; onSave: (list: Contact[], name: string) => Promise<void>; onMark: (phone: string, on: boolean) => void;
  /** Given for one class or one school: who is in its WhatsApp group. */
  inGroup?: string[];
  onGroup?: (phone: string, isIn: boolean) => Promise<void>;
}) {
  const [school, setSchool] = useState(book.place?.kind === 'school' ? book.place.id : '');
  const [room, setRoom] = useState(oneClass && book.place?.kind !== 'school' ? book.classes[0]?.id ?? '' : '');
  const [words, setWords] = useState('');
  const [picks, setPicks] = useState<Map<string, boolean>>(new Map());
  const [about, setAbout] = useState<string | null>(null);
  const [naming, setNaming] = useState<{ id: string; code: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const rooms = book.classes.filter((c) => !school || c.school_id === school);
  const inRooms = useMemo(() => new Set(room ? [room] : book.classes.filter((c) => !school || c.school_id === school).map((c) => c.id)), [book, room, school]);
  const here = book.contacts.filter((c) => c.classIds.some((id) => inRooms.has(id)));
  const find = words.trim().toLowerCase();
  const list = here.filter((c) => !find || c.name.toLowerCase().includes(find) || shown(c.phone).includes(find) || c.phone.includes(find));
  const isPicked = (c: Contact) => picks.get(c.phone) ?? ready(c);
  const picked = here.filter(isPicked);
  const missing = book.missing.filter((m) => inRooms.has(m.classId));
  const klass = book.classes.find((c) => c.id === room);
  const chosenSchool = book.schools.find((s) => s.id === (klass?.school_id ?? school));
  const label = klass?.code ?? chosenSchool?.code ?? title;
  // A class can hold several grades, so each is searched in turn. Ticks stay in WhatsApp between searches.
  const tags = [...new Set(here.flatMap((c) => c.tags.filter((t) => inRooms.has(t.classId)).map((t) => t.tag)))].sort();
  const search = klass && tags.length ? tags.join(', then ') : chosenSchool?.code ?? tags[0] ?? '';
  const setAll = (on: boolean) => setPicks((now) => { const next = new Map(now); for (const c of list) next.set(c.phone, on); return next; });
  const allOn = list.length > 0 && list.every(isPicked);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setProblem('');
    try { await work(); } catch (error) { setProblem(said(error)); } finally { setBusy(false); }
  };
  const mark = (c: Contact) => void run(async () => {
    await call('/api/parents/phone-contacts', { do: 'whatsapp', phone: c.phone, on: !c.onWhatsApp, class_id: scope.classId, school_id: scope.schoolId });
    onMark(c.phone, !c.onWhatsApp);
  });
  const print = () => {
    const safe = (text: string) => text.replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]!);
    void printHtml(`<!doctype html><html><head><meta charset="utf-8"><title>${safe(label)} parents</title><style>@page{size:A4;margin:14mm}body{font:11pt/1.4 Arial,sans-serif;color:#111}h1{font-size:16pt;margin:0}p{margin:2pt 0 10pt}table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #999;padding:5pt 4pt;text-align:left}thead{display:table-header-group}tr{break-inside:avoid}</style></head><body><h1>${safe(klass?.name ?? chosenSchool?.name ?? 'Parents')}</h1><p>${many(list.length, 'parent')}. In WhatsApp, search ${safe(search)}.</p><table><thead><tr><th>Name on the phone</th><th>Number</th><th>In the group</th></tr></thead><tbody>${list.map((c) => `<tr><td>${safe(c.name)}</td><td>${shown(c.phone)}</td><td>${c.onWhatsApp ? '☐' : 'Not on WhatsApp'}</td></tr>`).join('')}</tbody></table></body></html>`);
  };
  const invite = (c: Contact) => {
    const own = book.classes.find((k) => k.group && c.classIds.includes(k.id) && inRooms.has(k.id));
    const link = book.place ? book.place.group : own?.group;
    return link && buildWhatsAppShareHref(c.phone, `Hello from Rillcod Technologies. This is the parents' group for ${c.learners.join(' and ')}${book.place?.kind === 'school' ? `'s school, ${book.place.name}` : `'s class${own?.school ? ` at ${own.school}` : ''}`}. Please tap to join: ${link}`);
  };

  return (
    <Sheet title="Parents on your phone" note={klass?.name} onClose={onClose}
      foot={<button type="button" disabled={busy || !picked.length} className={`${MAIN_BUTTON} w-full sm:w-auto`} onClick={() => void run(async () => { await onSave(picked, label); setPicks(new Map()); })}>{picked.length ? `Save ${picked.length} to my phone` : 'Tick a parent to save'}</button>}>
      {after && (
        <ol role="status" className="list-decimal space-y-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 pl-8">
          <li>{isApplePhone(navigator) ? 'In the window that opened, tap Contacts, then “Add All Contacts”. If Contacts is not there, tap Save to Files, open the file, tap Share, then Contacts.' : 'Open the file that just came to your phone and tap Save. Everyone is added together.'}</li>
          <li>In WhatsApp, tap New group and search <b>{search}</b>{klass || chosenSchool ? '' : ' or another class'}. Tick the names{tags.length > 1 ? ', they stay ticked while you search again,' : ''} and tap Next.</li>
          <li>A parent you had before may show twice. {isApplePhone(navigator) ? 'Open Contacts, tap “Duplicates Found” at the top, then Merge.' : 'Open Google Contacts, tap “Fix & manage”, then “Merge & fix”.'}</li>
          <li>A name that does not show is not on WhatsApp. Tap “Mark not on WhatsApp” under it here.</li>
        </ol>
      )}
      <CheckPhone book={book} scope={scope} onDone={onReload} />
      {!oneClass && (
        <div className="grid gap-2 sm:grid-cols-2">
          {book.schools.length > 1 && <label className="block font-medium">School<select className={FIELD} value={school} onChange={(e) => { setSchool(e.target.value); setRoom(''); }}><option value="">All schools</option>{book.schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
          <label className="block font-medium">Class<select className={FIELD} value={room} onChange={(e) => setRoom(e.target.value)}><option value="">All classes</option>{rooms.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        </div>
      )}
      {chosenSchool && (naming ? (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await call('/api/parents/phone-contacts', { do: 'code', school_id: naming.id, code: naming.code }); setNaming(null); await onReload(); }); }}>
          <label className="min-w-0 flex-1 font-medium">Short name for {chosenSchool.name}<input autoFocus className={FIELD} maxLength={6} value={naming.code} onChange={(e) => setNaming({ ...naming, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} /></label>
          <button type="submit" disabled={busy || naming.code.length < 2} className={MAIN_BUTTON}>Save</button>
          <button type="button" className={PLAIN_BUTTON} onClick={() => setNaming(null)}>Cancel</button>
        </form>
      ) : (
        <p>Search <b>{search}</b> on your phone to see {klass ? 'this class' : 'this school'}.{canChange && <button type="button" className="block min-h-11 pr-3 font-semibold text-primary" onClick={() => setNaming({ id: chosenSchool.id, code: chosenSchool.code })}>Change {chosenSchool.code}</button>}</p>
      ))}
      {here.length > 8 && <input type="search" aria-label="Find a parent" placeholder="Find a child, parent or number" className={FIELD} value={words} onChange={(e) => setWords(e.target.value)} />}
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
      {list.length === 0 ? <p className="text-muted-foreground">{find ? 'Nobody by that name.' : 'No parent numbers here yet.'}</p> : (
        <div className="overflow-hidden rounded-xl border border-border">
          <div className="flex items-center justify-between gap-2 border-b border-border px-2">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold"><input type="checkbox" className="h-5 w-5 accent-primary" checked={allOn} onChange={() => setAll(!allOn)} />Everyone ({list.length})</label>
            <button type="button" className="min-h-11 px-2 font-semibold text-primary" onClick={print}>Print</button>
          </div>
          <ul className="divide-y divide-border">
            {list.map((c) => {
              const link = c.onWhatsApp && !c.quiet ? invite(c) : null;
              return (
                <li key={c.phone} className="px-2 py-2">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input type="checkbox" aria-label={c.name} className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={isPicked(c)} onChange={() => setPicks((now) => new Map(now).set(c.phone, !isPicked(c)))} />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-semibold">{c.name}</span>
                      <span className="block break-words text-muted-foreground">{shown(c.phone)}{c.state === 'saved' ? '. Saved' : c.state === 'changed' ? `. Your phone says “${c.was}”` : ''}</span>
                      {c.number === 'check' && <span className="block font-medium text-amber-800 dark:text-amber-300">{c.learners.length >= 5 ? `One number for ${c.learners.length} learners. Please check it.` : 'This number looks wrong. Please check it.'}</span>}
                      {c.quiet && <span className="block font-medium text-amber-800 dark:text-amber-300">Asked us not to send messages.</span>}
                    </span>
                  </label>
                  <div className="ml-8 flex flex-wrap gap-x-4">
                    {canChange && <button type="button" className="min-h-11 font-semibold text-primary" onClick={() => setAbout(c.phone)}>About this family</button>}
                    {onGroup && c.onWhatsApp && <button type="button" disabled={busy} aria-pressed={inGroup.includes(c.phone)} className={`min-h-11 font-semibold ${inGroup.includes(c.phone) ? 'text-emerald-800 dark:text-emerald-300' : 'text-primary'}`} onClick={() => void run(() => onGroup(c.phone, !inGroup.includes(c.phone)))}>{inGroup.includes(c.phone) ? '✓ In the group' : 'Mark in the group'}</button>}
                    <button type="button" disabled={busy} aria-pressed={!c.onWhatsApp} className={`min-h-11 font-semibold ${c.onWhatsApp ? 'text-muted-foreground' : 'text-amber-800 dark:text-amber-300'}`} onClick={() => mark(c)}>{c.onWhatsApp ? 'Mark not on WhatsApp' : '✓ Not on WhatsApp'}</button>
                    {c.state === 'changed' && <button type="button" disabled={busy} className="min-h-11 font-semibold text-primary" onClick={() => void run(async () => { await call('/api/parents/phone-contacts', { do: 'saved', phones: [c.phone], class_id: scope.classId, school_id: scope.schoolId }); await onReload(); })}>I changed the name on my phone</button>}
                    {link && !inGroup.includes(c.phone) ? <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-primary">Send group link</a>
                      : !c.onWhatsApp && <a href={`tel:+${c.phone}`} className="inline-flex min-h-11 items-center font-semibold text-primary">Call</a>}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {book.gone.length > 0 && (oneClass || (!room && !school)) && (
        <div className="rounded-xl border border-border p-3">
          <p className="font-semibold">Not in your classes any more ({book.gone.length})</p>
          <p className="text-muted-foreground">You can take them out of the group and off your phone.</p>
          <ul className="mt-1">{book.gone.map((g) => <li key={g.phone} className="break-words">{g.name}, {shown(g.phone)}</li>)}</ul>
          <button type="button" disabled={busy} className="min-h-11 font-semibold text-primary" onClick={() => void run(async () => { await call('/api/parents/phone-contacts', { do: 'forget', phones: book.gone.map((g) => g.phone) }); await onReload(); })}>Done, clear this list</button>
        </div>
      )}
      {missing.length > 0 && (
        <details className="rounded-xl border border-border px-3">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">{many(missing.length, 'learner')} with no parent number</summary>
          <ul className="divide-y divide-border pb-3">{missing.map((m) => (
            <li key={`${m.classId}${m.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 flex-1 basis-40 break-words">{m.learner}{!klass && <span className="block text-sm text-muted-foreground">{book.classes.find((k) => k.id === m.classId)?.name}</span>}</span>
              {canChange && <TypeNumber name={m.learner} onSave={async (phone, parent) => {
                try {
                  const saved = await patchNumber(m.classId, { student_id: m.id, parent_phone: phone, parent_name: parent });
                  toast.success(`Number saved for ${m.learner}.${saved.joined ? ' We know this parent already, so the child is joined to them.' : ''}`);
                  await onReload();
                  return true;
                } catch (error) { toast.error(said(error)); return false; }
              }} />}
            </li>
          ))}</ul>
        </details>
      )}
      {about && <FamilyProfile phone={about} place={scope} onClose={() => setAbout(null)} />}
    </Sheet>
  );
}
