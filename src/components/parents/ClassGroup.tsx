'use client';

import { useState, type ReactNode } from 'react';
import { WriteToGroups } from '@/components/messages/WriteToGroups';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import { brandContact } from '@/config/brand';
import { groupName, groupState } from '@/lib/parents/class-group';
import type { Place } from '@/lib/parents/load-phone-contacts';
import { isApplePhone } from '@/lib/parents/send-to-phone';
import { printHtml } from '@/lib/print/print-document';
import { bagNotes, wallNotices } from '@/lib/parents/school-lines';
import { groupLinkFrom } from '@/lib/whatsapp/group-link';
import { call, CheckPhone, NamesPreview, PhoneSquare, useOnPhone, ContactList, FIELD, many, said, useBook, type Contact } from './PhoneContacts';

const API = '/api/parents/phone-contacts';
const shown = (phone: string) => (phone.startsWith('234') ? `0${phone.slice(3)}` : `+${phone}`);
export const joinUrl = (code: string) => `${brandContact.siteUrl}/join/${code}`;
export const plain = (url: string) => url.replace(/^https:\/\/(www\.)?/, '');
type Side = 'class' | 'school';

/** The parents' WhatsApp group, worked from inside the class. A school has one group for all its parents. A class that already had its own keeps it. */
export function ClassGroup({ classId, className, compact = false }: { classId: string; className: string; /** Quiet 1-line collapsible bar inside busy class roster screens. */ compact?: boolean }) {
  const [side, setSide] = useState<Side | null>(null);
  const own = useBook({ classId });
  const whole = own.book?.wholeSchool ?? null;
  const classHasOne = !!own.book?.place && (!!own.book.place.group || own.book.place.inGroup.length > 0);
  const now: Side = side ?? (whole ? 'school' : 'class');
  const pick = whole && classHasOne && (
    <div role="group" aria-label="Which group" className="mt-2 grid grid-cols-2 gap-1 rounded-xl border border-border p-1 sm:max-w-xs">
      {(['class', 'school'] as const).map((key) => (
        <button key={key} type="button" aria-pressed={now === key} onClick={() => setSide(key)} className={`min-h-11 rounded-lg px-2 text-sm font-semibold ${now === key ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted'}`}>{key === 'class' ? 'This class' : 'Whole school'}</button>
      ))}
    </div>
  );
  return now === 'school' && whole
    ? <WholeSchool key={whole.id} schoolId={whole.id} name={whole.name} pick={pick} compact={compact} />
    : <GroupCard data={own} scope={{ classId }} name={className} pick={pick} compact={compact} />;
}

/** The same card on the page of groups, so nobody has to open a class first. */
export function WholeSchool({ schoolId, name, pick, compact = false }: { schoolId: string; name: string; pick?: ReactNode; compact?: boolean }) {
  return <GroupCard data={useBook({ schoolId })} scope={{ schoolId }} name={name} pick={pick} compact={compact} />;
}

function GroupCard({ data, scope, name: fallback, pick, compact = false }: { data: ReturnType<typeof useBook>; scope: { classId?: string; schoolId?: string }; name: string; pick?: ReactNode; compact?: boolean }) {
  const onPhone = useOnPhone();
  const { book, setBook, canChange, problem, load, save } = data;
  const [open, setOpen] = useState<'' | 'steps' | 'list' | 'link' | 'asked' | 'write'>('');
  const [savedNow, setSavedNow] = useState(false);
  const [copied, setCopied] = useState('');
  const [link, setLink] = useState('');
  const [square, setSquare] = useState('');
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const card = (line: ReactNode, buttons?: ReactNode, compactHint?: ReactNode) => compact ? (
    <details className="rounded-xl border border-border bg-card text-foreground">
      <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-bold select-none">
        <span className="flex min-w-0 items-center gap-2 truncate">
          <span className="font-black">Parents’ WhatsApp group</span>
          {compactHint && <span className="truncate font-semibold text-muted-foreground">· {compactHint}</span>}
        </span>
        <span className="shrink-0 text-[11px] font-bold text-primary">Manage ▾</span>
      </summary>
      <div className="border-t border-border/70 px-3 py-2.5 space-y-2">
        {pick}
        <p className="text-sm text-muted-foreground">{line}</p>
        {buttons && <div className="flex flex-wrap gap-2">{buttons}</div>}
      </div>
    </details>
  ) : (
    <div className="mb-2 rounded-2xl border border-border bg-card p-3 text-foreground">
      <p className="text-sm font-bold">Parents’ WhatsApp group</p>
      {pick}
      <p className="mt-1 text-sm text-muted-foreground">{line}</p>
      {buttons && <div className="mt-2 flex flex-wrap gap-2">{buttons}</div>}
    </div>
  );
  if (problem) return card(problem, <button type="button" className={PLAIN_BUTTON} onClick={() => void load()}>Try again</button>);
  const place = book?.place ?? null;
  if (!book) return card('Checking…');
  if (!place) return card('This list could not be opened for you.');

  const school = place.kind === 'school', here = school ? 'this school' : 'this class';
  const ids = { class_id: scope.classId, school_id: scope.schoolId };
  const now = groupState(book.contacts, place.inGroup, !!place.group);
  const name = groupName(place.name || fallback);
  const unsaved = now.toAdd.filter((c) => c.state === 'new');
  const search = school ? [place.code] : [...new Set(now.toAdd.flatMap((c) => c.tags.filter((t) => t.classId === place.id).map((t) => t.tag)))].sort();
  const nameOf = (phone: string) => book.gone.find((g) => g.phone === phone)?.name ?? shown(phone);
  const started = now.inNow > 0 || !!place.group;

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await work(); } catch (cause) { setError(said(cause)); } finally { setBusy(false); }
  };
  const setPlace = (change: (was: Place) => Place) => setBook((was) => was?.place ? { ...was, place: change(was.place) } : was);
  const say = async (phones: string[], isIn: boolean) => {
    await call(API, { do: 'group', ...ids, phones, in: isIn });
    setPlace((was) => ({ ...was, inGroup: isIn ? [...new Set([...was.inGroup, ...phones])] : was.inGroup.filter((p) => !phones.includes(p)) }));
  };
  const saveLink = () => run(async () => {
    const clean = groupLinkFrom(link);
    if (!clean) throw new Error('That is not a WhatsApp group link. It looks like https://chat.whatsapp.com/…');
    await call('/api/whatsapp-groups', { name, link: clean, member_count: now.inNow || null, ...(school ? { group_type: 'parents', school_id: place.id } : { group_type: 'class', class_id: place.id }) }).then((json) => setPlace((was) => ({ ...was, group: clean, groupId: json.data?.id ?? null })));
  });
  const saveToPhone = (list: Contact[]) => run(async () => { if (await save(list, place.code)) setSavedNow(true); });
  const copy = (text: string, what: string) => { void navigator.clipboard?.writeText(text).then(() => setCopied(what)).catch(() => setError('The phone did not copy it. Please copy it by hand.')); };

  const theCode = async () => {
    if (place.join) return place.join;
    const { code } = await call(API, { do: 'link', ...ids });
    setPlace((was) => ({ ...was, join: code }));
    return code as string;
  };
  const draw = async (code: string) => (await import('qrcode')).default.toDataURL(joinUrl(code), { margin: 2, width: 480 });
  const openLink = () => { setCopied(''); setOpen('link'); void run(async () => setSquare(await draw(await theCode()))); };
  const message = (code: string) => `Dear parent, this is the Rillcod WhatsApp group for parents of ${school ? place.name : `${book.classes[0]?.school ?? ''} ${place.name.split('·').pop()?.trim() ?? ''}`.trim()}. Please tap to join: ${joinUrl(code)}`;
  const printNotes = (wall: boolean) => {
    // Opened on the tap itself, so the phone allows it while the code is drawn.
    const win = window.open('', '_blank');
    void run(async () => {
      const code = await theCode(), image = await draw(code);
      const one = { name, square: image, address: plain(joinUrl(code)), kind: place.kind };
      printHtml(wall ? wallNotices([one], `${window.location.origin}/logo.png`) : bagNotes(one), { win });
    });
  };

  const pickOf = (row: (typeof book.asked)[number]) => chosen[row.id] ?? row.learnerId ?? '';
  const decide = (yes: typeof book.asked, no: string[]) => run(async () => {
    const result = await call(API, { do: 'answers', ...ids, yes: yes.map((row) => ({ id: row.id, learner_id: pickOf(row) })), no });
    setNote(result.not?.length ? `${result.not.join(', ')}: this parent confirmed another number before. Please ask the parent to change it on their own page.` : result.saved ? `${many(result.saved, 'number')} saved on the child’s record.` : '');
    await load();
  });
  // A number that would replace another one is looked at alone, never in "Yes to all".
  const easy = book.asked.filter((row) => row.learnerId && pickOf(row) === row.learnerId && !row.has);

  const line = {
    nobody: book.missing.length ? `${many(book.missing.length, 'learner')} here with no parent number. Share the join link and parents add themselves.` : 'No parents to add yet.',
    make: `Not made yet. ${many(now.of, 'parent')} ready to add.`,
    add: `${now.inNow} in the group. ${many(now.toAdd.length, 'parent')} still to add.`,
    link: `${now.inNow} in the group. Paste its link, so other parents can join by themselves.`,
    remove: `${now.toRemove.length === 1 ? 'One person' : `${now.toRemove.length} people`} in the group ${now.toRemove.length === 1 ? 'has' : 'have'} no child here any more.`,
    done: `${now.of ? `All ${many(now.of, 'parent')} we can reach ${now.of === 1 ? 'is' : 'are'} in.` : 'The link is saved.'}${book.missing.length ? ` ${many(book.missing.length, 'learner')} with no parent number.` : ''}`,
  }[now.step];
  const act = { nobody: 'Make the group', make: 'Make the group', add: `Add ${many(now.toAdd.length, 'parent')}`, link: 'Paste the link', remove: 'See who to take out', done: '' }[now.step];
  const asked = canChange ? book.asked.length : 0;

  const Step = ({ n, title, done, children }: { n: number; title: string; done?: boolean; children?: ReactNode }) => (
    <li className={`rounded-xl border p-3 ${done ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-border'}`}>
      <p className="flex items-center gap-2 font-semibold"><span aria-hidden="true" className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${done ? 'bg-emerald-700 text-white' : 'bg-primary text-primary-foreground'}`}>{done ? '✓' : n}</span>{title}</p>
      {!done && children && <div className="mt-2 space-y-2">{children}</div>}
    </li>
  );
  const showSave = now.toAdd.length > 0;
  const write = place.group && place.groupId && <button type="button" className={now.step === 'done' && !asked ? MAIN_BUTTON : PLAIN_BUTTON} onClick={() => setOpen('write')}>Write to the group</button>;
  const shareJoin = canChange && <button type="button" disabled={busy} className={PLAIN_BUTTON} onClick={openLink}>Share the join link</button>;

  return (
    <>
      {card(<>{line}{asked > 0 && <span className="mt-1 block font-semibold text-amber-800 dark:text-amber-300">{asked === 1 ? 'One parent' : `${asked} parents`} used the link. Please say if they are the right parents.</span>}</>, (
        <>
          {asked > 0 && <button type="button" className={MAIN_BUTTON} onClick={() => { setError(''); setNote(''); setOpen('asked'); }}>See who</button>}
          {canChange && act && <button type="button" className={asked ? PLAIN_BUTTON : MAIN_BUTTON} onClick={() => { setError(''); setCopied(''); setSavedNow(false); setOpen('steps'); }}>{act}</button>}
          {write}
          {shareJoin}
          {(book.contacts.length > 0 || book.missing.length > 0) && <button type="button" className={PLAIN_BUTTON} onClick={() => setOpen('list')}>See the list</button>}
          {error && !open && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
        </>
      ), asked > 0 ? <span className="text-amber-800 dark:text-amber-300">{asked} waiting</span> : now.inNow > 0 ? `${now.inNow} in group` : place.group ? 'Link saved' : 'Not set up')}
      {open === 'steps' && (
        <Sheet title={started ? 'Parents’ WhatsApp group' : 'Make the group'} note={place.name} onClose={() => setOpen('')}
          foot={<button type="button" className={now.step === 'done' ? MAIN_BUTTON : PLAIN_BUTTON} onClick={() => setOpen('')}>{now.step === 'done' ? 'Done' : 'Close'}</button>}>
          <ol className="space-y-2">
            {showSave ? (
              <>
                {Step({ n: 1, title: unsaved.length ? `Save ${many(unsaved.length, 'parent')} to your phone` : 'Parents are on your phone', done: !unsaved.length, children: (
                  <>
                    <NamesPreview list={unsaved} />
                    {onPhone ? <button type="button" disabled={busy} className={MAIN_BUTTON} onClick={() => void saveToPhone(unsaved)}>{busy ? 'Saving…' : 'Save them all'}</button> : <PhoneSquare scope={scope} onBack={load} />}
                    <CheckPhone book={book} scope={scope} onDone={load} />
                  </>
                ) })}
                {savedNow && <li role="status" className="px-1 text-muted-foreground">{isApplePhone(navigator) ? 'Tap Contacts in the window that opened, then “Add All Contacts”. If it is not there, tap Save to Files, open the file, tap Share, then Contacts.' : 'Open the file that came to your phone and tap Save. Everyone is added together.'}</li>}
                {Step({ n: 2, title: started ? 'Add them in WhatsApp' : 'Make the group in WhatsApp', children: (
                  <>
                    <p>{started ? 'Open the group, tap its name, then Add members.' : 'Tap New group.'} Search <b>{search.join(', then ')}</b> and tick the names.</p>
                    {!started && <button type="button" className={`${PLAIN_BUTTON} text-left`} onClick={() => copy(name, 'name')}>{copied === 'name' ? '✓ Copied' : 'Copy the name'}: {name}</button>}
                    <button type="button" disabled={busy} className={MAIN_BUTTON} onClick={() => void run(() => say(now.toAdd.map((c) => c.phone), true))}>{started ? 'I added them' : 'The group is made'}</button>
                    <p className="text-muted-foreground">Somebody did not show? They are not on WhatsApp. Mark them in the list.</p>
                  </>
                ) })}
              </>
            ) : now.inNow ? Step({ n: 1, title: `${many(now.inNow, 'parent')} in the group`, done: true })
              : !place.group && Step({ n: 1, title: 'Make the group in WhatsApp', children: (
                <>
                  <p>Tap New group, add one other staff member, and use this name.</p>
                  <button type="button" className={`${PLAIN_BUTTON} text-left`} onClick={() => copy(name, 'name')}>{copied === 'name' ? '✓ Copied' : 'Copy the name'}: {name}</button>
                </>
              ) })}
            {Step({ n: showSave ? 3 : 2, title: place.group ? 'The link is saved' : 'Paste the group link', done: !!place.group, children: (
              <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void saveLink(); }}>
                <p className="text-muted-foreground">In the group, tap its name, “Invite via link”, then “Copy link”.</p>
                <input aria-label="WhatsApp group link" className={FIELD} value={link} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="https://chat.whatsapp.com/…" onChange={(event) => setLink(event.target.value)} />
                <button type="submit" disabled={busy || !link.trim()} className={MAIN_BUTTON}>Save the link</button>
              </form>
            ) })}
          </ol>
          {now.toRemove.length > 0 && (
            <div className="rounded-xl border border-border p-3">
              <p className="font-semibold">Take out of the group</p>
              <p className="text-muted-foreground">They have no child in {here} any more.</p>
              <ul className="my-1">{now.toRemove.map((phone) => <li key={phone} className="break-words">{nameOf(phone)}</li>)}</ul>
              <button type="button" disabled={busy} className={PLAIN_BUTTON} onClick={() => void run(() => say(now.toRemove, false))}>I took them out</button>
            </div>
          )}
          {place.group && book.missing.length > 0 && (
            <div className="rounded-xl border border-border p-3">
              <p>{many(book.missing.length, 'learner')} with no parent number. Send the join link and those parents add themselves.</p>
              <button type="button" disabled={busy} className={`${PLAIN_BUTTON} mt-2`} onClick={openLink}>Share the join link</button>
            </div>
          )}
          {now.step === 'done' && <p role="status" className="font-semibold">Everything is done. When a new child joins, this class will tell you who to add.</p>}
          {error && <p role="alert" className="text-destructive">{error}</p>}
        </Sheet>
      )}
      {open === 'link' && (
        <Sheet title="Share the join link" note={place.name} onClose={() => setOpen('')} foot={<button type="button" className={PLAIN_BUTTON} onClick={() => setOpen('')}>Close</button>}>
          {!place.join ? <p>{busy ? 'Making the link…' : ''}</p> : (
            <>
              <div className="rounded-2xl border border-border p-4 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element -- drawn on this phone */}
                {square && <img src={square} alt="Square code that opens the join page" className="mx-auto h-44 w-44 rounded-lg bg-white" />}
                <p className="mt-2 break-all text-base font-bold">{plain(joinUrl(place.join))}</p>
                <p className="text-muted-foreground">Code: {place.join}</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <a href={`https://wa.me/?text=${encodeURIComponent(message(place.join))}`} target="_blank" rel="noopener noreferrer" className={`${MAIN_BUTTON} inline-flex items-center justify-center`}>Send on WhatsApp</a>
                <button type="button" className={PLAIN_BUTTON} onClick={() => copy(message(place.join!), 'link')}>{copied === 'link' ? '✓ Copied' : 'Copy the message'}</button>
                <button type="button" disabled={busy} className={PLAIN_BUTTON} onClick={() => printNotes(false)}>Print notes for bags</button>
                {school && <button type="button" disabled={busy} className={PLAIN_BUTTON} onClick={() => printNotes(true)}>Print a notice for the wall</button>}
              </div>
              <p className="text-muted-foreground">The parent types the child’s name and their number{place.group ? ', then joins the group' : '. Paste the group link too, so they can join at once'}. You say yes before the number goes on the child’s record.</p>
            </>
          )}
          {error && <p role="alert" className="text-destructive">{error}</p>}
        </Sheet>
      )}
      {open === 'asked' && (
        <Sheet title="Parents who used the link" note={place.name} onClose={() => setOpen('')}
          foot={easy.length > 1 ? <button type="button" disabled={busy} className={MAIN_BUTTON} onClick={() => void decide(easy, [])}>Yes to {easy.length}</button> : <button type="button" className={PLAIN_BUTTON} onClick={() => setOpen('')}>Close</button>}>
          {note && <p role="status" className="font-semibold">{note}</p>}
          {!book.asked.length && !note && <p className="text-muted-foreground">Nobody is waiting.</p>}
          <ul className="space-y-2">
            {book.asked.map((row) => (
              <li key={row.id} className="rounded-xl border border-border p-3">
                <p className="break-words font-semibold">{row.parent}, {shown(row.phone)}</p>
                <p className="break-words text-muted-foreground">Wrote the child’s name as “{row.child}”.</p>
                <label className="mt-2 block font-medium">Child<select className={FIELD} value={pickOf(row)} onChange={(event) => setChosen({ ...chosen, [row.id]: event.target.value })}><option value="">Choose the child</option>{book.learners.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
                {row.has && pickOf(row) === row.learnerId && <p className="mt-1 font-medium text-amber-800 dark:text-amber-300">We have {shown(row.has)} for this child. Yes puts the new number in its place.</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" aria-label={`Yes, ${row.parent}`} disabled={busy || !pickOf(row)} className={MAIN_BUTTON} onClick={() => void decide([row], [])}>Yes, right parent</button>
                  <button type="button" aria-label={`No, ${row.parent}`} disabled={busy} className={PLAIN_BUTTON} onClick={() => void decide([], [row.id])}>No</button>
                </div>
              </li>
            ))}
          </ul>
          {error && <p role="alert" className="text-destructive">{error}</p>}
        </Sheet>
      )}
      {open === 'write' && place.group && place.groupId && <WriteToGroups groups={[{ id: place.groupId, name: groupName(place.name || fallback), link: place.group, school_id: school ? place.id : book.classes[0]?.school_id ?? null, can_change: canChange }]} onClose={() => setOpen('')} />}
      {open === 'list' && (
        <ContactList book={book} oneClass canChange={canChange} after={savedNow} title={place.code} scope={scope} onClose={() => setOpen('')} onReload={load} inGroup={place.inGroup}
          onSave={async (list, title) => { if (await save(list, title)) setSavedNow(true); }} onGroup={canChange ? (phone, isIn) => say([phone], isIn) : undefined}
          onMark={(phone, on) => setBook({ ...book, contacts: book.contacts.map((c) => (c.phone === phone ? { ...c, onWhatsApp: on } : c)) })} />
      )}
    </>
  );
}
