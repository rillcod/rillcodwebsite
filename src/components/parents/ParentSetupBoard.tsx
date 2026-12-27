'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { BarList } from '@/components/charts/BarList';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { fetchActionJson } from '@/lib/async-timeout';
import { whatsappShare } from '@/lib/people/login-share';
import { FIELD_NAME, sayValue, type ChangeRequest } from '@/lib/students/change-requests';
import type { StoppedClaim } from '@/lib/parent-claim/stopped';
import type { ParentSetupRow, ParentStep, SchoolContacts } from '@/lib/parents/parent-setup';

type Question = { leadId: string; childIndex: number; learnerId: string; parentId: string; formName: string; learnerName: string; parentName: string; sure: boolean; why: string };
type Setup = { rows: ParentSetupRow[]; schools: SchoolContacts[]; questions: Question[]; stopped: StoppedClaim[]; changes: ChangeRequest[]; automatic: boolean | null };

const STEPS: Array<{ step: ParentStep; name: string; next: string }> = [
  { step: 'no_child', name: 'No child joined', next: 'Join the child first, or their page opens empty.' },
  { step: 'not_told', name: 'Never told', next: 'They have an account and nobody has told them.' },
  { step: 'waiting', name: 'Told, not opened', next: 'We wrote to them. They have not come in yet.' },
  { step: 'not_delivered', name: 'Email did not arrive', next: 'Check the address, or use WhatsApp.' },
  { step: 'call', name: 'Needs a call', next: 'Email is not working for this family.' },
  { step: 'using', name: 'Using their page', next: 'They have opened it.' },
];
const day = (value: string | null) => (value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const MOST = 25;

function hello(row: ParentSetupRow): string {
  const who = row.children.map((c) => c.trim().split(/\s+/)[0]).join(' and ') || 'your child';
  return `Hello ${row.name}. This is Rillcod Technologies${row.school ? `, at ${row.school}` : ''}. Your page to follow ${who} is ready. Open ${window.location.origin}/login?type=parent&email=${encodeURIComponent(row.email)} and use your email, ${row.email}. If you do not have the password, press "Forgot password" there, or reply to me here and I will help.`;
}

/** Everyone who should be following a child, and exactly where each of them stopped. */
export function ParentSetupBoard({ onLinkByHand }: { onLinkByHand: () => void }) {
  const [data, setData] = useState<Setup | null>(null);
  const [error, setError] = useState('');
  const [step, setStep] = useState<ParentStep>('not_told');
  const [find, setFind] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState('');
  const [allSchools, setAllSchools] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const { response, data: json } = await fetchActionJson<Setup & { error?: string }>('/api/parents/setup');
      if (!response.ok) throw new Error(json.error || 'Could not load the parents.');
      setData(json as Setup);
      setPicked(new Set());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the parents.');
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- first load of the page
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const count = (s: ParentStep) => rows.filter((r) => r.step === s).length;
  const shown = useMemo(() => {
    const q = find.trim().toLowerCase();
    return rows.filter((r) => (q ? [r.name, r.email, r.phone, r.school, ...r.children].join(' ').toLowerCase().includes(q) : r.step === step));
  }, [rows, step, find]);

  async function act(key: string, body: object, done: (json: any) => string) {
    setBusy(key);
    try {
      const { response, data: json } = await fetchActionJson<any>('/api/parents/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(json.error || 'It did not work. Try again.');
      toast.success(done(json));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'It did not work. Try again.');
    } finally {
      setBusy('');
    }
  }
  const invite = (ids: string[]) => {
    if (ids.length > 1 && !confirm(`Email ${ids.length} parents now? Each gets a login for their own page.`)) return;
    void act('invite', { action: 'invite', parentIds: ids }, (j) => `Sent to ${j.sent}${j.notSent ? `. ${j.notSent} could not be sent` : ''}`);
  };

  if (error) return <div role="alert" className="rounded-2xl border border-border bg-card p-6 text-center"><p className="font-semibold text-foreground">{error}</p><button type="button" className={`${PLAIN_BUTTON} mt-3`} onClick={() => void load()}>Try again</button></div>;
  if (!data) return <p className="rounded-2xl border border-border bg-card p-10 text-center text-muted-foreground">Loading the parents…</p>;

  const learners = data.schools.reduce((n, s) => n + s.learners, 0);
  const total = (key: 'reachable' | 'joined' | 'opened') => data.schools.reduce((n, s) => n + s[key], 0);
  const gaps = [...data.schools].sort((a, b) => (b.learners - b.reachable) - (a.learners - a.reachable));
  const mayInvite = step === 'not_told' || step === 'waiting' || step === 'not_delivered' || step === 'call';
  const inviteable = shown.filter((r) => r.email && r.children.length && !r.opened);

  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h2 className="font-bold text-foreground">From learner to parent</h2>
          <p className="mb-3 text-sm text-muted-foreground">We can reach the family of {total('reachable')} of {learners} learners.</p>
          <BarList label="How many learners reach each step" rows={[
            { key: 'all', label: 'Learners', value: learners, of: learners, says: String(learners) },
            { key: 'reach', label: 'We have a phone or email', value: total('reachable'), of: learners, says: String(total('reachable')) },
            { key: 'join', label: 'Joined to a parent account', value: total('joined'), of: learners, says: String(total('joined')) },
            { key: 'open', label: 'Parent has opened it', value: total('opened'), of: learners, says: String(total('opened')) },
          ]} />
        </section>
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h2 className="font-bold text-foreground">Families we can reach, by school</h2>
          <p className="mb-3 text-sm text-muted-foreground">Biggest gap first. These numbers can only come from the school or the learners.</p>
          <BarList label="Families we can reach in each school" rows={gaps.slice(0, allSchools ? undefined : 5).map((s) => ({ key: s.id, label: s.school, value: s.reachable, of: s.learners, says: `${s.reachable} of ${s.learners}` }))} />
          <div className="mt-2 flex flex-wrap gap-2">
            {gaps.length > 5 && <button type="button" className={PLAIN_BUTTON} onClick={() => setAllSchools((v) => !v)}>{allSchools ? 'Show fewer' : `Show all ${gaps.length}`}</button>}
            <Link href="/dashboard/classes" className={PLAIN_BUTTON}>Collect numbers in a class</Link>
          </div>
        </section>
      </div>

      {data.changes.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h2 className="font-bold text-foreground">Changes families asked for ({data.changes.length})</h2>
          <p className="text-sm text-muted-foreground">We keep the first answer until you say yes.</p>
          <ul className="mt-2 divide-y divide-border">
            {data.changes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <p className="min-w-[14rem] flex-1 text-sm"><b className="text-foreground">{c.learnerName}</b>{c.school && `, ${c.school}`}
                  <span className="block text-foreground">{FIELD_NAME[c.field]}: {sayValue(c.field, c.from)} → <b>{sayValue(c.field, c.to)}</b></span>
                  <span className="block text-muted-foreground">Asked by {c.askedBy} on {day(c.at)}</span>
                </p>
                <div className="flex gap-2">
                  <button type="button" disabled={Boolean(busy)} className={PLAIN_BUTTON} onClick={() => void act(c.id, { action: 'answer_change', id: c.id, yes: true }, () => `${FIELD_NAME[c.field]} changed`)}>Yes, change it</button>
                  <button type="button" disabled={Boolean(busy)} className={PLAIN_BUTTON} onClick={() => void act(c.id, { action: 'answer_change', id: c.id, yes: false }, () => 'Kept as it was')}>No</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.stopped.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h2 className="font-bold text-foreground">Parents who started and stopped ({data.stopped.length})</h2>
          <p className="text-sm text-muted-foreground">They scanned their child’s card but did not finish. Check that you know them, then join them. Their login is sent to their email.</p>
          <ul className="mt-2 divide-y divide-border">
            {data.stopped.map((c) => (
              <li key={c.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <p className="min-w-[14rem] flex-1 text-sm"><b className="text-foreground">{c.name}</b>{c.relationship && ` (${c.relationship.toLowerCase()})`} for <b className="text-foreground">{c.learnerName}</b>{c.school && `, ${c.school}`}.
                  <span className="block break-words text-muted-foreground">{[new Date(c.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), c.email, c.phone].filter(Boolean).join(' · ')}</span>
                  {c.parentId && <span className="block text-muted-foreground">They already have a parent account, so that one is used.</span>}
                  {c.needsEmail && <span className="block font-semibold text-foreground">They typed a school login, so the code never reached them. Call and ask for their own email.</span>}
                </p>
                <div className="flex flex-wrap gap-2">
                  {c.phone && <a className={PLAIN_BUTTON} href={`tel:${c.phone}`}>Call</a>}
                  {!c.needsEmail && <button type="button" disabled={Boolean(busy)} className={PLAIN_BUTTON} onClick={() => void act(c.key, { action: 'finish_claim', key: c.key }, () => `${c.name} is joined to ${c.learnerName}`)}>{busy === c.key ? 'Joining…' : 'Join them'}</button>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.questions.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h2 className="font-bold text-foreground">Is this the same child?</h2>
          <p className="text-sm text-muted-foreground">A parent named a child on a form, and we found somebody like them in class.</p>
          <ul className="mt-2 divide-y divide-border">
            {data.questions.map((q) => (
              <li key={`${q.leadId}:${q.childIndex}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <p className="min-w-0 text-sm"><b className="text-foreground">{q.formName}</b> on the form of {q.parentName}, <b className="text-foreground">{q.learnerName}</b> in class.<span className="block text-muted-foreground">{q.sure ? 'This will be joined tonight.' : q.why}</span></p>
                <button type="button" disabled={Boolean(busy)} className={PLAIN_BUTTON} onClick={() => void act(q.learnerId, { action: 'join', leadId: q.leadId, learnerId: q.learnerId, parentId: q.parentId }, () => `${q.learnerName} is joined`)}>{busy === q.learnerId ? 'Joining…' : 'Yes, join them'}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
        <h2 className="font-bold text-foreground">Where each parent stopped</h2>
        {data.automatic !== null && <p className="text-sm text-muted-foreground">{data.automatic ? 'The system invites up to 15 parents each morning, 3 emails each at most.' : 'Automatic invitations are off.'} <Link className="font-semibold text-primary underline" href="/dashboard/office?workspace=settings&section=automation">Change this</Link></p>}
        <div className="mt-3">
          <BarList label="Parents at each step. Press one to see them" rows={STEPS.filter((s) => count(s.step) > 0 || s.step === step).map((s) => ({ key: s.step, label: s.name, value: count(s.step), of: rows.length, says: String(count(s.step)), on: !find && step === s.step, onOpen: () => { setStep(s.step); setFind(''); setPicked(new Set()); } }))} />
        </div>

        <div className="mt-4 border-t border-border pt-4">
          <input type="search" aria-label="Find a parent" value={find} onChange={(e) => { setFind(e.target.value); setPicked(new Set()); }} placeholder="Find a parent, child, phone or school…" className="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground" />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">{find ? `${shown.length} found` : STEPS.find((s) => s.step === step)?.next}</p>
            <div className="flex flex-wrap gap-2">
              {step === 'no_child' && !find && <button type="button" className={MAIN_BUTTON} onClick={onLinkByHand}>Join a child by hand</button>}
              {(mayInvite || find) && inviteable.length > 0 && <>
                <button type="button" className={PLAIN_BUTTON} onClick={() => setPicked(picked.size ? new Set() : new Set(inviteable.slice(0, MOST).map((r) => r.id)))}>{picked.size ? 'Clear' : `Pick ${Math.min(MOST, inviteable.length)}`}</button>
                <button type="button" disabled={!picked.size || Boolean(busy)} className={MAIN_BUTTON} onClick={() => invite([...picked])}>{busy === 'invite' ? 'Sending…' : `Email ${picked.size || ''} picked`}</button>
              </>}
            </div>
          </div>
          {shown.length === 0 ? <p className="py-8 text-center text-muted-foreground">Nobody here.</p> : (
            <ul className="mt-2 divide-y divide-border">
              {shown.map((r) => {
                const canMail = Boolean(r.email && r.children.length && !r.opened);
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                    {canMail && <input type="checkbox" aria-label={`Pick ${r.name}`} className="h-5 w-5 shrink-0 accent-primary" checked={picked.has(r.id)} disabled={!picked.has(r.id) && picked.size >= MOST} onChange={() => setPicked((old) => { const next = new Set(old); if (!next.delete(r.id)) next.add(r.id); return next; })} />}
                    <div className="min-w-0 flex-1 basis-56 text-sm">
                      <p className="break-words font-bold text-foreground">{r.name}</p>
                      <p className="break-words text-muted-foreground">{r.children.length ? r.children.join(', ') : 'No child joined'}{r.school ? ` · ${r.school}` : ''}</p>
                      <p className="break-words text-muted-foreground">{[r.formAt && `Filled the form ${day(r.formAt)}`, r.lastMailAt ? `Last email ${day(r.lastMailAt)}` : 'No email sent yet', r.invites > 0 && `${r.invites} invitation${r.invites === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</p>
                      {find && <p className="font-semibold text-foreground">{STEPS.find((s) => s.step === r.step)?.name}</p>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {canMail && <button type="button" disabled={Boolean(busy)} className={PLAIN_BUTTON} onClick={() => invite([r.id])}>Email</button>}
                      {r.phone && <a className={PLAIN_BUTTON} target="_blank" rel="noopener noreferrer" href={whatsappShare(hello(r), r.phone)}>WhatsApp</a>}
                      {r.phone && <a className={PLAIN_BUTTON} href={`tel:${r.phone}`}>Call</a>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
