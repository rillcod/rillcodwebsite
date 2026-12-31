'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ask, problemOf } from '@/components/showcase/AddToShowcase';
import { properName, schoolSection, type Paper, type Shows, type Standing } from '@/lib/certificates/certificate';
import type { ClassPapers, Learner, TermPapers } from '@/lib/certificates/server';
import { CertificatePaper, printPapers } from './CertificatePaper';

const PICK = 'min-h-11 w-full rounded-xl border border-border bg-card px-3 text-base';
const MAIN = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50';
const PLAIN = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-semibold disabled:opacity-50';
const WHY: [Standing, string][] = [['near', 'Nearly there, 40 to 49'], ['below', 'Below 40'], ['unpublished', 'Result not published yet']];
const many = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

function Look({ paper, office, onClose, onBack }: { paper: Paper; office: boolean; onClose: () => void; onBack: (paper: Paper) => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = box.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return (
    <dialog ref={box} aria-label={`Certificate for ${properName(paper.name)}`} onClose={onClose} className="m-auto max-h-[94dvh] w-[min(60rem,calc(100vw-1rem))] overflow-y-auto rounded-2xl border border-border bg-card p-3 text-foreground backdrop:bg-black/60 sm:p-5">
      <CertificatePaper paper={paper} />
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={() => printPapers([paper])} className={MAIN}>Print</button>
        <a href={`/api/certificates/${paper.id}/download`} className={PLAIN}>Save as PDF</a>
        {office && <button type="button" onClick={() => onBack(paper)} className={PLAIN}>Take it back</button>}
        <button type="button" onClick={() => box.current?.close()} className={`${PLAIN} sm:ml-auto`}>Close</button>
      </div>
    </dialog>
  );
}

const SAMPLE = { id: 'sample', code: 'SAMPLE', number: '', date: '2026-07-10', name: "The Learner's Name", project: null, school: 'Name of the School' };
const KINDS = {
  school: { ...SAMPLE, course: 'Creative Coding with Scratch', programme: 'Young Innovators', part: 1, when: 'First Term, 2026/2027 session', grade: 'Basic 4' },
  special: { ...SAMPLE, course: 'Name of the Course', programme: 'Name of the Special Programme', part: null, when: '3 August 2026 to 4 September 2026', grade: 'JSS 1' },
};
/** The office sees the certificate before giving any, and chooses what it says about the child. */
function Sample({ shows, onChange }: { shows: Shows; onChange: (next: Shows) => void }) {
  const [kind, setKind] = useState<keyof Shows>('school');
  const on = shows[kind], sample = KINDS[kind];
  return (
    <details className="rounded-2xl border border-border bg-card p-4">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-primary">See the certificate and choose what it shows</summary>
      <div className="grid gap-4 pt-2 lg:grid-cols-[1fr_17rem]">
        <CertificatePaper paper={{ ...sample, grade: on.grade ? sample.grade : null, section: on.section ? schoolSection(sample.grade) : null }} />
        <div className="space-y-3 text-[15px]">
          <label className="block text-sm font-semibold">Certificate for<select value={kind} onChange={(event) => setKind(event.target.value as keyof Shows)} className={`${PICK} mt-1 font-normal`}><option value="school">School classes</option><option value="special">Special programmes</option></select></label>
          <fieldset>
            <legend className="font-semibold">Also show</legend>
            {([['grade', "The child's grade"], ['section', 'The school section']] as const).map(([key, label]) => <label key={key} className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" checked={on[key]} onChange={(event) => onChange({ ...shows, [kind]: { ...on, [key]: event.target.checked } })} className="size-5 accent-primary" />{label}</label>)}
          </fieldset>
          <p className="text-sm text-muted-foreground">The programme and the course always show. Your choice changes every certificate of this kind, also the ones given already.</p>
        </div>
      </div>
    </details>
  );
}

function Names({ title, learners }: { title: string; learners: Learner[] }) {
  if (!learners.length) return null;
  return <div><h4 className="text-sm font-semibold">{title}</h4><ul className="mt-1 divide-y divide-border">{learners.map((one) => <li key={one.reportId} className="flex justify-between gap-3 py-1.5 text-[15px]"><span className="min-w-0 break-words">{one.name}</span><span className="shrink-0 tabular-nums text-muted-foreground">{one.score ?? 'No score'}</span></li>)}</ul></div>;
}

function ClassCard({ room, office, busy, onApprove, onLook }: { room: ClassPapers; office: boolean; busy: boolean; onApprove: (room: ClassPapers) => void; onLook: (paper: Paper) => void }) {
  const earned = room.learners.filter((one) => one.standing === 'earned');
  const others = room.learners.length - earned.length;
  return (
    <li className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <div><h3 className="break-words text-lg font-bold">{room.className}</h3><p className="break-words text-sm text-muted-foreground">{room.school}. {room.course}</p></div>
      <p className="flex flex-wrap gap-2 text-sm font-semibold">
        {earned.length > 0 && <span className="rounded-lg bg-amber-500/15 px-2.5 py-1 text-amber-900 dark:text-amber-200">{earned.length} earned one</span>}
        {room.given.length > 0 && <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-emerald-900 dark:text-emerald-200">{room.given.length} given</span>}
        {others > 0 && <span className="rounded-lg bg-muted px-2.5 py-1">{others} not yet</span>}
      </p>
      <div className="flex flex-wrap gap-2">
        {office && earned.length > 0 && <button type="button" disabled={busy} onClick={() => onApprove(room)} className={MAIN}>Give {many(earned.length, 'certificate')}</button>}
        {room.given.length > 0 && <button type="button" onClick={() => printPapers(room.given)} className={PLAIN}>Print {room.given.length === 1 ? 'it' : `all ${room.given.length}`}</button>}
      </div>
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">See names</summary>
        <div className="space-y-4 pt-1">
          {room.given.length > 0 && <div><h4 className="text-sm font-semibold">Given. Press a name to see it.</h4><ul className="divide-y divide-border">{room.given.map((paper) => <li key={paper.id}><button type="button" onClick={() => onLook(paper)} className="min-h-11 w-full break-words text-left text-[15px] font-medium text-primary">{properName(paper.name)}</button></li>)}</ul></div>}
          <Names title={office ? 'Earned one' : 'Earned one. The office gives it.'} learners={earned} />
          {WHY.map(([key, title]) => <Names key={key} title={title} learners={room.learners.filter((one) => one.standing === key)} />)}
        </div>
      </details>
    </li>
  );
}

/** Staff: one ended term at a time. The office gives a class its certificates in one press. */
export function StaffCertificates({ role }: { role: string }) {
  const office = role === 'admin';
  const [data, setData] = useState<TermPapers | null>(null);
  const [term, setTerm] = useState('');
  const [school, setSchool] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [looking, setLooking] = useState<Paper | null>(null);
  const load = useCallback(async (which: string) => {
    try { const next = await ask(`/api/certificates${which ? `?term=${which}` : ''}`) as TermPapers; setData(next); setTerm(next.term ?? ''); } catch (error) { setNote(problemOf(error)); }
  }, []);
  useEffect(() => { void load(''); }, [load]);

  const schools = useMemo(() => [...new Set(data?.classes.map((room) => room.school) ?? [])], [data]);
  const shown = data?.classes.filter((room) => !school || room.school === school) ?? [];
  const waiting = shown.reduce((sum, room) => sum + room.learners.filter((one) => one.standing === 'earned').length, 0);
  const given = shown.reduce((sum, room) => sum + room.given.length, 0);

  const give = async (room: ClassPapers) => {
    const earned = room.learners.filter((one) => one.standing === 'earned');
    if (!window.confirm(`Give certificates to ${many(earned.length, 'learner')} in ${room.className}, ${room.school}?\n\nThe learners and their parents will see them at once, and parents with an email are told.`)) return;
    setBusy(true); setNote('');
    try {
      const done = await ask('/api/certificates', 'POST', { reports: earned.map((one) => one.reportId) });
      const missed = done.problems.map((one: { reportId: string; problem: string }) => `${earned.find((learner) => learner.reportId === one.reportId)?.name}: ${one.problem}`);
      setNote([`${many(done.given, 'certificate')} given to ${room.className}, ${room.school}.`, ...missed].join(' '));
      await load(term);
    } catch (error) { setNote(problemOf(error)); } finally { setBusy(false); }
  };
  const choose = async (next: Shows) => {
    if (!data) return;
    const before = data.shows;
    setData({ ...data, shows: next }); setNote('');
    try { await ask('/api/certificates', 'PUT', next); await load(term); } catch (error) { setData((now) => now && { ...now, shows: before }); setNote(problemOf(error)); }
  };
  const takeBack = async (paper: Paper) => {
    if (!window.confirm(`Take back the certificate of ${properName(paper.name)}?\n\nThe family will not see it any more, and anyone who scans a printed copy is told it was withdrawn.`)) return;
    setLooking(null);
    try { await ask(`/api/certificates/${paper.id}`, 'DELETE'); setNote(`The certificate of ${properName(paper.name)} was taken back.`); await load(term); } catch (error) { setNote(problemOf(error)); }
  };

  return (
    <div className="space-y-5">
      <header className="space-y-1"><h1 className="text-2xl font-bold">Certificates</h1><p className="text-[15px] text-muted-foreground">{role === 'school' ? 'Certificates your learners have earned.' : 'A learner earns one for each term or special programme they finish with 50 or more.'}</p></header>
      {data && data.terms.length > 0 && (
        <div className="grid gap-3 sm:max-w-2xl sm:grid-cols-2">
          <label className="text-sm font-semibold">Term<select value={term} onChange={(event) => { setTerm(event.target.value); setSchool(''); setNote(''); void load(event.target.value); }} className={`${PICK} mt-1 font-normal`}>{data.terms.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select></label>
          {schools.length > 1 && <label className="text-sm font-semibold">School<select value={school} onChange={(event) => setSchool(event.target.value)} className={`${PICK} mt-1 font-normal`}><option value="">All {schools.length} schools</option>{schools.map((one) => <option key={one} value={one}>{one}</option>)}</select></label>}
        </div>
      )}
      {note && <p role="status" className="text-[15px] font-medium">{note}{!data && <button type="button" onClick={() => { setNote(''); void load(term); }} className="ml-2 min-h-11 font-semibold text-primary">Try again</button>}</p>}
      {!data && !note && <p role="status" className="py-10 text-center text-muted-foreground">Finding results…</p>}
      {data && office && <Sample shows={data.shows} onChange={(next) => void choose(next)} />}
      {data && shown.length > 0 && role !== 'school' && <p className="text-[15px]"><strong>{many(waiting, 'learner')}</strong> earned a certificate and {waiting === 1 ? 'is' : 'are'} waiting for it. <strong>{given}</strong> already {given === 1 ? 'has' : 'have'} one.</p>}
      {data && !shown.length && <p className="rounded-2xl border border-border bg-card p-5 text-[15px]">{role === 'school' ? 'No certificates have been given for this term yet.' : 'There are no results for this term yet.'}</p>}
      <ul className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">{shown.map((room) => <ClassCard key={room.key} room={room} office={office} busy={busy} onApprove={(one) => void give(one)} onLook={setLooking} />)}</ul>
      {data && data.older.length > 0 && !school && (
        <details className="rounded-2xl border border-border bg-card p-4"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">Given before this page, {data.older.length}</summary><ul className="divide-y divide-border">{data.older.map((paper) => <li key={paper.id}><button type="button" onClick={() => setLooking(paper)} className="min-h-11 w-full break-words text-left text-[15px] font-medium text-primary">{properName(paper.name)}, {paper.course}</button></li>)}</ul></details>
      )}
      {looking && <Look key={looking.id} paper={looking} office={office} onClose={() => setLooking(null)} onBack={(paper) => void takeBack(paper)} />}
    </div>
  );
}
