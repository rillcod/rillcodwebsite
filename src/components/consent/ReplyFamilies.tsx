'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReplyChild } from '@/lib/consent/reply-families';
import { buildWaMessage } from '@/lib/credentials/login-message';
import { manualWhatsAppUrl } from '@/lib/whatsapp/approval';
import { SchoolClassOptions } from '@/components/classes/GradeSelect';
import { Sheet } from '@/components/people/Sheet';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';

type Login = { name: string; email: string; password: string };
type Done = { parentName: string; phone: string; text: string; parent?: { email: string; password: string | null }; logins: Login[]; school: string; emailed: boolean };

const SELECT = 'mt-1.5 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground sm:text-sm';
const FEW = 5;

async function call(url: string, method: string, body?: unknown): Promise<any> {
  const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof json.error === 'string' ? json.error : 'That did not work. Please try again.');
  return json;
}

/** The school is already on the card, so "Regila · Young Innov · Basic 4-6" loses its first part. */
const shortClass = (name: string) => name.split(' · ').slice(name.split(' · ').length > 1 ? 1 : 0).join(' · ');
const familyKey = (c: ReplyChild) => (c.email || c.phone.replace(/\D/g, '').slice(-10) || c.leadId).toLowerCase();

/** What the system would answer. Empty when only a person can know. */
export function firstAnswer(c: ReplyChild): string {
  if (c.does === 'add') return c.classId ? `class:${c.classId}` : '';
  if (c.looksLike.length > 1) return '';
  return `${c.looksLike[0].heldBy ? 'already' : 'join'}:${c.looksLike[0].id}`;
}

/** Parents mistype too. Staff put the child's details right before the child joins a class. */
function CorrectChild({ child, onClose, onSaved }: { child: ReplyChild; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(child.childName);
  const [gender, setGender] = useState(child.gender.toLowerCase());
  const [grade, setGrade] = useState(child.grade ?? '');
  const [age, setAge] = useState(child.age ? String(child.age) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true); setError('');
    try {
      await call('/api/consent-forms/replies', 'POST', { action: 'correct', leadId: child.leadId, childIndex: child.childIndex, name, gender, grade, age });
      await onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That did not work. Please try again.');
      setBusy(false);
    }
  }
  return (
    <Sheet title="Correct the child" note={child.parentName} onClose={onClose} foot={<button type="button" className={`${MAIN_BUTTON} w-full`} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>}>
      <label className="block text-sm text-foreground">Full name<input value={name} onChange={(e) => setName(e.target.value)} className={SELECT} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm text-foreground">Boy or girl?
          <select value={gender} onChange={(e) => setGender(e.target.value)} className={SELECT}><option value="">Not given</option><option value="male">Boy</option><option value="female">Girl</option></select>
        </label>
        <label className="block text-sm text-foreground">Age now<input type="number" inputMode="numeric" min={3} max={25} value={age} onChange={(e) => setAge(e.target.value)} className={SELECT} /></label>
      </div>
      <label className="block text-sm text-foreground">Class in school now
        <select value={grade} onChange={(e) => setGrade(e.target.value)} className={SELECT}><option value="">Not given</option><SchoolClassOptions /></select>
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </Sheet>
  );
}

/** Families who filled a form and are not in place yet. One card for a family, one button to finish it. */
export function ReplyFamilies({ formId, onChanged }: { formId?: string; onChanged?: () => void }) {
  const [list, setList] = useState<ReplyChild[] | null>(null);
  const [error, setError] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [keep, setKeep] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Done[]>([]);
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState('');
  const [correcting, setCorrecting] = useState<ReplyChild | null>(null);

  const load = useCallback(async () => {
    try {
      setList((await call('/api/consent-forms/replies', 'GET')).children ?? []);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'We could not load the families.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const { families, sure } = useMemo(() => {
    const mine = (list ?? []).filter((c) => !formId || c.formId === formId);
    const by = new Map<string, ReplyChild[]>();
    for (const c of mine.filter((c) => !c.alone)) by.set(familyKey(c), [...(by.get(familyKey(c)) ?? []), c]);
    return { families: [...by.entries()], sure: mine.filter((c) => c.alone).length };
  }, [formId, list]);

  const answerOf = (c: ReplyChild) => answers[c.key] ?? firstAnswer(c);

  async function finish(key: string, kids: ReplyChild[]) {
    setBusy(key); setProblem((p) => ({ ...p, [key]: '' }));
    const lead = kids[0];
    const result: Done = { parentName: lead.parentName || 'Parent', phone: lead.phone, text: '', logins: [], school: lead.schoolName, emailed: false };
    const placed: string[] = [];
    let sendLogin = '';
    try {
      // A new child first: that makes the parent's login and sends it once. Brothers and sisters then join the same login.
      for (const c of [...kids].sort((a, b) => Number(answerOf(b).startsWith('class:')) - Number(answerOf(a).startsWith('class:')))) {
        const [what, id] = answerOf(c).split(':');
        const line = { leadId: c.leadId, childIndex: c.childIndex };
        if (what === 'class') {
          const said = await call('/api/consent-forms/replies', 'POST', { ...line, action: 'add', classId: id });
          if (said.account) {
            const made = await call(`/api/consent-forms/leads/${c.leadId}/create-portal-account`, 'POST', { classId: id, child_index: c.childIndex });
            if (!made.studentsOnboarded) throw new Error(`${c.childName} is already in the school. Choose them from the list.`);
            result.logins.push(...made.newStudents);
            if (made.tempPassword) result.parent = { email: made.email, password: made.tempPassword };
            result.emailed = true;
          } else result.logins.push(...(said.logins ?? []));
        } else {
          const said = await call('/api/consent-forms/replies', 'POST', { ...line, action: what, learnerId: id });
          if (said.newParent) sendLogin = c.leadId;
          const learner = c.looksLike.find((l) => l.id === id);
          if (what === 'join' && learner?.shouldBe && learner.classId && !keep[c.key]) {
            await call(`/api/classes/${learner.classId}/enroll`, 'PATCH', { updateStudent: { studentId: id, grade: learner.shouldBe } });
          }
        }
        placed.push(c.childName);
      }
      if (sendLogin) {
        const sent = await call(`/api/consent-forms/leads/${sendLogin}/create-portal-account`, 'PUT');
        result.parent = { email: sent.email, password: sent.tempPassword ?? null };
        result.logins = sent.students ?? result.logins;
        result.emailed = (sent.channels ?? []).includes('email');
      }
      setAsking('');
    } catch (cause) {
      setProblem((p) => ({ ...p, [key]: cause instanceof Error ? cause.message : 'That did not work. Please try again.' }));
    }
    if (placed.length) {
      result.text = `${placed.join(' and ')} ${placed.length > 1 ? 'are' : 'is'} in place.`;
      setDone((d) => [result, ...d]);
      onChanged?.();
      await load();
    }
    setBusy('');
  }

  async function notComing(key: string, kids: ReplyChild[]) {
    setBusy(key);
    try {
      for (const leadId of new Set(kids.map((c) => c.leadId))) {
        const c = kids.find((k) => k.leadId === leadId)!;
        await call('/api/consent-forms/replies', 'POST', { action: 'not_coming', leadId, childIndex: c.childIndex });
      }
      onChanged?.();
      await load();
    } catch (cause) {
      setProblem((p) => ({ ...p, [key]: cause instanceof Error ? cause.message : 'That did not work. Please try again.' }));
    }
    setAsking(''); setBusy('');
  }

  async function joinSure() {
    setBusy('sure');
    try {
      const { joined } = await call('/api/consent-forms/replies', 'POST', { action: 'sure' });
      setDone((d) => [{ parentName: '', phone: '', text: `${joined} ${joined === 1 ? 'child is' : 'children are'} now with their parents. No message was sent.`, logins: [], school: '', emailed: false }, ...d]);
      onChanged?.();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That did not work. Please try again.');
    }
    setBusy('');
  }

  if (error) return <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4"><p className="text-sm text-foreground">{error}</p><button type="button" className={PLAIN_BUTTON} onClick={() => void load()}>Try again</button></div>;
  if (!list || (!families.length && !sure && !done.length)) return null;
  const shown = all ? families : families.slice(0, FEW);

  return (
    <section aria-label="Families to put in place" className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Families to put in place{families.length > 0 && ` (${families.length})`}</h2>
        {families.length > 0 && <p className="text-sm text-muted-foreground">They filled a form. Check each answer, then press the button.</p>}
      </div>

      {done.map((d, i) => (
        <div key={i} role="status" className="space-y-3 rounded-2xl border border-emerald-600/40 bg-emerald-500/10 p-4">
          <p className="text-base font-semibold text-foreground">{d.text}</p>
          {d.emailed && <p className="text-sm text-foreground">The login was emailed to {d.parent?.email ?? 'the parent'}.</p>}
          {d.phone && (d.parent || d.logins.length > 0) && (
            <a className={MAIN_BUTTON} target="_blank" rel="noopener noreferrer"
              href={manualWhatsAppUrl(d.phone, buildWaMessage(d.parentName, d.school || null, d.parent ? { ...d.parent, label: 'Parent' } : null, d.logins.map((l) => ({ email: l.email, password: l.password || null, label: l.name })), window.location.origin))}>
              Send the login on WhatsApp
            </a>
          )}
        </div>
      ))}

      {sure > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
          <p className="min-w-0 flex-1 text-sm text-foreground">{sure} more {sure === 1 ? 'child matches' : 'children match'} our records. They join their parents by themselves tonight.</p>
          <button type="button" className={PLAIN_BUTTON} disabled={Boolean(busy)} onClick={() => void joinSure()}>{busy === 'sure' ? 'Joining…' : 'Do it now'}</button>
        </div>
      )}

      {shown.map(([key, kids]) => {
        const lead = kids[0];
        const ready = kids.every((c) => answerOf(c));
        const adds = kids.some((c) => answerOf(c).startsWith('class:'));
        const makesLogin = adds || (Boolean(lead.email) && !lead.hasAccount && kids.some((c) => answerOf(c).startsWith('join:')));
        return (
          <article key={key} className="space-y-4 rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="break-words text-base font-semibold text-foreground">{lead.parentName || 'Parent'}</h3>
                <p className="break-words text-sm text-muted-foreground">{lead.schoolName}</p>
                {!lead.email && <p className="text-sm text-muted-foreground">No email. They will not have a parent login yet.</p>}
              </div>
              {lead.phone && <a className={PLAIN_BUTTON} target="_blank" rel="noopener noreferrer" href={manualWhatsAppUrl(lead.phone, `Hello ${lead.parentName || ''}. This is Rillcod Technologies. Thank you for filling the form for ${kids.map((c) => c.childName).join(' and ')}.`)}>WhatsApp</a>}
            </div>

            {kids.map((c) => {
              const answer = answerOf(c);
              const learner = c.looksLike.find((l) => `join:${l.id}` === answer);
              const fits = c.classes.filter((k) => k.fits), others = c.classes.filter((k) => !k.fits);
              return (
                <div key={c.key} className="border-t border-border pt-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 break-words text-base font-semibold text-foreground">{c.childName}</p>
                    <button type="button" aria-label={`Correct ${c.childName}`} className="-my-2 min-h-11 shrink-0 text-sm font-semibold text-primary underline" onClick={() => setCorrecting(c)}>Correct</button>
                  </div>
                  <label className="block text-sm text-muted-foreground">
                    {[c.gender.toLowerCase() === 'male' ? 'Boy' : c.gender.toLowerCase() === 'female' ? 'Girl' : '', c.grade ?? (c.typedClass ? `wrote “${c.typedClass}”` : 'class not given'), c.age ? `about ${c.age} years` : '', c.start ? `Level ${c.start.level}` : ''].filter(Boolean).join(' · ')}
                    <select aria-label={`Where ${c.childName} belongs`} className={SELECT} value={answer} onChange={(e) => setAnswers((a) => ({ ...a, [c.key]: e.target.value }))}>
                      {!answer && <option value="">{c.looksLike.length ? 'Which one is this child?' : 'Choose a class'}</option>}
                      {c.looksLike.length > 0 && (
                        <optgroup label="Already in the school">
                          {c.looksLike.map((l) => <option key={l.id} value={`${l.heldBy ? 'already' : 'join'}:${l.id}`}>{`${l.name}, ${l.grade ?? 'no class'}${l.heldBy ? ` (with ${l.heldBy})` : ''}`}</option>)}
                        </optgroup>
                      )}
                      {fits.length > 0 && <optgroup label={`New child, takes ${c.grade}`}>{fits.map((k) => <option key={k.id} value={`class:${k.id}`}>Add to {shortClass(k.name)}</option>)}</optgroup>}
                      {others.length > 0 && <optgroup label={fits.length ? 'New child, other classes' : 'New child'}>{others.map((k) => <option key={k.id} value={`class:${k.id}`}>Add to {shortClass(k.name)}</option>)}</optgroup>}
                    </select>
                  </label>
                  {answer.startsWith('already:') && <p className="mt-1.5 text-sm text-muted-foreground">Another parent already has this child. We only close this form.</p>}
                  {learner?.shouldBe && learner.classId && (
                    <label className="mt-1 flex min-h-11 items-center gap-3 text-sm text-foreground">
                      <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={!keep[c.key]} onChange={(e) => setKeep((k) => ({ ...k, [c.key]: !e.target.checked }))} />
                      New school year: change {learner.grade ?? 'no class'} to {learner.shouldBe}
                    </label>
                  )}
                  {c.note && <p className="mt-1.5 break-words text-sm text-muted-foreground">Parent’s note: {c.note}</p>}
                </div>
              );
            })}

            {problem[key] && <p role="alert" className="text-sm text-destructive">{problem[key]}</p>}
            {asking === key ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="w-full text-sm text-foreground">Take this family off the list? Their form stays saved.</p>
                <button type="button" className={PLAIN_BUTTON} disabled={Boolean(busy)} onClick={() => void notComing(key, kids)}>Yes, not coming</button>
                <button type="button" className={PLAIN_BUTTON} onClick={() => setAsking('')}>Keep</button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={`${MAIN_BUTTON} flex-1 sm:flex-none`} disabled={!ready || Boolean(busy)} onClick={() => void finish(key, kids)}>
                  {busy === key ? 'Saving…' : makesLogin ? 'Save and send login' : 'Save'}
                </button>
                <button type="button" className={PLAIN_BUTTON} disabled={Boolean(busy)} onClick={() => setAsking(key)}>Not coming</button>
              </div>
            )}
          </article>
        );
      })}
      {correcting && <CorrectChild child={correcting} onClose={() => setCorrecting(null)} onSaved={async () => { setAnswers((a) => { const next = { ...a }; delete next[correcting.key]; return next; }); await load(); }} />}
      {families.length > FEW && <button type="button" className={`${PLAIN_BUTTON} w-full`} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${families.length} families`}</button>}
    </section>
  );
}
