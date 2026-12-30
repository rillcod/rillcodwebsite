'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOfficeOptional } from '@/components/office/OfficeContext';
import { useOfficeAdminRedirect } from '@/components/office/useOfficeAdminRedirect';
import { WriteToGroups } from '@/components/messages/WriteToGroups';
import { WriteToday } from '@/components/parents/FamilyProfile';
import { joinUrl, plain, WholeSchool } from '@/components/parents/ClassGroup';
import { NumbersToJoin } from '@/components/parents/NumbersToJoin';
import { call as ask, PhoneContacts, useBook } from '@/components/parents/PhoneContacts';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import { groupName } from '@/lib/parents/class-group';
import { nextForSchool, orderSchools, wallNotices, type SchoolLine } from '@/lib/parents/school-lines';
import { printHtml } from '@/lib/print/print-document';
import { groupLinkFrom } from '@/lib/whatsapp/group-link';

type Group = {
  id: string; name: string; link: string; description: string | null; group_type: string; class_id: string | null; class_name: string | null;
  status: string; member_count: number | null; last_broadcast_at: string | null; school_id: string | null; school_name: string | null; can_change?: boolean;
};
type SchoolClass = { id: string; name: string; school_id: string | null; teacher_id: string | null; schools?: { name: string } | null };

/** Who is in a group that is not for one class. The old kinds stay so saved groups keep their meaning. */
const KINDS = [
  ['parents', 'All parents of a school'], ['announcements', 'Notices only'], ['teachers', 'Teachers'], ['staff', 'All staff'],
  ['students', 'Learners'], ['emergency', 'Urgent notices'], ['general', 'Other'],
] as const;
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
  const parents = useBook({ lines: true });
  const [groups, setGroups] = useState<Group[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [me, setMe] = useState<{ role: string; id: string }>({ role: '', id: '' });
  const [schools, setSchools] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [school, setSchool] = useState('');
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'all' | 'quiet'>('all');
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
  const lines = orderSchools((parents.book?.lines ?? []).filter((s) => s.learners > 0));

  const isQuietGroup = (g: Group) => {
    if (!g.last_broadcast_at) return true;
    return Date.now() - new Date(g.last_broadcast_at).getTime() >= 14 * 86_400_000;
  };

  const { bySchool, others, away, missing, schoolList, activeVisibleGroups, quietGroups } = useMemo(() => {
    const words = search.trim().toLowerCase();
    const fits = (...values: Array<string | null | undefined>) => !words || values.some((value) => value?.toLowerCase().includes(words));
    const allInUse = groups.filter((group) => group.status === 'active' && (!school || group.school_id === school));
    const inUse = groupFilter === 'quiet' ? allInUse.filter(isQuietGroup) : allInUse;
    const rooms = classes.filter((room) => (!school || room.school_id === school) && (me.role !== 'teacher' || room.teacher_id === me.id || inUse.some((group) => group.class_id === room.id)));
    const map = new Map<string, Array<{ room: SchoolClass; group?: Group }>>();
    let without = 0;
    for (const room of rooms) {
      const group = inUse.find((row) => row.class_id === room.id);
      if (!group) { without += 1; if (!words || groupFilter === 'quiet') continue; }
      if (!fits(room.name, room.schools?.name, group?.name)) continue;
      const name = room.schools?.name ?? 'No school';
      map.set(name, [...(map.get(name) ?? []), { room, group }]);
    }
    const shown = new Set(rooms.map((room) => room.id));
    const otherList = inUse.filter((group) => !(group.class_id && shown.has(group.class_id)) && fits(group.name, group.school_name, group.class_name));
    const visibleActive = [
      ...[...map.values()].flat().map((x) => x.group).filter((g): g is Group => Boolean(g)),
      ...otherList,
    ];
    return {
      bySchool: [...map.entries()].sort(([a], [b]) => a.localeCompare(b)),
      others: otherList,
      away: groups.filter((group) => group.status !== 'active' && (!school || group.school_id === school) && fits(group.name, group.school_name, group.class_name)),
      missing: without,
      schoolList: [...new Map(classes.filter((room) => room.school_id && room.schools?.name).map((room) => [room.school_id!, room.schools!.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])),
      activeVisibleGroups: visibleActive,
      quietGroups: allInUse.filter(isQuietGroup),
    };
  }, [classes, groups, me, school, search, groupFilter]);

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
        <div className="ml-auto flex flex-wrap gap-2">
          {group && groupLinkFrom(group.link) && (
            <button
              type="button"
              aria-label={`Copy invite link for ${title}`}
              className={PLAIN_BUTTON}
              onClick={() => {
                const clean = groupLinkFrom(group.link);
                if (!clean) return;
                void navigator.clipboard?.writeText(clean)
                  .then(() => setNote(`Copied invite link for ${title}.`))
                  .catch(() => setProblem('Could not copy the link on this device.'));
              }}
            >
              Copy link
            </button>
          )}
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
            <h1 className="text-xl font-bold">Parents and groups</h1>
            <p className="mt-1 text-sm text-muted-foreground">One group for each school is enough. Open a school to see its next step.</p>
          </div>
          {note && <p role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm">{note}</p>}
          {problem && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm"><span>{problem}</span><button type="button" className={PLAIN_BUTTON} onClick={() => void load()}>Try again</button></div>}
          {canAdd && <WriteToday />}
          <NumbersToJoin />
          {canAdd && lines.length > 0 && <Reach lines={lines} onMade={parents.load} />}
          <PhoneContacts data={parents} />
          {(schoolList.length > 1 || classes.length + groups.length > 8) && (
            <div className="grid gap-2 sm:grid-cols-2">
              {schoolList.length > 1 && <select aria-label="School" className={FIELD} value={school} onChange={(event) => { setSchool(event.target.value); setPicked([]); }}><option value="">All schools</option>{schoolList.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
              <input aria-label="Find a class or group" className={FIELD} type="search" placeholder="Find a class or group" value={search} onChange={(event) => setSearch(event.target.value)} />
            </div>
          )}
          {!loading && activeVisibleGroups.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label="Group activity filter" className="inline-flex rounded-xl border border-border bg-card p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setGroupFilter('all')}
                  className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition-colors ${groupFilter === 'all' ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted'}`}
                >
                  All active ({groups.filter((g) => g.status === 'active' && (!school || g.school_id === school)).length})
                </button>
                <button
                  type="button"
                  onClick={() => setGroupFilter('quiet')}
                  className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition-colors ${groupFilter === 'quiet' ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted'}`}
                >
                  Quiet 14+ days ({quietGroups.length})
                </button>
              </div>
              <button
                type="button"
                className="min-h-10 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
                onClick={() => {
                  const ids = activeVisibleGroups.map((g) => g.id);
                  const allSelected = ids.length > 0 && ids.every((id) => picked.includes(id));
                  setPicked(allSelected ? [] : ids);
                }}
              >
                {activeVisibleGroups.every((g) => picked.includes(g.id)) ? 'Unselect all' : `Select all shown (${activeVisibleGroups.length})`}
              </button>
              {quietGroups.length > 0 && (
                <button
                  type="button"
                  className="min-h-10 rounded-xl border border-primary/40 bg-primary/10 px-3 text-xs font-semibold text-primary hover:bg-primary/15"
                  onClick={() => setWriting(quietGroups)}
                >
                  Message {quietGroups.length} quiet group{quietGroups.length === 1 ? '' : 's'}
                </button>
              )}
            </div>
          )}
          {loading && !groups.length && !classes.length ? <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p> : !problem && (
            <>
              {canAdd && lines.length > 0 && <h2 className="pt-2 text-sm font-bold">Schools</h2>}
              {canAdd && !parents.book && !parents.problem && <p className="text-sm text-muted-foreground">Counting the parents of each school…</p>}
              {canAdd && lines.filter((s) => (!school || s.id === school) && (!search.trim() || s.name.toLowerCase().includes(search.trim().toLowerCase()))).map((s) => <SchoolGroup key={s.id} s={s} open={lines.length === 1 || s.id === school} onClosed={parents.load} />)}
              {missing > 0 && canAdd && bySchool.length > 0 && <h2 className="pt-2 text-sm font-bold">Classes with a group of their own</h2>}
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
      {writing && <WriteToGroups groups={writing} onClose={() => setWriting(null)}
        onSent={(id) => setGroups((now) => now.map((group) => group.id === id ? { ...group, last_broadcast_at: new Date().toISOString() } : group))} />}
    </div>
  );
}

/** Children with a parent's number and without, drawn to size and written beside it. */
function ReachBar({ of, reached }: { of: number; reached: number }) {
  return (
    <span className="block">
      <span aria-hidden className="flex h-2.5 gap-0.5 overflow-hidden rounded bg-muted">{reached > 0 && <span className="bg-emerald-600" style={{ flexGrow: reached }} />}{of > reached && <span className="bg-amber-500" style={{ flexGrow: of - reached }} />}</span>
      <span className="mt-1 block text-sm font-normal text-foreground">{reached.toLocaleString()} of {of.toLocaleString()} children have a parent’s number</span>
    </span>
  );
}

/** All schools together, and one print of a notice for each. */
function Reach({ lines, onMade }: { lines: SchoolLine[]; onMade: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const sum = (key: 'learners' | 'reached') => lines.reduce((total, s) => total + s[key], 0);
  const waiting = lines.filter((s) => s.asked > 0).length, made = lines.filter((s) => s.group).length;
  const print = async () => {
    // Opened on the tap itself, so the phone allows it while the codes are drawn.
    const win = window.open('', '_blank');
    setBusy(true); setProblem('');
    try {
      const { codes } = await ask('/api/parents/phone-contacts', { do: 'links' }) as { codes: Record<string, string> };
      const draw = (await import('qrcode')).default;
      const list = await Promise.all([...lines].sort((a, b) => a.name.localeCompare(b.name)).filter((s) => codes[s.id]).map(async (s) => ({ name: groupName(s.name), square: await draw.toDataURL(joinUrl(codes[s.id]), { margin: 2, width: 720 }), address: plain(joinUrl(codes[s.id])), kind: 'school' as const })));
      printHtml(wallNotices(list, `${window.location.origin}/logo.png`), { win });
      await onMade();
    } catch (cause) { win?.close(); setProblem(cause instanceof Error ? cause.message : 'The notices were not made. Please try again.'); } finally { setBusy(false); }
  };
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-3">
      <h2 className="text-sm font-bold">Parents we can reach</h2>
      <ReachBar of={sum('learners')} reached={sum('reached')} />
      <p className="text-sm text-muted-foreground">{made} of {lines.length} {lines.length === 1 ? 'school has' : 'schools have'} a parents’ group.{waiting ? ` Parents are waiting for your yes in ${waiting} ${waiting === 1 ? 'school' : 'schools'}.` : ''}</p>
      <div><button type="button" disabled={busy} className={MAIN_BUTTON} onClick={() => void print()}>{busy ? 'Making them…' : lines.length === 1 ? 'Print a notice for the school' : `Print a notice for each of the ${lines.length} schools`}</button>
        <p className="mt-1 text-sm text-muted-foreground">One page for each school, with its own code to scan. Parents type their number themselves, and you say yes.</p></div>
      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
    </section>
  );
}

/** One school: how it stands and what is next. Its list is read only when somebody opens it. */
function SchoolGroup({ s, open, onClosed }: { s: SchoolLine; open: boolean; onClosed: () => Promise<void> }) {
  const [on, setOn] = useState(false);
  const showing = on || open, step = nextForSchool(s);
  return (
    <section className="rounded-2xl border border-border bg-card">
      <h3><button type="button" aria-expanded={showing} disabled={open} onClick={() => { if (on) void onClosed(); setOn(!on); }} className="flex min-h-12 w-full items-start justify-between gap-3 p-3 text-left text-sm">
        <span className="min-w-0 flex-1 space-y-1.5">
          <span className="block break-words font-bold">{s.name}</span>
          <ReachBar of={s.learners} reached={s.reached} />
          <span className={`block font-semibold ${step.key === 'yes' ? 'text-amber-800 dark:text-amber-300' : step.key === 'done' ? 'text-emerald-700 dark:text-emerald-300' : 'text-foreground'}`}>{step.key === 'done' ? '' : 'Next: '}{step.says}</span>
        </span>
        {!open && <span className="shrink-0 font-semibold text-primary">{on ? 'Close' : 'Open'}</span>}
      </button></h3>
      {showing && <div className="px-3 pb-1"><WholeSchool schoolId={s.id} name={s.name} /></div>}
    </section>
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
