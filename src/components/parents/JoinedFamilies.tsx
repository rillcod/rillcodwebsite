'use client';

import { useMemo, useState } from 'react';
import { PLAIN_BUTTON } from '@/components/people/PeopleList';
import { ParentNameFix } from '@/components/parents/ParentNameFix';
import { namedAfterChild } from '@/lib/parents/contact';
import { whatsappShare } from '@/lib/people/login-share';

export type LinkRow = {
  id: string; created_at: string;
  parent_id: string; parent_name: string | null; parent_email: string | null; parent_phone: string | null;
  student_user_id: string | null; student_name: string | null; school_name: string | null; class_name: string | null;
};
type Family = { id: string; name: string; email: string; phone: string; children: LinkRow[]; childsName: boolean };
const FEW = 25;

/** One card for each parent, with their children under them. Names that need putting right come first. */
export function familiesOf(links: readonly LinkRow[]): Family[] {
  const out = new Map<string, Family>();
  for (const l of links) {
    const f = out.get(l.parent_id) ?? { id: l.parent_id, name: l.parent_name?.trim() || '', email: l.parent_email ?? '', phone: l.parent_phone ?? '', children: [], childsName: false };
    f.children.push(l);
    out.set(l.parent_id, f);
  }
  for (const f of out.values()) f.childsName = namedAfterChild(f.name, f.children.map((c) => c.student_name));
  return [...out.values()].sort((a, b) => Number(b.childsName) - Number(a.childsName) || a.name.localeCompare(b.name));
}

export function JoinedFamilies({ links, onUnlink, onChanged }: { links: readonly LinkRow[]; onUnlink: (link: LinkRow) => void; onChanged: () => void }) {
  const [find, setFind] = useState('');
  const [many, setMany] = useState(FEW);
  const families = useMemo(() => familiesOf(links), [links]);
  const shown = useMemo(() => {
    const q = find.trim().toLowerCase();
    return q ? families.filter((f) => [f.name, f.email, f.phone, ...f.children.flatMap((c) => [c.student_name, c.school_name, c.class_name])].join(' ').toLowerCase().includes(q)) : families;
  }, [families, find]);

  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <input type="search" aria-label="Find a family" value={find} onChange={(e) => { setFind(e.target.value); setMany(FEW); }} placeholder="Find a parent, child, phone or school…" className="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground" />
      <p className="mt-3 text-sm text-muted-foreground">{shown.length === 1 ? '1 parent' : `${shown.length} parents`}, {shown.reduce((n, f) => n + f.children.length, 0)} children</p>
      {shown.length === 0 && <p className="py-8 text-center text-muted-foreground">{find ? 'Nobody by that name.' : 'No parent is joined to a child yet.'}</p>}
      <ul className="mt-1 divide-y divide-border">
        {shown.slice(0, many).map((f) => (
          <li key={f.id} className="py-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-sm text-muted-foreground">Parent</p>
                <p className="break-words text-base font-bold text-foreground">{f.name || 'Name not known yet'}</p>
                <p className="break-words text-sm text-muted-foreground">{[f.phone, f.email].filter(Boolean).join(', ') || 'No phone or email'}</p>
              </div>
              {f.phone && <div className="flex gap-2">
                <a className={PLAIN_BUTTON} target="_blank" rel="noopener noreferrer" href={whatsappShare(`Hello ${f.childsName ? '' : f.name}`.trim(), f.phone)}>WhatsApp</a>
                <a className={PLAIN_BUTTON} href={`tel:${f.phone}`}>Call</a>
              </div>}
            </div>
            {f.childsName && <ParentNameFix parentId={f.id} onSaved={onChanged} />}
            <ul aria-label={`Children of ${f.name || 'this parent'}`} className="mt-3 space-y-2 border-l-2 border-primary/30 pl-3">
              {f.children.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-3">
                  <p className="min-w-0 break-words text-sm text-foreground"><span className="text-muted-foreground">Child: </span><b>{c.student_name || 'Name missing'}</b><span className="text-muted-foreground">{[c.class_name, c.school_name].filter(Boolean).map((x) => `, ${x}`).join('')}</span></p>
                  <button type="button" onClick={() => onUnlink(c)} className="min-h-11 text-sm font-semibold text-destructive hover:underline">Not their child</button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {shown.length > many && <button type="button" className={`${PLAIN_BUTTON} mt-2 w-full`} onClick={() => setMany((n) => n + FEW)}>Show more ({shown.length - many} left)</button>}
    </section>
  );
}
