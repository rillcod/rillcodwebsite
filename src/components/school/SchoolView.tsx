'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BarList } from '@/components/charts/BarList';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Assembly } from '@/components/school/Assembly';
import { ChildProof } from '@/components/school/ChildProof';
import { Ask, Done, Seats, TermColumns } from '@/components/school/SchoolPicture';
import { fetchActionJson } from '@/lib/async-timeout';
import { partScores, presence, schoolAnswers, stillToCome } from '@/lib/school/answers';
import { bandOf, helpReason, type BandKey, type SchoolLearner, type SchoolPictureData, type TopicWeek } from '@/lib/school/picture';
import { shortClass } from '@/lib/timetable/class-times';

const FEW = 5;
const PAGE = 30;
const PICK = 'min-h-11 rounded-xl border border-border bg-background px-3 text-base text-foreground sm:text-sm';
const QUIET = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50';

async function savePdf(data: SchoolPictureData, learners: SchoolLearner[]) {
  const [{ default: JsPdf }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new JsPdf();
  const navy: [number, number, number] = [14, 27, 61];
  doc.setFillColor(...navy); doc.rect(0, 0, 210, 34, 'F');
  doc.setTextColor(255); doc.setFontSize(17); doc.text(doc.splitTextToSize(data.schoolName, 180).slice(0, 1), 14, 16);
  doc.setFontSize(10); doc.text(`${data.term.label}. Printed ${new Date().toLocaleDateString('en-GB')}.`, 14, 25);
  doc.setTextColor(0);
  // Fees are left out: this paper is often shared with teachers and parents. The PDF letters also have no naira sign.
  const { money: _fees, book: _book, ...answers } = schoolAnswers(data);
  const help = learners.some((l) => helpReason(l)), came = learners.some((l) => l.attendance);
  autoTable(doc, { startY: 40, theme: 'plain', styles: { fontSize: 10.5, cellPadding: 1.6 }, columnStyles: { 0: { cellWidth: 58, textColor: 90 }, 1: { fontStyle: 'bold' } }, body: Object.values(answers).map((a) => [a.ask, a.say.replace(' Press a name to see why.', '')]) });
  autoTable(doc, {
    startY: (doc as any).lastAutoTable.finalY + 6,
    head: [['Learner', 'Class', 'Score', ...(came ? ['Attendance'] : []), ...(help ? ['Needs help'] : [])]],
    body: learners.map((l) => [l.name, l.className, l.score == null ? '' : `${l.score}%`, ...(came ? [l.attendance ? `${l.attendance.came} of ${l.attendance.marked}` : ''] : []), ...(help ? [helpReason(l) ?? ''] : [])]),
    styles: { fontSize: 9 }, headStyles: { fillColor: navy },
  });
  doc.save(`${data.schoolName} ${data.term.label}.pdf`.replace(/[^\w .-]+/g, '-'));
}

/** Names that open: the learner, a word beside it, and the class below. */
function Names({ rows, onOpen }: { rows: Array<{ learner: SchoolLearner; says: string }>; onOpen: (l: SchoolLearner) => void }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="-mx-2 divide-y divide-border">
        {rows.slice(0, all ? undefined : FEW).map(({ learner, says }) => (
          <li key={learner.id}>
            <button type="button" onClick={() => onOpen(learner)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-muted/60">
              <span className="min-w-0"><span className="block break-words font-semibold text-foreground">{learner.name}</span><span className="block break-words text-sm text-muted-foreground">{shortClass(learner.className)}</span></span>
              <span className="max-w-[45%] shrink-0 text-right text-sm font-semibold tabular-nums text-foreground">{says}</span>
            </button>
          </li>
        ))}
      </ul>
      {rows.length > FEW && <button type="button" className={`${PLAIN_BUTTON} mt-3 w-full`} onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </>
  );
}

const WHEN: Record<TopicWeek['when'], string> = {
  taught: 'border-blue-700 bg-blue-700 text-white dark:border-blue-400 dark:bg-blue-400 dark:text-slate-950', now: 'border-blue-700 text-foreground ring-4 ring-blue-700/20 dark:border-blue-400',
  past: 'border-border bg-muted text-foreground', ahead: 'border-border text-foreground',
};
/** One class's topics, week by week, opening on the week it is in. */
function Topics({ classes }: { classes: NonNullable<SchoolPictureData['more']['topics']>['classes'] }) {
  const [id, setId] = useState(classes[0].id);
  const [all, setAll] = useState(false);
  const one = classes.find((c) => c.id === id) ?? classes[0];
  const at = one.weeks.findIndex((w) => w.when === 'now');
  const from = all ? 0 : Math.max(0, Math.min(at < 0 ? 0 : at - 1, one.weeks.length - FEW));
  const shown = all ? one.weeks : one.weeks.slice(from, from + FEW);
  return (
    <>
      {classes.length > 1 && <select aria-label="Class to see topics for" value={one.id} onChange={(e) => { setId(e.target.value); setAll(false); }} className={`${PICK} mb-3 w-full`}>{classes.map((c) => <option key={c.id} value={c.id}>{shortClass(c.name)}</option>)}</select>}
      <ol aria-label={`Topics for ${one.name}`} className="space-y-3">
        {shown.map((w) => (
          <li key={w.week} className="flex items-start gap-3">
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold tabular-nums ${WHEN[w.when]}`}><span className="sr-only">Week </span>{w.week}</span>
            <span className="min-w-0 pt-1.5"><span className={`block break-words text-foreground ${w.when === 'now' ? 'font-bold' : ''}`}>{w.topic}</span>{(w.when === 'now' || w.when === 'taught') && <span className="block text-sm text-muted-foreground">{w.when === 'now' ? 'This week' : 'Taught'}</span>}</span>
          </li>
        ))}
      </ol>
      {one.weeks.length > FEW && <button type="button" className={`${PLAIN_BUTTON} mt-3 w-full`} onClick={() => setAll((v) => !v)}>{all ? 'Show fewer weeks' : `Show all ${one.weeks.length} weeks`}</button>}
    </>
  );
}

/** How one school is doing: every learner in one picture, then the owner's questions, each with its answer and proof. */
export function SchoolView({ schoolId, above, today }: { schoolId?: string; above?: ReactNode; /** Lessons on today. */ today?: ReactNode }) {
  const [data, setData] = useState<SchoolPictureData | null>(null);
  const [error, setError] = useState('');
  const [term, setTerm] = useState('');
  const [busy, setBusy] = useState(true);
  const [klass, setKlass] = useState('');
  const [band, setBand] = useState<BandKey | ''>('');
  const [find, setFind] = useState('');
  const [sort, setSort] = useState<'name' | 'high' | 'low'>('name');
  const [many, setMany] = useState(PAGE);
  const [open, setOpen] = useState<SchoolLearner | null>(null);

  const load = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const params = new URLSearchParams({ ...(schoolId ? { school_id: schoolId } : {}), ...(term ? { term } : {}) });
      const { response, data: json } = await fetchActionJson<{ data: SchoolPictureData; error?: string }>(`/api/dashboard/school-oversight?${params}`);
      if (!response.ok || !json.data) throw new Error(json.error || 'The school page could not be loaded. Please try again.');
      setData(json.data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The school page could not be loaded. Please try again.');
    } finally { setBusy(false); }
  }, [schoolId, term]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the school again when the term or school changes
  useEffect(() => { void load(); }, [load]);

  const learners = useMemo(() => data?.learners ?? [], [data]);
  const classes = useMemo(() => [...new Set(learners.map((l) => l.className))].sort(), [learners]);
  const help = useMemo(() => learners.flatMap((l) => { const why = helpReason(l); return why ? [{ learner: l, says: why }] : []; }).sort((a, b) => (a.learner.score ?? 101) - (b.learner.score ?? 101)), [learners]);
  const best = useMemo(() => learners.filter((l) => (l.score ?? 0) >= 50).sort((a, b) => b.score! - a.score!).slice(0, FEW).map((l) => ({ learner: l, says: `${l.score}%` })), [learners]);
  const rose = useMemo(() => (data?.change?.moved ?? []).flatMap((m) => { const l = learners.find((x) => x.id === m.id); return l ? [{ learner: l, says: `up ${m.by}, now ${m.now}%` }] : []; }).slice(0, FEW), [data, learners]);
  const shown = useMemo(() => {
    const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = learners.filter((l) => (!klass || l.className === klass) && (!band || bandOf(l.score) === band) && words.every((w) => `${l.name} ${l.className}`.toLowerCase().includes(w)));
    return sort === 'name' ? list : [...list].sort((a, b) => sort === 'high' ? (b.score ?? -1) - (a.score ?? -1) : (a.score ?? 101) - (b.score ?? 101));
  }, [learners, klass, band, find, sort]);

  if (!data) return (
    <div className="space-y-4">
      {above}
      {error ? <div role="alert" className="rounded-2xl border border-border bg-card p-6 text-center"><p className="font-semibold text-foreground">{error}</p><button type="button" className={`${PLAIN_BUTTON} mt-3`} onClick={() => void load()}>Try again</button></div>
        : <p role="status" className="rounded-3xl border border-border bg-card p-16 text-center font-semibold text-foreground">Calling the school together…</p>}
      {today}
    </div>
  );

  const say = schoolAnswers(data);
  const parts = partScores(learners), came = presence(learners), waiting = stillToCome(data);
  const { more } = data;
  const reveal = () => requestAnimationFrame(() => document.getElementById('school-learners')?.scrollIntoView({ behavior: 'smooth' }));
  const seeClass = (name: string) => { setBand(''); setKlass(name === klass ? '' : name); setMany(PAGE); if (name !== klass) reveal(); };
  const seeBand = (key: BandKey) => { setKlass(''); setBand(key === band ? '' : key); setMany(PAGE); if (key !== band) reveal(); };
  const named = klass ? shortClass(klass) : band ? { top: '75 and above', good: '50 to 74', help: 'Below 50', none: 'No result' }[band] : 'All learners';

  return (
    <div className="space-y-4">
      <Assembly school={data.schoolName} learners={learners} klass={klass} band={band} onClass={seeClass} onBand={seeBand} above={above}
        sentence={say.result?.say ?? data.headline}
        tools={<>
          <select aria-label="Term" value={data.term.key} disabled={busy} onChange={(event) => { setTerm(event.target.value); setKlass(''); setBand(''); setMany(PAGE); }} className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-semibold text-foreground sm:w-auto sm:text-sm">
            {data.periods.length ? <><optgroup label="One term">{data.terms.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</optgroup><optgroup label="Longer">{data.periods.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</optgroup></> : data.terms.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
          <button type="button" className={QUIET} disabled={!shown.length} onClick={() => void savePdf(data, shown)}>Save as PDF</button>
          <Link href="/dashboard/results" className={QUIET}>Report cards</Link>
          <Link href="/dashboard/finance?workspace=paid" className={QUIET}>Rillcod fees</Link>
        </>} />
      {error && <p role="alert" className="rounded-2xl border border-border bg-card p-4 font-semibold text-foreground">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        {say.book && more.book && <Ask answer={say.book} foot={<><Link href={`/dashboard/school-reports/${more.book.id}/preview`} className={MAIN_BUTTON}>Open the report</Link><a href={`/api/school-performance-reports/${more.book.id}/pdf`} target="_blank" rel="noreferrer" className={PLAIN_BUTTON}>Save it as PDF</a></>} />}
        {say.money && more.money && <Ask answer={say.money} foot={<Link href="/dashboard/finance?tab=invoices" className={more.money.invoices ? MAIN_BUTTON : PLAIN_BUTTON}>{more.money.invoices ? 'See the invoice and pay' : 'See past invoices'}</Link>} />}
        {say.done && <Ask wide answer={say.done}><Done data={data} onClass={seeClass} /></Ask>}
        {say.better && <Ask answer={say.better}>{data.history.length > 0 && <TermColumns terms={data.history} />}</Ask>}
        {say.parts && <Ask answer={say.parts}><BarList label="Average in each part of the report card" rows={parts.map((p) => ({ key: p.key, label: p.name, value: p.average, of: 100, says: `${p.average}%` }))} /></Ask>}
        {say.help && <Ask answer={say.help}>{help.length > 0 && <Names rows={help} onOpen={setOpen} />}</Ask>}
        {say.best && <Ask answer={say.best}><Names rows={best} onOpen={setOpen} />{rose.length > 0 && <><h3 className="mt-5 font-bold text-foreground">Moved up the most</h3><Names rows={rose} onOpen={setOpen} /></>}</Ask>}
        {say.topics && more.topics && <Ask answer={say.topics} foot={<Link href="/dashboard/scheme-of-work" className={PLAIN_BUTTON}>See the scheme of work</Link>}><Topics classes={more.topics.classes} /></Ask>}
        {say.come && came && <Ask answer={say.come}><Seats percent={came.percent} /><p className="mt-3 text-sm text-muted-foreground">{came.from === 'register' ? 'From the class register' : 'From the report cards'}, {came.learners} learners, {data.term.label}</p></Ask>}
        {!!more.photos?.length && (
          <Ask wide answer={{ ask: 'What have they made?', say: 'See them at work.' }} foot={<Link href="/dashboard/showcase" className={PLAIN_BUTTON}>See everything</Link>}>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">{more.photos.map((p) => <li key={p.id}><img src={p.src} alt={p.title} loading="lazy" className="aspect-[4/3] w-full rounded-xl object-cover" /></li>)}</ul>
          </Ask>
        )}
        {say.teachers && more.teachers && (
          <Ask answer={say.teachers} foot={<Link href="/dashboard/inbox" className={PLAIN_BUTTON}>Send a message</Link>}>
            <ul className="space-y-3">{more.teachers.map((t) => <li key={t.id} className="flex items-start gap-3"><span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">{t.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}</span><span className="min-w-0"><span className="block break-words font-semibold text-foreground">{t.name}</span><span className="block break-words text-sm text-muted-foreground">{t.classes.map(shortClass).join(', ')}</span></span></li>)}</ul>
          </Ask>
        )}
        {(say.next || today) && <Ask answer={say.next ?? { ask: 'What comes next?', say: 'Lessons today.' }} foot={<Link href="/dashboard/timetable" className={PLAIN_BUTTON}>See the timetable</Link>}>{today}</Ask>}
        {waiting.length > 0 && (
          <Ask answer={{ ask: 'What is not here yet?', say: waiting.length === 1 ? `${waiting[0]}.` : `${waiting.length} things we have not given you.` }} foot={<Link href="/dashboard/inbox" className={PLAIN_BUTTON}>Ask the Rillcod office</Link>}>
            {waiting.length > 1 && <ul className="space-y-2">{waiting.map((w) => <li key={w} className="flex items-center gap-3 text-foreground"><span aria-hidden className="h-4 w-4 shrink-0 rounded-full border-2 border-dashed border-muted-foreground" />{w}</li>)}</ul>}
          </Ask>
        )}
      </div>
      {more.failed.length > 0 && <p role="alert" className="rounded-2xl border border-border bg-card p-4 font-semibold text-foreground">Could not open: {more.failed.join(', ')}. Please refresh the page.</p>}

      <section id="school-learners" aria-label="Learners" className="scroll-mt-20 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold text-foreground">{named} ({shown.length})</h2>{(klass || band) && <button type="button" className={PLAIN_BUTTON} onClick={() => { setKlass(''); setBand(''); }}>Show all learners</button>}</div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:flex">
          <input type="search" aria-label="Find a learner" placeholder="Find a learner" value={find} onChange={(event) => { setFind(event.target.value); setMany(PAGE); }} className={`${PICK} col-span-2 min-w-0 sm:flex-1`} />
          <select aria-label="Choose a class" value={klass} onChange={(event) => { setKlass(event.target.value); setMany(PAGE); }} className={`${PICK} min-w-0`}>
            <option value="">All classes</option>{classes.map((c) => <option key={c} value={c}>{shortClass(c)}</option>)}
          </select>
          <select aria-label="Order" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className={`${PICK} min-w-0`}>
            <option value="name">By name</option><option value="high">Highest score</option><option value="low">Lowest score</option>
          </select>
        </div>
        {shown.length === 0 ? <p className="py-8 text-center text-muted-foreground">{learners.length ? 'Nobody matches.' : 'No learners yet.'}</p> : (
          <ul className="-mx-2 mt-2 divide-y divide-border">
            {shown.slice(0, many).map((l) => (
              <li key={l.id}>
                <button type="button" onClick={() => setOpen(l)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-muted/60">
                  <span className="min-w-0"><span className="block break-words font-semibold text-foreground">{l.name}</span><span className="block break-words text-sm text-muted-foreground">{shortClass(l.className)}</span></span>
                  <span className={`shrink-0 tabular-nums text-foreground ${l.score == null ? 'text-sm' : 'text-lg font-bold'}`}>{l.score == null ? 'No result' : `${l.score}%`}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {shown.length > many && <button type="button" className={`${PLAIN_BUTTON} mt-2 w-full`} onClick={() => setMany((n) => n + PAGE)}>Show more ({shown.length - many} left)</button>}
      </section>
      {open && <ChildProof learner={open} term={data.term.label} onClose={() => setOpen(null)} />}
    </div>
  );
}
