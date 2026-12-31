'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FIELD, HandedSheet, naira, PaymentSheet, PriceSheet, PrintSheet, RemindSheet, type Change } from '@/components/finance/who-paid/WhoPaidSheets';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Figure } from '@/components/school/Figure';
import { fetchActionJson } from '@/lib/async-timeout';
import { announceListChange, LIST_CHANGED } from '@/lib/finance/learner-list';
import { receiptPhotoUrl } from '@/lib/finance/receipt-photo';
import { riverWords, type River } from '@/lib/finance/school-river';
import { SINGLE_GRADES } from '@/lib/classes/naming';
import { GradeSelect } from '@/components/classes/GradeSelect';
import { extractParentGrade } from '@/lib/billing/class-grouping';
import { PaidTable, saveExcel, UnpaidTable } from './PaidTable';
import { asksUs, claimIsFull, gradeChoices, gradeWords, lastReminded, mayRemind, narrow, owes, sayPhone, totals, type NotInClass, type Payer, type Payment, type WhoPaidData } from '@/lib/finance/who-paid';
import { flushFinanceWorkspace, hydrateFinanceWorkspace } from '@/lib/finance/workspace-sync';
import { classParentsHref } from '@/lib/parents/class-parents';
import { shortClass } from '@/lib/timetable/class-times';

const niceDay = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
const LINK = 'inline-flex min-h-11 items-center text-left text-sm font-semibold text-primary';
type Show = 'unpaid' | 'paid' | 'all';
/** The same checked colours as the school page: blue is done, gold is part way, an outline is nothing yet. */
const STATE: Record<Payer['state'], string | null> = { paid: '#3987E5', part: '#C98500', none: null, free: '#64748B' };
const QUIET = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold text-foreground hover:bg-muted';
const PICK_ONE = 'min-h-11 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-base font-semibold text-foreground sm:w-auto sm:max-w-xs sm:text-sm';
type Opened = { sheet: 'pay'; learner: Payer | null; loose?: NotInClass; payment?: Payment } | { sheet: 'remind'; only?: string; start?: 'whatsapp' } | { sheet: 'price' | 'print' | 'handed' } | null;

const inShow = (show: Show, p: Payer) => show === 'all' || (show === 'paid' ? p.state === 'paid' : p.state === 'none' || p.state === 'part');

/** The school's account, term by term. Money above one invoice pays the next open one. */
function RiverCard({ river, now, onTerm }: { river: River; now: string; onTerm: (key: string) => void }) {
  const most = Math.max(...river.bends.map((b) => Math.max(b.due, b.got)), 1);
  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h3 className="text-lg font-bold text-foreground">The school and Rillcod, all terms</h3>
      <p className={`mt-1 font-semibold ${river.balance < 0 ? 'text-amber-900 dark:text-amber-300' : 'text-emerald-800 dark:text-emerald-300'}`}>{riverWords(river.balance, naira)}</p>
      <ul className="mt-3 divide-y divide-border">
        {[...river.bends].reverse().map((b) => (
          <li key={b.term} className="py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4"><button type="button" aria-current={b.term === now ? 'true' : undefined} onClick={() => onTerm(b.term)} className="min-h-11 text-left font-bold text-primary">{b.name}</button><b className="tabular-nums text-foreground">{b.left >= 1 ? `${naira(b.left)} left to pay` : b.spare >= 1 ? `Paid, and ${naira(b.spare)} more` : 'Paid'}</b></div>
            <div aria-hidden className="flex h-3 overflow-hidden rounded-full bg-muted" style={{ width: `${Math.max(12, (Math.max(b.due, b.got) / most) * 100)}%` }}><span className="bg-emerald-600" style={{ flexGrow: Math.min(b.got, b.due) }} /><span className="bg-[#3987E5]" style={{ flexGrow: b.fromOther + b.spare }} /><span className="bg-amber-500" style={{ flexGrow: b.left }} /></div>
            <p className="mt-1.5 text-sm text-muted-foreground">{[`${naira(b.due)} due${b.seats ? ` for ${b.seats} learners` : ''}`, `${naira(b.got)} received`, b.fromOther > 0 && `${naira(b.fromOther)} from another term`].filter(Boolean).join(', ')}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PaymentLine({ payment, onOpen }: { payment: Payment; onOpen?: () => void }) {
  const says = payment.receipt ? `Receipt ${payment.receipt}` : payment.withFees ? 'With school fees' : 'Paid';
  const online = payment.online && payment.uid;
  return (
    <span className="block text-sm text-muted-foreground">
      <span className="font-semibold text-foreground">{online ? 'Paid online' : says}</span>{[payment.amount == null ? '' : naira(payment.amount), niceDay(payment.date)].filter(Boolean).map((x) => `, ${x}`).join('')}
      {payment.photo && <a href={receiptPhotoUrl(payment.photo)} target="_blank" rel="noreferrer" className={`${LINK} ml-3`}>See photo</a>}
      {onOpen && payment.uid && !payment.withFees && !payment.online && <button type="button" onClick={onOpen} className={`${LINK} ml-3`}>{payment.photo ? 'Change' : 'Change or add photo'}</button>}
      {payment.by && <span className="block">Written by {payment.by.name}, {niceDay(payment.by.on.slice(0, 10))}</span>}
      {payment.written && <span className="block">Receipt says {payment.written}</span>}
      {payment.again && <span className="block font-semibold text-amber-900 dark:text-amber-300">This receipt number is {payment.again}</span>}
    </span>
  );
}

/** The fees of one school: who has paid, class by class. */
export function WhoPaid({ schoolId = '', role, besidePapers = false, onPick, onOpened, onPapers }: { schoolId?: string; role: string; /** Opens another school. */ onPick?: (id: string) => void; /** Says which school is on the page. */ onOpened?: (id: string) => void; /** Opens the settlement and papers of this school. */ onPapers?: () => void; /** The billing documents are on the same page and share this list. */ besidePapers?: boolean }) {
  const mine = useRef(false);
  // An alert opens the school and the term it is about.
  const asked = useSearchParams();
  const urlSchool = schoolId || asked.get('school') || asked.get('schoolId') || '';
  const urlTerm = asked.get('term') ?? '';
  const [school, setSchool] = useState(urlSchool);
  const [term, setTerm] = useState(urlTerm);
  // The address leads only when it changes. After that, what is chosen on the page stays.
  const [address, setAddress] = useState({ urlSchool, urlTerm });
  if (address.urlSchool !== urlSchool || address.urlTerm !== urlTerm) {
    setAddress({ urlSchool, urlTerm });
    if (urlSchool && address.urlSchool !== urlSchool) setSchool(urlSchool);
    if (urlTerm && address.urlTerm !== urlTerm) setTerm(urlTerm);
  }
  const [schools, setSchools] = useState<Array<{ id: string; name: string }>>([]);
  const [data, setData] = useState<WhoPaidData | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [show, setShow] = useState<Show>('unpaid');
  const [find, setFind] = useState('');
  const [klass, setKlass] = useState('');
  const [grade, setGrade] = useState('');
  const [reach, setReach] = useState<'' | 'yes' | 'no'>('');
  const [whole, setWhole] = useState(false);
  const [open, setOpen] = useState<Opened>(null);
  const [marking, setMarking] = useState('');
  // A weekly notice opens the messages it is about, once.
  const wantsRemind = useRef(asked.get('remind') === 'whatsapp');
  useEffect(() => {
    if (!data || !wantsRemind.current) return;
    wantsRemind.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opens what the notice is about
    if (role === 'admin' || role === 'teacher') setOpen({ sheet: 'remind', start: 'whatsapp' });
  }, [data, role]);
  // A link beside the figures elsewhere opens the price here. It is taken off the address, so it can be pressed again.
  const wantsPrice = asked.get('open') === 'price';
  useEffect(() => {
    if (!data || !wantsPrice) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('open');
    window.history.replaceState(null, '', url.toString());
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opens what the link is about
    if (role === 'admin') setOpen({ sheet: 'price' });
  }, [data, role, wantsPrice]);
  const [undo, setUndo] = useState<{ says: string; back: () => Promise<unknown> } | null>(null);

  const load = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const { response, data: json } = await fetchActionJson<{ data: { schools: Array<{ id: string; name: string }>; page: WhoPaidData | null }; error?: string }>(`/api/finance/who-paid?${new URLSearchParams({ ...(school && { school }), ...(term && { term }) })}`);
      if (!response.ok || !json.data) throw new Error(json.error || 'The payments could not be opened. Please try again.');
      setSchools(json.data.schools); setData(json.data.page); if (json.data.page) onOpened?.(json.data.page.schoolId);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The payments could not be opened. Please try again.'); } finally { setBusy(false); }
  }, [school, term, onOpened]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the payments again when the school or term changes
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!besidePapers) return;
    // A name typed in the documents shows here once it is saved.
    const again = () => { if (!mine.current) void flushFinanceWorkspace().then(load); };
    window.addEventListener(LIST_CHANGED, again);
    return () => window.removeEventListener(LIST_CHANGED, again);
  }, [besidePapers, load]);

  const change: Change = useCallback(async (body) => {
    const { response, data: json } = await fetchActionJson<{ data?: any; error?: string }>('/api/finance/who-paid', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ school: data?.schoolId, term: data?.term.key, ...body }) });
    if (!response.ok) throw new Error(json.error || 'This was not saved. Please try again.');
    await load();
    if (besidePapers && data) void hydrateFinanceWorkspace(data.schoolId).then(() => { mine.current = true; announceListChange(); mine.current = false; }).catch(() => {});
    return json.data;
  }, [data, load, besidePapers]);
  const press = async (key: string, body: Record<string, unknown>, after?: (result: any) => { says: string; back: () => Promise<unknown> } | null) => {
    if (marking) return;
    setMarking(key); setError(''); setUndo(null);
    try { const result = await change(body); setUndo(after?.(result) ?? null); } catch (cause) { setError(cause instanceof Error ? cause.message : 'This was not saved. Please try again.'); } finally { setMarking(''); }
  };

  // A teacher starts with the classes they teach. Every number, the list and the paper follow what is chosen.
  const teaches = role === 'teacher' && !!data?.classes.some((c) => c.mine) && data.classes.some((c) => !c.mine), onlyMine = teaches && !whole;
  const scope = useMemo(() => (data ? narrow(data, { mine: onlyMine }) : null), [data, onlyMine]);
  const view = useMemo(() => (scope ? narrow(scope, { klass, grade }) : null), [scope, klass, grade]);
  const sums = useMemo(() => (view ? totals(view) : null), [view]);
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const classes = useMemo(() => (view?.classes ?? []).map((c) => ({ ...c, shown: c.people.filter((p) => inShow(show, p) && (!reach || (reach === 'yes') === !!(p.reach?.email || p.reach?.phone)) && words.every((w) => `${p.name} ${p.reach?.parent ?? ''} ${p.reach?.tel ? sayPhone(p.reach.tel).replaceAll(' ', '') : ''} ${p.payments.map((x) => `${x.receipt} ${x.written ?? ''}`).join(' ')}`.toLowerCase().includes(w))) })), [view, show, find, reach]); // eslint-disable-line react-hooks/exhaustive-deps
  const today = new Date().toISOString().slice(0, 10);

  if (!data || !scope || !view || !sums) return (
    <div className="rounded-2xl border border-border bg-card p-8 text-center">
      {error ? <><p role="alert" className="font-semibold text-foreground">{error}</p><button type="button" className={`${PLAIN_BUTTON} mt-3`} onClick={() => void load()}>Try again</button></>
        : <p role="status" className="font-semibold text-foreground">{busy ? 'Opening payments…' : 'There is no school here yet.'}</p>}
    </div>
  );

  const staff = role === 'admin' || role === 'teacher', fees = data.terms.how === 'school';
  const { bend } = data;
  const people = view.classes.flatMap((c) => c.people), owing = people.filter((p) => p.state === 'none' || p.state === 'part');
  const reachable = owing.filter((p) => owes(p) && (mayRemind(p.reach, 'email', today) || mayRemind(p.reach, 'whatsapp', today))), claims = people.filter(asksUs), payers = sums.learners - sums.free;
  const questions = view.notInClass.filter((n) => n.maybe && (!onlyMine || people.some((p) => p.id === n.maybe!.id))), loose = (klass || grade ? view : data).notInClass.filter((n) => !n.maybe);
  const narrowed = onlyMine || !!klass || !!grade, grades = gradeChoices(klass ? narrow(scope, { klass }) : scope);
  const chosen = [klass && shortClass(scope.classes.find((c) => (c.id ?? c.name) === klass)?.name ?? ''), grade && gradeWords(grade)].filter(Boolean).join(', ') || (onlyMine ? 'My classes' : '');
  const clear = () => { setKlass(''); setGrade(''); setUndo(null); };
  const giveGrade = async (list: Payer[], to?: string) => {
    setMarking(list[0].id); setError(''); setUndo(null);
    try {
      for (const p of list) {
        const { response, data: json } = await fetchActionJson<{ error?: string }>(`/api/classes/${p.classId}/enroll`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ updateStudent: { studentId: p.id, grade: to ?? p.newGrade } }) });
        if (!response.ok) throw new Error(json.error || `The class of ${p.name} was not saved.`);
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The class was not saved. Please try again.'); }
    await load(); setMarking('');
  };
  const moved = data.term.current ? people.filter((p) => p.newGrade && p.grade && p.classId) : [];
  const mark = (list: Payer[], paid: boolean) => press(list[0].id, { do: 'with-fees', learners: list.map((p) => p.id), paid }, () => ({ says: list.length === 1 ? `${list[0].name} is ${paid ? 'marked as paid' : 'no longer marked as paid'}.` : `${list.length} learners are ${paid ? 'marked as paid' : 'no longer marked as paid'}.`, back: () => change({ do: 'with-fees', learners: list.map((p) => p.id), paid: !paid }) }));
  const received = sums.received + sums.direct, order = { paid: 0, part: 1, free: 2, none: 3 };
  let turn = 0;

  const gradeCell = (p: Payer) => p.grade || !staff || !p.classId || !data.term.current ? <span className="rounded-lg bg-muted px-2 py-0.5 text-sm font-semibold">{p.grade ? extractParentGrade(p.grade) : 'No class given'}</span> : <GradeSelect name={p.name} value="" first={p.newGrade && (SINGLE_GRADES as readonly string[]).includes(p.newGrade) ? [p.newGrade] : []} disabled={!!marking} onChange={(g) => void giveGrade([p], g)} />;
  const sendTo = (p: Payer) => p.reach && owes(p) && (mayRemind(p.reach, 'email', today) || mayRemind(p.reach, 'whatsapp', today)) && <button type="button" onClick={() => setOpen({ sheet: 'remind', only: p.id })} className={`${LINK} mr-4`}>Send a message</button>;
  const quieten = (p: Payer) => p.reach && inShow('unpaid', p) && (p.reach.email || p.reach.phone) && <button type="button" disabled={!!marking} onClick={() => void press(p.id, { do: 'quiet', learner: p.id, on: !p.quiet })} className={LINK}>{p.quiet ? 'Start reminders again' : 'Stop reminders'}</button>;
  return (
    <div className="space-y-4" aria-busy={busy}>
      <section aria-label="Payments" className="overflow-hidden rounded-3xl border border-border bg-card text-foreground">
        <div className="space-y-5 p-5 sm:p-8">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {schools.length > 1 && !schoolId && <select aria-label="School" value={data.schoolId} disabled={busy} onChange={(e) => { if (onPick) return onPick(e.target.value); setSchool(e.target.value); setTerm(''); clear(); }} className={PICK_ONE}>{schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
            <select aria-label="Term" value={data.term.key} disabled={busy} onChange={(e) => { setTerm(e.target.value); clear(); }} className={PICK_ONE}>{data.choices.map((c) => <option key={c.key} value={c.key}>{c.label}{c.payments ? `: ${c.payments} paid` : ''}</option>)}</select>
            <div className="grid grid-cols-2 gap-2 sm:ml-auto sm:flex">
              {role === 'admin' && <button type="button" className={QUIET} onClick={() => setOpen({ sheet: 'price' })}>Price and sharing</button>}
              <button type="button" className={`inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 ${role === 'admin' ? '' : 'col-span-2'}`} onClick={() => setOpen({ sheet: 'print' })}>Print list</button>
            </div>
          </div>
          <div>
            {teaches && <div role="group" aria-label="Whose classes" className="mb-4 inline-grid grid-cols-2 gap-1 rounded-xl border border-border p-1">{([[false, 'My classes'], [true, 'Whole school']] as const).map(([key, name]) => <button key={name} type="button" aria-pressed={whole === key} onClick={() => { setWhole(key); clear(); }} className={`min-h-11 rounded-lg px-4 text-sm font-semibold ${whole === key ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted'}`}>{name}</button>)}</div>}
            <p className="break-words font-semibold text-muted-foreground">{[data.schoolName, data.term.label, chosen].filter(Boolean).join(', ')}</p>
            {!data.term.current && <p className="mt-1 font-semibold text-amber-900 dark:text-amber-300">This is an earlier term. <button type="button" className={LINK} onClick={() => { setTerm(''); clear(); }}>Go to this term</button></p>}
            <h2 className="mt-1 text-balance text-3xl font-bold leading-tight sm:text-5xl">{sums.paid} of {payers} have paid</h2>
          </div>
          <div role="group" aria-label="Learners to show" className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:gap-2">
            {([['unpaid', 'Not yet', owing.length, null], ['paid', 'Paid', sums.paid, STATE.paid], ['all', 'Everyone', sums.learners, 'currentColor']] as const).map(([key, name, n, colour]) => (
              <button
                key={key}
                type="button"
                aria-pressed={show === key}
                onClick={() => setShow(key)}
                className={`inline-flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-1.5 text-xs font-semibold sm:flex-row sm:gap-2 sm:px-3 sm:text-sm ${show === key ? 'border-primary bg-primary/10 text-foreground' : 'border-border hover:bg-muted'}`}
              >
                <span className="inline-flex items-center gap-1.5"><Figure small colour={colour} /><span className="text-sm sm:text-base font-bold tabular-nums">{n}</span></span>
                <span>{name}</span>
              </button>
            ))}
            {sums.part > 0 && <span className="col-span-3 inline-flex min-h-9 items-center gap-2 px-1 text-xs sm:text-sm font-semibold text-muted-foreground sm:col-span-1 sm:min-h-11 sm:px-2"><Figure small colour={STATE.part} />{sums.part} paid in part</span>}
          </div>
        </div>
        <ul className="divide-y divide-border border-t border-border">
          {scope.classes.map((c) => {
            const key = c.id ?? c.name;
            const cPaid = c.people.filter((p) => p.state === 'paid').length;
            const cPart = c.people.filter((p) => p.state === 'part').length;
            const cPayers = c.people.filter((p) => p.state !== 'free').length;
            return (
              <li key={key}>
                <button type="button" aria-pressed={klass === key} onClick={() => setKlass(klass === key ? '' : key)} className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3.5 text-left sm:grid-cols-[13rem_minmax(0,1fr)_6rem] sm:gap-x-5 sm:px-8 ${klass === key ? 'bg-muted' : 'hover:bg-muted'}`}>
                  <span className="min-w-0 break-words font-semibold">{shortClass(c.name)}{!onlyMine && c.teacher && <span className="block text-xs sm:text-sm font-normal text-muted-foreground">{c.mine ? 'My class' : c.teacher}</span>}</span>
                  <span className="text-right text-base sm:text-lg font-bold tabular-nums sm:order-3">{cPaid} of {cPayers}</span>
                  <span aria-hidden className="col-span-2 flex h-2.5 overflow-hidden rounded-full bg-muted sm:hidden">
                    <span style={{ width: `${cPayers ? (cPaid / cPayers) * 100 : 0}%` }} className="bg-[#3987E5]" />
                    <span style={{ width: `${cPayers ? (cPart / cPayers) * 100 : 0}%` }} className="bg-[#C98500]" />
                  </span>
                  <span className="hidden sm:order-2 sm:flex sm:flex-wrap sm:items-end sm:gap-x-1 sm:gap-y-1.5">{[...c.people].sort((a, b) => order[a.state] - order[b.state]).map((p) => <Figure key={p.id} colour={STATE[p.state]} turn={turn++} />)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="border-t border-border p-5 sm:p-8">
          {!bend && data.terms.fee <= 0 && !Object.keys(data.terms.classPrices).length ? (
            <p className="text-lg font-bold">{role === 'admin' ? 'Set the price for this school, so the money can be worked out.' : 'The Rillcod office has not set the price for this school yet.'}</p>
          ) : (
            <div className={narrowed ? '' : 'grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]'}>
              <div>
                {!narrowed && bend ? <>
                  <p className="text-muted-foreground">Invoice to the school{bend.seats ? ` for ${bend.seats} learners` : ''}</p>
                  <p className="text-3xl font-bold tabular-nums">{naira(bend.due)}</p>
                  <p className="mt-1 text-muted-foreground">{[bend.got > 0 && `${naira(bend.got)} received for this term`, bend.fromOther > 0 && `${naira(bend.fromOther)} came from another term`].filter(Boolean).join(', ') || 'Nothing received yet'}</p>
                  {bend.left < 1 && bend.seats != null && people.length > bend.seats && <p className="mt-2 font-semibold text-amber-900 dark:text-amber-300">The invoice was for {bend.seats} learners, but {people.length} are here. Correct the invoice, or write who paid, so the right children are marked.</p>}
                </> : <><p className="text-muted-foreground">Received</p>
                <p className="text-3xl font-bold tabular-nums">{naira(received)}</p></>}
                {narrowed && received > 0 && sums.toCome > 0 && <p className="mt-1 text-muted-foreground">{naira(sums.toCome)} still to come</p>}
                {!narrowed && !bend && sums.received > 0 && <>
                  <div aria-hidden className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full"><span style={{ flexGrow: sums.rillcod }} className="bg-[#3987E5]" /><span style={{ flexGrow: sums.school }} className="bg-slate-400 dark:bg-slate-500" /></div>
                  <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
                    <div><dt className="flex items-center gap-2 text-sm text-muted-foreground"><span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#3987E5]" />Rillcod, {data.terms.pct}%</dt><dd className="text-lg font-bold tabular-nums">{naira(sums.rillcod)}</dd></div>
                    <div><dt className="flex items-center gap-2 text-sm text-muted-foreground"><span aria-hidden className="h-2.5 w-2.5 rounded-full bg-slate-400 dark:bg-slate-500" />School</dt><dd className="text-lg font-bold tabular-nums">{naira(sums.school)}</dd></div>
                    <div><dt className="text-sm text-muted-foreground">Still to come</dt><dd className="text-lg font-bold tabular-nums">{naira(sums.toCome)}</dd></div>
                  </dl>
                  {onPapers && <button type="button" onClick={onPapers} className="mt-1 min-h-11 text-sm font-semibold text-primary underline underline-offset-4 hover:no-underline">See the settlement for all terms</button>}
                </>}
                {!bend && sums.received <= 0 && sums.toCome > 0 && <p className="mt-1 text-muted-foreground">{naira(sums.toCome)} still to come</p>}
              </div>
              {!narrowed && <div className="rounded-2xl bg-muted p-4 sm:p-5">
                <p className="text-muted-foreground">Rillcod&apos;s money still with the school</p>
                <p className="text-3xl font-bold tabular-nums text-foreground">{naira(sums.withSchool)}</p>
                {!bend && <p className="mt-1 text-sm text-muted-foreground">{naira(sums.sent)} already with Rillcod</p>}
                {sums.extra > 0 && <p className="mt-1 font-semibold text-foreground">{naira(sums.extra)} {bend ? 'more than this term needed' : 'of it belongs to the school'}</p>}
                {staff && <button type="button" className={`${PLAIN_BUTTON} mt-3 w-full sm:w-auto`} onClick={() => setOpen({ sheet: 'handed' })}>Write money the school paid</button>}
              </div>}
            </div>
          )}
          {role === 'admin' && data.termsFrom !== 'saved' && data.terms.fee > 0 && <button type="button" onClick={() => setOpen({ sheet: 'price' })} className="mt-4 min-h-11 text-left font-semibold text-amber-900 dark:text-amber-300">Please check {naira(data.terms.fee)} and {data.terms.pct}%, then save them.</button>}
        </div>
      </section>

      {staff && owing.length > 0 && (
        <button type="button" onClick={() => setOpen({ sheet: 'remind' })} className="flex w-full items-center justify-between gap-4 rounded-2xl border border-border bg-card p-4 text-left hover:border-primary sm:p-5">
          <span className="min-w-0"><span className="block text-lg font-bold text-foreground">Remind families gently</span><span className="block text-muted-foreground">{data.auto ? 'Reminders go every week. ' : ''}{reachable.length ? `We can write to ${reachable.length} of ${owing.length}.` : 'We have no email or number we can write to today.'}</span></span>
          <span aria-hidden className={`${MAIN_BUTTON} shrink-0`}>Open</span>
        </button>
      )}

      {error && <p role="alert" className="rounded-2xl border border-border bg-card p-4 font-semibold text-foreground">{error}</p>}
      {undo && <p role="status" className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-2 font-semibold text-foreground"><span>{undo.says}</span><button type="button" className={PLAIN_BUTTON} onClick={() => { const { back } = undo; setUndo(null); void back().catch((e) => setError(e.message)); }}>Undo</button></p>}

      {staff && claims.length > 0 && (
        <section className="rounded-2xl border border-primary bg-card p-4 sm:p-5">
          <h3 className="text-lg font-bold text-foreground">{claims.length === 1 ? 'A family says it has paid' : `${claims.length} families say they have paid`}</h3>
          <ul className="mt-2 divide-y divide-border">
            {claims.map((p) => { const claim = p.claim!; return (
              <li key={claim.uid} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
                {claim.photo && <a href={receiptPhotoUrl(claim.photo)} target="_blank" rel="noreferrer" className="shrink-0"><img src={receiptPhotoUrl(claim.photo)} alt={`Receipt for ${p.name}`} className="h-28 w-28 rounded-xl border border-border object-cover" /></a>}
                <div className="min-w-0 flex-1"><p className="break-words font-semibold text-foreground">{p.name}</p><p className="text-sm text-muted-foreground">{[claim.amount > 0 ? naira(claim.amount) : 'Only a photo came', claim.date && niceDay(claim.date), claim.receipt && `receipt ${claim.receipt}`, !claim.photo && 'no photo'].filter(Boolean).join(', ')}</p></div>
                <span className="grid shrink-0 grid-cols-2 gap-2">{!claimIsFull(claim) ? <button type="button" className={MAIN_BUTTON} onClick={() => setOpen({ sheet: 'pay', learner: p })}>Fill it in</button> : <button type="button" className={MAIN_BUTTON} disabled={!!marking} onClick={() => void press(claim.uid, { do: 'approve', uid: claim.uid }, () => ({ says: `${p.name} is marked as paid.`, back: () => change({ do: 'remove', uid: claim.uid }) }))}>{marking === claim.uid ? 'Saving…' : 'Approve'}</button>}<button type="button" className={PLAIN_BUTTON} disabled={!!marking} onClick={() => void press(claim.uid, { do: 'not-paid', uid: claim.uid }, () => ({ says: `${p.name}'s family will be asked for a clearer photo.`, back: () => change({ do: 'ask-again', uid: claim.uid }) }))}>Not paid</button></span>
              </li>
            ); })}
          </ul>
        </section>
      )}

      {staff && questions.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h3 className="font-bold text-foreground">Is this the same learner?</h3>
          <ul className="mt-2 divide-y divide-border">
            {questions.map((q) => (
              <li key={q.uid} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0"><span className="block break-words font-semibold text-foreground">{q.name} and {q.maybe!.name}</span><PaymentLine payment={q.payment} /></span>
                <span className="grid shrink-0 grid-cols-2 gap-2"><button type="button" className={MAIN_BUTTON} disabled={!!marking} onClick={() => void press(q.uid, { do: 'same', uid: q.uid, learner: q.maybe!.id })}>Yes, same</button><button type="button" className={PLAIN_BUTTON} disabled={!!marking} onClick={() => void press(q.uid, { do: 'apart', uid: q.uid, learner: q.maybe!.id })}>No</button></span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:flex lg:gap-3">
          <input type="search" aria-label="Find a learner, receipt or phone" placeholder="Find a learner, receipt or phone" value={find} onChange={(e) => setFind(e.target.value)} className={`${FIELD} sm:col-span-2 lg:flex-1`} />
          {scope.classes.length > 1 && <select aria-label="Rillcod class" value={klass} onChange={(e) => { setKlass(e.target.value); setGrade(''); }} className={`${FIELD} lg:w-60`}><option value="">All Rillcod classes</option>{scope.classes.map((c) => <option key={c.id ?? c.name} value={c.id ?? c.name}>{shortClass(c.name)}</option>)}</select>}
          {grades.length > 1 && <select aria-label="Class in school" value={grade} onChange={(e) => setGrade(e.target.value)} className={`${FIELD} lg:w-52`}><option value="">JSS 1, JSS 2, all</option>{grades.map((g) => <option key={g.value} value={g.value}>{g.name}</option>)}</select>}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-foreground">
          <p className="text-sm text-muted-foreground"><b className="tabular-nums text-foreground">{classes.reduce((n, c) => n + c.shown.length, 0)}</b> {show === 'unpaid' ? 'not yet paid' : show === 'paid' ? 'paid' : 'learners'}{chosen && `, ${chosen}`}</p>
          {staff && <select aria-label="Parents we can reach" value={reach} onChange={(e) => setReach(e.target.value as typeof reach)} className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground sm:w-auto sm:text-sm"><option value="">All parents</option><option value="yes">Has a number or email</option><option value="no">No number or email yet</option></select>}
          {(klass || grade || find || reach) && <button type="button" className={LINK} onClick={() => { clear(); setFind(''); setReach(''); }}>Clear</button>}
          <button type="button" className={LINK} onClick={() => setOpen({ sheet: 'print' })}>Print this list</button>
          {classes.some((c) => c.shown.length) && <button type="button" className={LINK} onClick={() => saveExcel(data, classes.map((c) => ({ ...c, people: c.shown })), [chosen, show === 'paid' ? 'paid' : show === 'unpaid' ? 'not yet paid' : ''].filter(Boolean).join(' '), staff)}>Save as Excel</button>}
        </div>
        {staff && moved.length > 0 && <div className="mt-3 flex flex-col gap-3 rounded-2xl border border-border bg-muted p-4 sm:flex-row sm:items-center sm:justify-between"><p className="text-foreground"><b>{moved.length === 1 ? '1 receipt shows a newer class.' : `${moved.length} receipts show a newer class.`}</b> {moved.slice(0, 3).map((p) => `${p.name} is now in ${p.newGrade}`).join(', ')}{moved.length > 3 ? ' and others' : ''}.</p><button type="button" className={`${MAIN_BUTTON} shrink-0`} disabled={!!marking} onClick={() => void giveGrade(moved)}>{marking ? 'Saving…' : moved.length === 1 ? 'Use it' : 'Use them'}</button></div>}
        {!classes.some((c) => c.shown.length) && <p className="py-10 text-center text-foreground">{find ? 'Nobody matches that.' : reach === 'no' && people.length ? 'Every parent here has a number or email.' : reach === 'yes' && people.length ? 'No parent here has a number or email yet.' : !people.length ? narrowed ? 'No learners here.' : view.waiting.length ? 'Nobody is checked for this term yet. Their names are below.' : `No learners were in a class in ${data.term.label}.` : show === 'unpaid' ? 'Everyone here has paid.' : 'No payments yet.'}</p>}
        {show === 'paid' && !fees && classes.some((c) => c.shown.length) && <PaidTable classes={classes.map((c) => ({ ...c, people: c.shown }))} staff={staff} onOpen={(learner, payment) => setOpen({ sheet: 'pay', learner, payment })} />}
        {show === 'unpaid' && staff && !fees && classes.some((c) => c.shown.length) && <UnpaidTable classes={classes.map((c) => ({ ...c, people: c.shown }))} grade={gradeCell} act={(p) => <><button type="button" className={LINK} onClick={() => setOpen({ sheet: 'pay', learner: p })}>Add receipt</button>{sendTo(p)}{quieten(p)}</>} />}
        {(show === 'all' || fees || !staff && show === 'unpaid') && classes.filter((c) => c.shown.length).map((c) => {
          const left = c.people.filter((p) => p.state === 'none');
          return (
            <div key={c.id ?? c.name} className="mt-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                <h3 className="font-bold text-foreground">{shortClass(c.name)} <span className="font-normal text-muted-foreground">{c.people.filter((p) => p.state === 'paid').length} of {c.people.length} paid</span></h3>
                {fees && data.mayRecord && show !== 'paid' && left.length > 1 && <button type="button" className={PLAIN_BUTTON} disabled={!!marking} onClick={() => void mark(left, true)}>All {left.length} have paid</button>}
              </div>
              <ul className="divide-y divide-border">
                {c.shown.map((p) => (
                  <li key={p.id} className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <span className="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-full bg-muted"><Figure small colour={STATE[p.state]} /></span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-semibold text-foreground"><span className="min-w-0 break-words">{p.name}</span>{gradeCell(p)}</p>
                        {p.payments.map((x, i) => <PaymentLine key={x.uid ?? i} payment={x} onOpen={staff ? () => setOpen({ sheet: 'pay', learner: p, payment: x }) : undefined} />)}
                        {!p.payments.length && <p className="text-sm text-muted-foreground">{p.bySchool ? 'Paid by the school' : p.state === 'free' ? 'Does not pay' : lastReminded(p.reach) ? `No payment yet, reminded ${niceDay(lastReminded(p.reach)!)}` : 'No payment yet'}{p.reach && !p.reach.email && !p.reach.phone && c.id && p.state !== 'free' && !p.bySchool && <Link href={classParentsHref(c.id)} className={`${LINK} ml-3`}>Add parent&apos;s number</Link>}</p>}
                        {p.reach?.tel && <p className="flex flex-wrap items-center gap-x-4 text-sm text-muted-foreground"><a href={`tel:+${p.reach.tel}`} className={`${LINK} tabular-nums`} aria-label={`Call ${p.reach.parent ?? 'the parent'} of ${p.name}`}>{sayPhone(p.reach.tel)}</a>{p.reach.parent && <span>{p.reach.parent}</span>}</p>}
                        <div className="flex flex-wrap items-center gap-x-2">
                          {sendTo(p)}
                          {quieten(p)}
                        </div>
                        {p.state === 'part' && <p className="text-sm font-semibold text-amber-900 dark:text-amber-300">{naira(p.fee - p.payments.reduce((n, x) => n + (x.amount ?? 0), 0))} left</p>}
                      </div>
                    </div>
                    {data.mayRecord && p.state !== 'free' && !p.bySchool && (fees && (p.state === 'none' || p.payments.some((x) => x.withFees))
                      ? <button type="button" aria-pressed={p.state !== 'none'} aria-label={`${p.name} has paid`} disabled={!!marking} onClick={() => void mark([p], p.state === 'none')} className={`${p.state === 'none' ? PLAIN_BUTTON : MAIN_BUTTON} w-full sm:w-auto shrink-0`}>{marking === p.id ? 'Saving…' : p.state === 'none' ? 'Mark paid' : 'Paid ✓'}</button>
                      : staff && p.state !== 'paid' && <button type="button" className={`${PLAIN_BUTTON} w-full sm:w-auto shrink-0`} onClick={() => setOpen({ sheet: 'pay', learner: p })}>Add receipt</button>)}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      {data.river && data.river.bends.length > 0 && !narrowed && <RiverCard river={data.river} now={data.term.key} onTerm={(key) => { setTerm(key); clear(); }} />}

      {view.waiting.length > 0 && (
        <details className="rounded-2xl border border-border bg-card p-4 sm:p-5" open={!people.length}>
          <summary className="min-h-11 cursor-pointer py-2 font-bold text-foreground">{view.waiting.length} from last session, not checked for this term</summary>
          <p className="text-muted-foreground">They are not counted and get no message. Open the class and say who is back. If one pays, they are counted by themselves.</p>
          {[...new Map(view.waiting.map((p) => [p.classId ?? p.className, p])).values()].map((first) => { const list = view.waiting.filter((p) => (p.classId ?? p.className) === (first.classId ?? first.className)); return (
            <div key={first.classId ?? first.className} className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2"><h3 className="font-bold text-foreground">{shortClass(first.className) || 'No class yet'} <span className="font-normal text-muted-foreground">{list.length}</span></h3>{staff && first.classId && <Link href={`/dashboard/classes/${first.classId}?operation=roster`} className={PLAIN_BUTTON}>Say who is back</Link>}</div>
              <ul className="divide-y divide-border">{list.map((p) => <li key={p.id} className="flex min-h-12 items-center justify-between gap-3 py-1.5"><span className="min-w-0 break-words text-foreground">{p.name} <span className="text-sm text-muted-foreground">{p.grade}</span></span>{staff && !fees && <button type="button" className={`${LINK} shrink-0`} onClick={() => setOpen({ sheet: 'pay', learner: p })}>Add receipt</button>}</li>)}</ul>
            </div>
          ); })}
        </details>
      )}

      {loose.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h3 className="font-bold text-foreground">{loose.length} {loose.length === 1 ? 'payer is' : 'payers are'} not on a class list</h3>
          <ul className="mt-2 divide-y divide-border">
            {loose.map((n) => (
              <li key={n.uid} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <div className="min-w-0"><p className="break-words font-semibold text-foreground">{n.name} <span className="font-normal text-muted-foreground">{n.classLabel}</span></p><PaymentLine payment={n.payment} /></div>
                {staff && <button type="button" className={`${PLAIN_BUTTON} w-full sm:w-auto shrink-0`} onClick={() => setOpen({ sheet: 'pay', learner: null, loose: n })}>Choose learner</button>}
              </li>
            ))}
          </ul>
          {staff && <Link href="/dashboard/classes" className={`${PLAIN_BUTTON} mt-3`}>Add them to a class</Link>}
        </section>
      )}

      {open?.sheet === 'pay' && <PaymentSheet data={data} {...open} change={change} onClose={() => setOpen(null)} onRemoved={(row) => setUndo({ says: 'The payment is removed.', back: () => change({ do: 'put-back', row }) })} />}
      {open?.sheet === 'price' && <PriceSheet data={data} change={change} onClose={() => setOpen(null)} />}
      {open?.sheet === 'print' && <PrintSheet data={view} role={role} about={chosen} start={show === 'all' ? 'all' : show} whole={!narrowed} onClose={() => setOpen(null)} />}
      {open?.sheet === 'handed' && <HandedSheet data={data} role={role} change={change} onClose={() => setOpen(null)} />}
      {open?.sheet === 'remind' && <RemindSheet data={view} only={open.only} start={open.start} change={change} onDone={load} onClose={() => setOpen(null)} />}
    </div>
  );
}
