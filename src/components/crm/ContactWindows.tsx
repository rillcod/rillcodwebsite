'use client';

import { useEffect, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import { FIELD } from '@/components/parents/PhoneContacts';
import { ask, why } from '@/lib/crm/ask';
import { phoneOf, type CrmContact } from '@/lib/crm/contact-list';

type Box = { key: string; label: string; type?: string; note?: string };
const Boxes = ({ boxes, values, onChange }: { boxes: Box[]; values: Record<string, string>; onChange: (key: string, value: string) => void }) => (
  <>{boxes.map((b) => <label key={b.key} className="block font-medium">{b.label}<input type={b.type ?? 'text'} value={values[b.key] ?? ''} onChange={(e) => onChange(b.key, e.target.value)} className={FIELD} />{b.note && <span className="mt-1 block font-normal text-muted-foreground">{b.note}</span>}</label>)}</>
);
const Problem = ({ text }: { text: string }) => (text ? <p role="alert" className="text-destructive">{text}</p> : null);

export function AddContact({ onClose, onAdded }: { onClose: () => void; onAdded: (contact: CrmContact) => void }) {
  const [v, setV] = useState<Record<string, string>>({ role: 'parent' });
  const [schools, setSchools] = useState<Array<{ id: string; name: string }>>([]);
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  useEffect(() => { ask('/api/schools').then((r) => setSchools(r.data ?? [])).catch(() => setProblem('The schools could not be loaded. You can still save without one.')); }, []);
  const set = (key: string, value: string) => setV((now) => ({ ...now, [key]: value }));
  const save = async () => {
    setBusy(true); setProblem('');
    try {
      const { contact } = await ask('/api/crm/contacts', 'POST', { full_name: v.name, email: v.email, phone: v.phone, role: v.role, school_id: v.school || null, school_name: schools.find((s) => s.id === v.school)?.name ?? null, class_name: v.klass || null });
      onAdded(contact);
    } catch (error) { setProblem(why(error)); setBusy(false); }
  };
  return (
    <Sheet title="Add a contact" onClose={onClose} foot={<button type="button" disabled={busy || !v.name?.trim()} onClick={() => void save()} className={MAIN_BUTTON}>{busy ? 'Saving…' : 'Add'}</button>}>
      <label className="block font-medium">Who are they?<select value={v.role} onChange={(e) => set('role', e.target.value)} className={FIELD}><option value="parent">Parent or guardian</option><option value="student">Learner</option><option value="teacher">Teacher</option><option value="school">School</option></select></label>
      <Boxes values={v} onChange={set} boxes={[{ key: 'name', label: 'Full name' }, { key: 'phone', label: 'WhatsApp number', type: 'tel' }, { key: 'email', label: 'Their own email', type: 'email', note: 'With an email they also get a login. Without one they are kept as a contact only.' }]} />
      <label className="block font-medium">School<select value={v.school ?? ''} onChange={(e) => set('school', e.target.value)} className={FIELD}><option value="">Choose</option>{schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <Boxes values={v} onChange={set} boxes={[{ key: 'klass', label: 'Class, if you know it' }]} />
      <Problem text={problem} />
    </Sheet>
  );
}

export function EditContact({ contact, onClose, onSaved }: { contact: CrmContact; onClose: () => void; onSaved: (change: Partial<CrmContact>) => void }) {
  const [v, setV] = useState<Record<string, string>>({ full_name: contact.full_name, email: contact.email ?? '', phone: phoneOf(contact), school_name: contact.school_name ?? '', section_class: contact.section_class ?? '', tags: (contact.metadata?.tags ?? []).join(', '), notes: contact.metadata?.notes ?? '' });
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const set = (key: string, value: string) => setV((now) => ({ ...now, [key]: value }));
  const save = async () => {
    setBusy(true); setProblem('');
    const { tags: typed, notes, ...own } = v;
    const tags = typed.split(',').map((t) => t.trim()).filter(Boolean);
    try {
      await ask(`/api/crm/contacts/${contact.id}`, 'PATCH', { ...own, tags, notes });
      onSaved({ ...own, metadata: { ...contact.metadata, tags, notes } });
    } catch (error) { setProblem(why(error)); setBusy(false); }
  };
  return (
    <Sheet title={`Change ${contact.full_name}`} onClose={onClose} foot={<button type="button" disabled={busy || !v.full_name.trim()} onClick={() => void save()} className={MAIN_BUTTON}>{busy ? 'Saving…' : 'Save'}</button>}>
      <Boxes values={v} onChange={set} boxes={[{ key: 'full_name', label: 'Full name' }, { key: 'phone', label: 'WhatsApp number', type: 'tel' }, { key: 'email', label: 'Their own email', type: 'email' }, { key: 'school_name', label: 'School' }, { key: 'section_class', label: 'Class' }, { key: 'tags', label: 'Labels, with a comma between them' }]} />
      <label className="block font-medium">Note for the office<textarea rows={3} value={v.notes} onChange={(e) => set('notes', e.target.value)} className={FIELD} /></label>
      <Problem text={problem} />
    </Sheet>
  );
}

type Learner = { id: string; full_name: string; section_class: string | null };
const AT_ONCE = 30;
export function JoinChild({ parent, onClose, onJoined }: { parent: CrmContact; onClose: () => void; onJoined: () => void }) {
  const [all, setAll] = useState<Learner[] | null>(null);
  const [typed, setTyped] = useState(''), [relationship, setRelationship] = useState('Guardian');
  const [busy, setBusy] = useState(''), [problem, setProblem] = useState('');
  useEffect(() => { ask('/api/parents/manage?include_picker_data=true').then((r) => setAll(r.students ?? [])).catch((error) => { setAll([]); setProblem(why(error)); }); }, []);
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? (all ?? []).filter((s) => words.every((w) => s.full_name.toLowerCase().includes(w))) : [];
  const join = async (child: Learner) => {
    setBusy(child.id); setProblem('');
    try { await ask('/api/parents/manage', 'PATCH', { parent_id: parent.id, student_id: child.id, relationship }); onJoined(); } catch (error) { setProblem(why(error)); setBusy(''); }
  };
  return (
    <Sheet title="Join a child" note={`to ${parent.full_name}`} onClose={onClose}>
      <label className="block font-medium">They are the child’s<select value={relationship} onChange={(e) => setRelationship(e.target.value)} className={FIELD}>{['Guardian', 'Father', 'Mother', 'Sibling', 'Uncle', 'Aunt', 'Other'].map((r) => <option key={r}>{r}</option>)}</select></label>
      <label className="block font-medium">The child’s name<input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} disabled={!all} placeholder={all ? 'Type the name' : 'Opening the list…'} className={FIELD} /></label>
      <Problem text={problem} />
      {words.length > 0 && all && !found.length && <p>No learner has this name.</p>}
      <ul className="space-y-2">{found.slice(0, AT_ONCE).map((s) => <li key={s.id}><button type="button" disabled={!!busy} onClick={() => void join(s)} className={`${PLAIN_BUTTON} w-full justify-between gap-3 py-2 text-left`}><span className="min-w-0 break-words">{s.full_name}<span className="block font-normal text-muted-foreground">{s.section_class}</span></span><span className="shrink-0 text-primary">{busy === s.id ? 'Joining…' : 'Join'}</span></button></li>)}</ul>
      {found.length > AT_ONCE && <p className="text-muted-foreground">{found.length - AT_ONCE} more. Type more of the name.</p>}
    </Sheet>
  );
}

type BookRow = { id: string; full_name: string | null; email: string | null; phone: string | null };
/** The same person saved twice. Most of this happens by itself at night. */
export function TidyContacts({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<BookRow[]>([]);
  const [keep, setKeep] = useState(''), [extra, setExtra] = useState('');
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(''), [problem, setProblem] = useState('');
  const read = () => ask('/api/customer-book').then((r) => setRows(r.data ?? r.rows ?? []));
  useEffect(() => { void ask('/api/customer-book').then((r) => setRows(r.data ?? r.rows ?? [])).catch((error) => setProblem(why(error))); }, []);
  const run = async (work: () => Promise<string>) => {
    setBusy(true); setSaid(''); setProblem('');
    try { setSaid(await work()); setKeep(''); setExtra(''); await read(); onDone(); } catch (error) { setProblem(why(error)); } finally { setBusy(false); }
  };
  const name = (r?: BookRow) => [r?.full_name, r?.phone || r?.email].filter(Boolean).join(', ');
  const picks = rows.map((r) => <option key={r.id} value={r.id}>{name(r)}</option>);
  const one = rows.find((r) => r.id === keep), two = rows.find((r) => r.id === extra);
  return (
    <Sheet title="Join repeated contacts" note="The same person saved twice. The system also looks every night." onClose={onClose}>
      <button type="button" disabled={busy} className={`${MAIN_BUTTON} w-full`} onClick={() => { if (confirm('Join everybody saved twice with the same email or phone? This cannot be undone.')) void run(async () => { const r = await ask('/api/crm/dedup', 'POST'); return r.deleted ? `${r.deleted} repeated ${r.deleted === 1 ? 'contact is' : 'contacts are'} joined.` : 'Nobody is saved twice.'; }); }}>{busy ? 'Working…' : 'Find and join them for me'}</button>
      <p role="status">{said}</p><Problem text={problem} />
      <details className="rounded-xl border border-border px-3"><summary className="min-h-11 cursor-pointer py-3 font-semibold">Choose two myself</summary>
        <div className="space-y-3 pb-3">
          <label className="block font-medium">Keep this one<select value={keep} onChange={(e) => setKeep(e.target.value)} className={FIELD}><option value="">Choose</option>{picks}</select></label>
          <label className="block font-medium">This is the same person<select value={extra} onChange={(e) => setExtra(e.target.value)} className={FIELD}><option value="">Choose</option>{picks.filter((p) => p.key !== keep)}</select></label>
          <button type="button" disabled={busy || !one || !two || keep === extra} className={PLAIN_BUTTON} onClick={() => { if (confirm(`Keep ${name(one)} and join ${name(two)} into it? This cannot be undone.`)) void run(async () => { await ask('/api/customer-book', 'PATCH', { target_id: keep, source_id: extra }); return 'The two are now one.'; }); }}>Join the two</button>
        </div></details>
      <details className="rounded-xl border border-border px-3"><summary className="min-h-11 cursor-pointer py-3 font-semibold">Do tonight’s update now</summary>
        <div className="flex flex-col gap-2 pb-3">
          <button type="button" disabled={busy} className={PLAIN_BUTTON} onClick={() => void run(async () => (await ask('/api/customer-book/sync-dropped-payers', 'POST')).message || 'Done.')}>Bring in unfinished payments</button>
          <button type="button" disabled={busy} className={PLAIN_BUTTON} onClick={() => void run(async () => (await ask('/api/customer-book/reconcile-parent-stages', 'POST')).message || 'Done.')}>Mark parents who have joined</button>
        </div></details>
    </Sheet>
  );
}
