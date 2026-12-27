'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOfficeOptional } from '@/components/office/OfficeContext';
import { useOfficeAdminRedirect } from '@/components/office/useOfficeAdminRedirect';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import { groupLinkFrom } from '@/lib/whatsapp/group-link';
import { NEWSLETTER_TPLS, tplDefaults, workMessage, type NewsletterTpl, type ShareableWork } from '@/lib/whatsapp/group-messages';

type Group = {
  id: string; name: string; link: string; description: string | null; group_type: string; class_id: string | null; class_name: string | null;
  status: string; member_count: number | null; last_broadcast_at: string | null; school_id: string | null; school_name: string | null; can_change?: boolean;
};
type SchoolClass = { id: string; name: string; school_id: string | null; teacher_id: string | null; schools?: { name: string } | null };
type Sent = { id: string; sent_by_name: string | null; message: string; sent_at: string };
type Saved = { id: string; title: string; body: string; category: string };

/** Who is in a group that is not for one class. The old kinds stay so saved groups keep their meaning. */
const KINDS = [
  ['parents', 'All parents of a school'], ['announcements', 'Notices only'], ['teachers', 'Teachers'], ['staff', 'All staff'],
  ['students', 'Learners'], ['emergency', 'Urgent notices'], ['general', 'Other'],
] as const;
const SAVED_KEY = 'rillcod_wa_tpl_v2';
const FIELD = 'mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base text-foreground outline-none focus:border-primary';

function when(iso: string | null) {
  if (!iso) return 'no message yet';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return days < 1 ? 'last message today' : days === 1 ? 'last message yesterday' : days < 30 ? `last message ${days} days ago`
    : `last message ${new Date(iso).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}`;
}
async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: 'no-store', ...init, headers: init?.body ? { 'Content-Type': 'application/json' } : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'That did not work. Please try again.');
  return json;
}

export default function WhatsAppGroupsPage() {
  const office = useOfficeOptional();
  const redirecting = useOfficeAdminRedirect({ workspace: 'inbox', section: 'groups' });
  const [groups, setGroups] = useState<Group[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [me, setMe] = useState<{ role: string; id: string }>({ role: '', id: '' });
  const [schools, setSchools] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [school, setSchool] = useState('');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [writing, setWriting] = useState<Group[] | null>(null);
  const [editing, setEditing] = useState<{ group?: Group; forClass?: SchoolClass } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setProblem('');
    try {
      const [mine, room] = await Promise.all([call('/api/whatsapp-groups?status=all'), call('/api/classes')]);
      setGroups(mine.data ?? []); setSchools(mine.schools ?? []); setMe({ role: mine.caller_role ?? '', id: mine.caller_id ?? '' });
      setClasses(room.data ?? []);
    } catch (error) { setProblem(error instanceof Error ? error.message : 'The groups did not load.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { if (!redirecting) void load(); }, [load, redirecting]);

  const changed = (text: string) => { setNote(text); setEditing(null); office?.notifyOfficeChange('inbox'); void load(); };
  const canAdd = me.role === 'admin' || me.role === 'teacher';

  const { bySchool, others, away, missing, schoolList } = useMemo(() => {
    const words = search.trim().toLowerCase();
    const fits = (...values: Array<string | null | undefined>) => !words || values.some((value) => value?.toLowerCase().includes(words));
    const inUse = groups.filter((group) => group.status === 'active' && (!school || group.school_id === school));
    const rooms = classes.filter((room) => (!school || room.school_id === school) && (me.role !== 'teacher' || room.teacher_id === me.id || inUse.some((group) => group.class_id === room.id)));
    const map = new Map<string, Array<{ room: SchoolClass; group?: Group }>>();
    let without = 0;
    for (const room of rooms) {
      const group = inUse.find((row) => row.class_id === room.id);
      if (!group) without += 1;
      if (!fits(room.name, room.schools?.name, group?.name)) continue;
      const name = room.schools?.name ?? 'No school';
      map.set(name, [...(map.get(name) ?? []), { room, group }]);
    }
    const shown = new Set(rooms.map((room) => room.id));
    return {
      bySchool: [...map.entries()].sort(([a], [b]) => a.localeCompare(b)),
      others: inUse.filter((group) => !(group.class_id && shown.has(group.class_id)) && fits(group.name, group.school_name, group.class_name)),
      away: groups.filter((group) => group.status !== 'active' && (!school || group.school_id === school) && fits(group.name, group.school_name, group.class_name)),
      missing: without,
      schoolList: [...new Map(classes.filter((room) => room.school_id && room.schools?.name).map((room) => [room.school_id!, room.schools!.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])),
    };
  }, [classes, groups, me, school, search]);

  if (redirecting) return <p className="p-6 text-sm text-muted-foreground">Opening…</p>;

  const Row = ({ group, room }: { group?: Group; room?: SchoolClass }) => {
    const title = room?.name ?? group!.name;
    return (
      <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        {group && (
          <label className="-ml-1 flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
            <input type="checkbox" aria-label={`Choose ${title}`} className="h-5 w-5 accent-primary" checked={picked.includes(group.id)}
              onChange={() => setPicked((now) => now.includes(group.id) ? now.filter((id) => id !== group.id) : [...now, group.id])} />
          </label>
        )}
        <div className="min-w-[9rem] flex-1">
          <p className="break-words text-sm font-semibold text-foreground">{title}</p>
          <p className="break-words text-sm text-muted-foreground">
            {group ? [group.member_count ? `${group.member_count} people` : null, when(group.last_broadcast_at), !room && group.school_name].filter(Boolean).join(' · ') : 'No group yet'}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          {group && group.can_change && <button type="button" aria-label={`Change ${title}`} className={PLAIN_BUTTON} onClick={() => setEditing({ group, forClass: room })}>Change</button>}
          {group ? <button type="button" aria-label={`Write to ${title}`} className={MAIN_BUTTON} onClick={() => setWriting([group])}>Write</button>
            : canAdd && <button type="button" aria-label={`Add the link for ${title}`} className={PLAIN_BUTTON} onClick={() => setEditing({ forClass: room })}>Add link</button>}
        </div>
      </li>
    );
  };
  const chosen = groups.filter((group) => picked.includes(group.id) && group.status === 'active');

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col bg-background text-foreground">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-3xl space-y-4 p-4">
          <div>
            <h1 className="text-xl font-bold">Parents&apos; WhatsApp groups</h1>
            <p className="mt-1 text-sm text-muted-foreground">Paste the group link for a class once. Its parents then see a “Join the class group” button on their page.</p>
          </div>
          {note && <p role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm">{note}</p>}
          {problem && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm"><span>{problem}</span><button type="button" className={PLAIN_BUTTON} onClick={() => void load()}>Try again</button></div>}
          {(schoolList.length > 1 || classes.length + groups.length > 8) && (
            <div className="grid gap-2 sm:grid-cols-2">
              {schoolList.length > 1 && <select aria-label="School" className={FIELD} value={school} onChange={(event) => { setSchool(event.target.value); setPicked([]); }}><option value="">All schools</option>{schoolList.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
              <input aria-label="Find a class or group" className={FIELD} type="search" placeholder="Find a class or group" value={search} onChange={(event) => setSearch(event.target.value)} />
            </div>
          )}
          {loading && !groups.length && !classes.length ? <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p> : !problem && (
            <>
              {missing > 0 && canAdd && <p className="text-sm text-muted-foreground">{missing} {missing === 1 ? 'class has' : 'classes have'} no group yet.</p>}
              {bySchool.map(([name, rows]) => (
                <section key={name} className="overflow-hidden rounded-2xl border border-border bg-card">
                  <h2 className="border-b border-border px-3 py-3 text-sm font-bold">{name}</h2>
                  <ul className="divide-y divide-border">{rows.map(({ room, group }) => <Row key={room.id} room={room} group={group} />)}</ul>
                </section>
              ))}
              <section className="overflow-hidden rounded-2xl border border-border bg-card">
                <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
                  <h2 className="text-sm font-bold">Groups not for one class</h2>
                  {canAdd && <button type="button" className={PLAIN_BUTTON} onClick={() => setEditing({})}>Add a group</button>}
                </div>
                {others.length ? <ul className="divide-y divide-border">{others.map((group) => <Row key={group.id} group={group} />)}</ul>
                  : <p className="p-3 text-sm text-muted-foreground">For example, one group for all parents of a school.</p>}
              </section>
              {away.length > 0 && (
                <details className="rounded-2xl border border-border bg-card">
                  <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-semibold">Put away ({away.length})</summary>
                  <ul className="divide-y divide-border border-t border-border">
                    {away.map((group) => (
                      <li key={group.id} className="flex items-center justify-between gap-3 px-3 py-2">
                        <span className="min-w-0 break-words text-sm">{group.name}</span>
                        {group.can_change && <button type="button" className={PLAIN_BUTTON} onClick={() => setEditing({ group })}>Change</button>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </div>
      </div>
      {chosen.length > 0 && (
        <div className="flex items-center justify-end gap-2 border-t border-border bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" className={PLAIN_BUTTON} onClick={() => setPicked([])}>Clear</button>
          <button type="button" className={MAIN_BUTTON} onClick={() => setWriting(chosen)}>Write to {chosen.length} {chosen.length === 1 ? 'group' : 'groups'}</button>
        </div>
      )}
      {editing && <EditGroup {...editing} schools={schools.length ? schools : schoolList.map(([id, name]) => ({ id, name }))} onClose={() => setEditing(null)} onSaved={changed} />}
      {writing && <WriteToGroups groups={writing} role={me.role} onClose={() => setWriting(null)}
        onSent={(id) => setGroups((now) => now.map((group) => group.id === id ? { ...group, last_broadcast_at: new Date().toISOString() } : group))} />}
    </div>
  );
}

function EditGroup({ group, forClass, schools, onClose, onSaved }: {
  group?: Group; forClass?: SchoolClass; schools: Array<{ id: string; name: string }>; onClose: () => void; onSaved: (note: string) => void;
}) {
  const ofClass = !!(forClass || group?.class_id);
  const [link, setLink] = useState(group?.link ?? '');
  const [name, setName] = useState(group?.name ?? '');
  const [kind, setKind] = useState(group?.group_type ?? 'parents');
  const [school, setSchool] = useState(group?.school_id ?? (schools.length === 1 ? schools[0].id : ''));
  const [people, setPeople] = useState(group?.member_count ? String(group.member_count) : '');
  const [about, setAbout] = useState(group?.description ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sure, setSure] = useState(false);
  const title = forClass?.name ?? group?.class_name ?? group?.name ?? 'Add a group';

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true); setProblem('');
    try { await work(); onSaved(done); } catch (error) { setProblem(error instanceof Error ? error.message : 'It was not saved. Please try again.'); setBusy(false); }
  };
  const save = () => {
    const clean = groupLinkFrom(link);
    if (!clean) { setProblem('That is not a WhatsApp group link. It looks like https://chat.whatsapp.com/…'); return; }
    if (!ofClass && !name.trim()) { setProblem('Please give the group a name.'); return; }
    const body = {
      link: clean, name: name.trim() || forClass?.name || title, description: about.trim() || null, member_count: people ? Number(people) : null,
      ...(ofClass ? (group ? {} : { group_type: 'class', class_id: forClass!.id }) : { group_type: kind, ...(group ? {} : { school_id: school || null }) }),
    };
    void run(() => call('/api/whatsapp-groups', { method: group ? 'PATCH' : 'POST', body: JSON.stringify(group ? { id: group.id, ...body } : body) }), ofClass ? 'Saved. Parents of this class can now join.' : 'Saved.');
  };

  return (
    <Sheet title={title} onClose={onClose} foot={<><button type="button" className={PLAIN_BUTTON} onClick={onClose}>Cancel</button><button type="button" className={MAIN_BUTTON} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <label className="block font-medium">WhatsApp group link
        <textarea className={FIELD} rows={2} value={link} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(event) => setLink(event.target.value)} placeholder="https://chat.whatsapp.com/…" />
        <span className="mt-1 block font-normal text-muted-foreground">In WhatsApp, open the group, tap its name, then “Invite via link”, then “Copy link”.</span>
      </label>
      {!ofClass && (
        <>
          <label className="block font-medium">Name<input className={FIELD} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="block font-medium">Who is in it<select className={FIELD} value={kind} onChange={(event) => setKind(event.target.value)}>{KINDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          {!group && schools.length > 1 && <label className="block font-medium">School<select className={FIELD} value={school} onChange={(event) => setSchool(event.target.value)}><option value="">Not one school</option>{schools.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
        </>
      )}
      <details>
        <summary className="min-h-11 cursor-pointer py-3 font-semibold">More</summary>
        <div className="space-y-4">
          {ofClass && <label className="block font-medium">Name of the group<input className={FIELD} value={name} placeholder={title} onChange={(event) => setName(event.target.value)} /></label>}
          <label className="block font-medium">How many people<input className={FIELD} inputMode="numeric" value={people} onChange={(event) => setPeople(event.target.value.replace(/\D/g, '').slice(0, 4))} /></label>
          <label className="block font-medium">Note for staff<input className={FIELD} value={about} onChange={(event) => setAbout(event.target.value)} /></label>
          {group && (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} className={PLAIN_BUTTON} onClick={() => void run(() => call('/api/whatsapp-groups', { method: 'PATCH', body: JSON.stringify({ id: group.id, status: group.status === 'active' ? 'archived' : 'active' }) }), group.status === 'active' ? 'Put away. Parents no longer see it.' : 'Back in use.')}>{group.status === 'active' ? 'Put away' : 'Use again'}</button>
              <button type="button" disabled={busy} className={`${PLAIN_BUTTON} text-destructive`} onClick={() => sure ? void run(() => call(`/api/whatsapp-groups?id=${group.id}`, { method: 'DELETE' }), 'Removed.') : setSure(true)}>{sure ? 'Yes, remove it' : 'Remove'}</button>
            </div>
          )}
        </div>
      </details>
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
    </Sheet>
  );
}

function WriteToGroups({ groups, role, onClose, onSent }: { groups: Group[]; role: string; onClose: () => void; onSent: (id: string) => void }) {
  const [text, setText] = useState('');
  const [help, setHelp] = useState<'' | 'ready' | 'work'>('');
  const [ready, setReady] = useState<NewsletterTpl | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Saved[]>([]);
  const [work, setWork] = useState<ShareableWork[] | null>(null);
  const [opened, setOpened] = useState<string[]>([]);
  const [sent, setSent] = useState<Sent[] | null>(null);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [sureClear, setSureClear] = useState(false);
  const one = groups.length === 1 ? groups[0] : null;

  useEffect(() => {
    // Private browsing refuses this. No saved messages is then the right answer.
    try { setSaved(JSON.parse(localStorage.getItem(SAVED_KEY) || '[]')); } catch { /* none saved */ }
  }, []);
  const keep = (list: Saved[]) => { setSaved(list); try { localStorage.setItem(SAVED_KEY, JSON.stringify(list)); } catch { setProblem('This phone does not allow saving messages.'); } };

  const pick = (id: string) => {
    const mine = saved.find((row) => row.id === id);
    if (mine) { setReady(null); setText(mine.body); return; }
    const next = NEWSLETTER_TPLS.find((row) => row.id === id) ?? null;
    setReady(next);
    if (!next) return;
    const start = tplDefaults(next.fields);
    setValues(start); setText(next.build(start));
  };
  const openWork = async () => {
    setHelp('work');
    if (work) return;
    try { setWork((await call('/api/assignments?limit=40&is_active=true')).data ?? []); }
    catch (error) { setProblem(error instanceof Error ? error.message : 'The list did not load.'); setHelp(''); }
  };
  const openSent = async () => {
    if (!one || sent) return;
    try { setSent((await call(`/api/whatsapp-groups/broadcasts?group_id=${one.id}&limit=40`)).data ?? []); }
    catch (error) { setProblem(error instanceof Error ? error.message : 'Earlier messages did not load.'); }
  };
  /** Runs on the tap itself, so phones let WhatsApp open. The message is copied and a record is kept. */
  const go = (group: Group) => {
    setProblem(''); setOpened((now) => [...new Set([...now, group.id])]);
    const message = text.trim();
    if (!message) return;
    void navigator.clipboard?.writeText(message).then(() => setNote('Copied. Paste it in the group and send.')).catch(() => setProblem('The phone did not copy the message. Please copy it by hand.'));
    void call('/api/whatsapp-groups/broadcasts', { method: 'POST', body: JSON.stringify({ group_id: group.id, message }) })
      .then((json) => { onSent(group.id); setSent((now) => now && json.data ? [json.data, ...now] : now); })
      .catch(() => setProblem(`WhatsApp opened, but we could not keep a record for ${group.name}.`));
  };
  const Open = ({ group, label }: { group: Group; label: string }) => {
    const link = groupLinkFrom(group.link);
    return link
      ? <a href={link} target="_blank" rel="noopener noreferrer" aria-label={`${label} ${group.name}`} onClick={(event) => { if (!text.trim()) { event.preventDefault(); setProblem('Please write a message first.'); return; } go(group); }} className={opened.includes(group.id) && groups.length > 1 ? PLAIN_BUTTON : MAIN_BUTTON}>{opened.includes(group.id) && groups.length > 1 ? 'Opened ✓' : label}</a>
      : <span className="text-destructive">The link is not right. Please change it.</span>;
  };

  return (
    <Sheet title={one ? one.class_name || one.name : `Write to ${groups.length} groups`} note="We copy the message and open WhatsApp. You paste it and send." onClose={onClose}
      foot={one ? <Open group={one} label="Copy and open WhatsApp" /> : undefined}>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={help === 'ready'} className={PLAIN_BUTTON} onClick={() => setHelp(help === 'ready' ? '' : 'ready')}>Ready messages</button>
        <button type="button" aria-pressed={help === 'work'} className={PLAIN_BUTTON} onClick={() => help === 'work' ? setHelp('') : void openWork()}>Share home practice</button>
      </div>
      {help === 'ready' && (
        <div className="space-y-3 rounded-xl border border-border p-3">
          <label className="block font-medium">Choose a message
            <select className={FIELD} value={ready?.id ?? ''} onChange={(event) => pick(event.target.value)}>
              <option value="">Choose</option>
              {saved.length > 0 && <optgroup label="Saved by you">{saved.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}</optgroup>}
              {[...new Set(NEWSLETTER_TPLS.map((row) => row.category))].map((category) => <optgroup key={category} label={category}>{NEWSLETTER_TPLS.filter((row) => row.category === category).map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}</optgroup>)}
            </select>
          </label>
          {ready?.fields?.map((field) => (
            <label key={field.key} className="block font-medium">{field.label}
              <input className={FIELD} type={field.type ?? 'text'} placeholder={field.placeholder} value={values[field.key] ?? ''}
                onChange={(event) => { const next = { ...values, [field.key]: event.target.value }; setValues(next); setText(ready.build(next)); }} />
            </label>
          ))}
          {saved.length > 0 && <details><summary className="min-h-11 cursor-pointer py-3 font-semibold">Remove a saved message</summary><ul>{saved.map((row) => <li key={row.id} className="flex items-center justify-between gap-2"><span className="min-w-0 break-words">{row.title}</span><button type="button" aria-label={`Remove ${row.title}`} className="min-h-11 px-2 font-semibold text-destructive" onClick={() => keep(saved.filter((item) => item.id !== row.id))}>Remove</button></li>)}</ul></details>}
        </div>
      )}
      {help === 'work' && (work === null ? <p className="text-muted-foreground">Loading…</p> : work.length === 0 ? <p className="text-muted-foreground">No home practice is open now.</p> : (
        <label className="block font-medium">Choose the home practice
          <select className={FIELD} defaultValue="" onChange={(event) => { const found = work.find((row) => row.id === event.target.value); if (found) { setReady(null); setText(workMessage(found)); } }}>
            <option value="">Choose</option>{work.map((row) => <option key={row.id} value={row.id}>{[row.title, row.metadata?.target_class_name].filter(Boolean).join(' · ')}</option>)}
          </select>
        </label>
      ))}
      <label className="block font-medium">Message<textarea aria-label="Message" rows={7} className={FIELD} value={text} onChange={(event) => { setText(event.target.value); setNote(''); }} /></label>
      {text.trim() && !saved.some((row) => row.body === text.trim()) && <button type="button" className="min-h-11 font-semibold text-primary underline" onClick={() => { const body = text.trim(); keep([...saved, { id: String(Date.now()), title: body.replace(/[*_]/g, '').split('\n')[0].slice(0, 50), body, category: 'General' }]); setNote('Saved on this phone, under Ready messages.'); }}>Save this message to use again</button>}
      {note && <p role="status">{note}</p>}
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
      {!one && <ul className="divide-y divide-border rounded-xl border border-border">{groups.map((group) => <li key={group.id} className="flex flex-wrap items-center justify-between gap-2 p-3"><span className="min-w-0 flex-1 break-words font-medium">{group.class_name || group.name}</span><Open group={group} label="Copy and open" /></li>)}</ul>}
      {one && (
        <details onToggle={(event) => { if ((event.target as HTMLDetailsElement).open) void openSent(); }}>
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">Earlier messages</summary>
          {sent === null ? <p className="text-muted-foreground">Loading…</p> : sent.length === 0 ? <p className="text-muted-foreground">None yet.</p> : (
            <>
              <ul className="space-y-2">
                {sent.map((row) => (
                  <li key={row.id} className="rounded-xl border border-border p-3">
                    <p className="whitespace-pre-wrap break-words">{row.message}</p>
                    <p className="mt-1 text-muted-foreground">{row.sent_by_name || 'Staff'}, {new Date(row.sent_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                    <button type="button" className="min-h-11 pr-4 font-semibold text-primary" onClick={() => { setText(row.message); setReady(null); }}>Use again</button>
                    <button type="button" className="min-h-11 font-semibold text-destructive" onClick={() => void call(`/api/whatsapp-groups/broadcasts?id=${row.id}`, { method: 'DELETE' }).then(() => setSent((now) => now?.filter((item) => item.id !== row.id) ?? now)).catch((error) => setProblem(error.message))}>Remove</button>
                  </li>
                ))}
              </ul>
              {(role === 'admin' || one.can_change) && <button type="button" className="min-h-11 font-semibold text-destructive" onClick={() => sureClear ? void call(`/api/whatsapp-groups/broadcasts?group_id=${one.id}`, { method: 'DELETE' }).then(() => { setSent([]); setSureClear(false); }).catch((error) => setProblem(error.message)) : setSureClear(true)}>{sureClear ? 'Yes, remove all of them' : 'Remove all'}</button>}
            </>
          )}
        </details>
      )}
    </Sheet>
  );
}
