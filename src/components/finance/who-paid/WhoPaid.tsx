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
import { asksUs, lastReminded, mayRemind, owes, sayPhone, totals, type NotInClass, type Payer, type Payment, type WhoPaidData } from '@/lib/finance/who-paid';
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
type Opened = { sheet: 'pay'; learner: Payer | null; loose?: NotInClass; payment?: Payment } | { sheet: 'remind'; only?: string } | { sheet: 'price' | 'print' | 'handed' } | null;

const inShow = (show: Show, p: Payer) => show === 'all' || (show === 'paid' ? p.state === 'paid' : p.state === 'none' || p.state === 'part');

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

/** Who has paid, class by class. The same page in the Finance Centre, Accountability and for a school. */
export function WhoPaid({ schoolId = '', role, besidePapers = false }: { schoolId?: string; role: string; /** The billing documents are on the same page and share this list. */ besidePapers?: boolean }) {
  const mine = useRef(false);
  // An alert opens the school and the term it is about.
  const asked = useSearchParams();
  const [school, setSchool] = useState(schoolId || asked.get('school') || '');
  const [term, setTerm] = useState(asked.get('term') ?? '');
  const [schools, setSchools] = useState<Array<{ id: string; name: string }>>([]);
  const [data, setData] = useState<WhoPaidData | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [show, setShow] = useState<Show>('unpaid');
  const [find, setFind] = useState('');
  const [klass, setKlass] = useState('');
  const [open, setOpen] = useState<Opened>(null);
  const [marking, setMarking] = useState('');
  const [undo, setUndo] = useState<{ says: string; back: () => Promise<unknown> } | null>(null);

  const load = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const { response, data: json } = await fetchActionJson<{ data: { schools: Array<{ id: string; name: string }>; page: WhoPaidData | null }; error?: string }>(`/api/finance/who-paid?${new URLSearchParams({ ...(school && { school }), ...(term && { term }) })}`);
      if (!response.ok || !json.data) throw new Error(json.error || 'The payments could not be opened. Please try again.');
      setSchools(json.data.schools); setData(json.data.page);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The payments could not be opened. Please try again.'); } finally { setBusy(false); }
  }, [school, term]);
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

  const sums = useMemo(() => (data ? totals(data) : null), [data]);
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const classes = useMemo(() => (data?.classes ?? []).filter((c) => !klass || (c.id ?? c.name) === klass).map((c) => ({ ...c, shown: c.people.filter((p) => inShow(show, p) && words.every((w) => `${p.name} ${p.reach?.parent ?? ''} ${p.reach?.tel ? sayPhone(p.reach.tel).replaceAll(' ', '') : ''} ${p.payments.map((x) => `${x.receipt} ${x.written ?? ''}`).join(' ')}`.toLowerCase().includes(w))) })), [data, klass, show, find]); // eslint-disable-line react-hooks/exhaustive-deps
  const today = new Date().toISOString().slice(0, 10);

  if (!data || !sums) return (
    <div className="rounded-2xl border border-border bg-card p-8 text-center">
      {error ? <><p role="alert" className="font-semibold text-foreground">{error}</p><button type="button" className={`${PLAIN_BUTTON} mt-3`} onClick={() => void load()}>Try again</button></>
        : <p role="status" className="font-semibold text-foreground">{busy ? 'Opening payments…' : 'There is no school here yet.'}</p>}
    </div>
  );

  const staff = role === 'admin' || role === 'teacher', fees = data.terms.how === 'school';
  const people = data.classes.flatMap((c) => c.people), owing = people.filter((p) => p.state === 'none' || p.state === 'part');
  const reachable = owing.filter((p) => owes(p) && (mayRemind(p.reach, 'email', today) || mayRemind(p.reach, 'whatsapp', today))), claims = people.filter(asksUs), payers = sums.learners - sums.free;
  const questions = data.notInClass.filter((n) => n.maybe), loose = data.notInClass.filter((n) => !n.maybe);
  const mark = (list: Payer[], paid: boolean) => press(list[0].id, { do: 'with-fees', learners: list.map((p) => p.id), paid }, () => ({ says: list.length === 1 ? `${list[0].name} is ${paid ? 'marked as paid' : 'no longer marked as paid'}.` : `${list.length} learners are ${paid ? 'marked as paid' : 'no longer marked as paid'}.`, back: () => change({ do: 'with-fees', learners: list.map((p) => p.id), paid: !paid }) }));
  const received = sums.received + sums.direct, order = { paid: 0, part: 1, free: 2, none: 3 };
  let turn = 0;

  return (
    <div className="space-y-4" aria-busy={busy}>
      <section aria-label="Payments" className="overflow-hidden rounded-3xl border border-border bg-card text-foreground">
        <div className="space-y-5 p-5 sm:p-8">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {schools.length > 1 && !schoolId && <select aria-label="School" value={data.schoolId} disabled={busy} onChange={(e) => { setSchool(e.target.value); setTerm(''); setKlass(''); setUndo(null); }} className={PICK_ONE}>{schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
            <select aria-label="Term" value={data.term.key} disabled={busy} onChange={(e) => { setTerm(e.target.value); setKlass(''); setUndo(null); }} className={PICK_ONE}>{data.choices.map((c) => <option key={c.key} value={c.key}>{c.label}{c.payments ? `: ${c.payments} paid` : ''}</option>)}</select>
            <div className="grid grid-cols-2 gap-2 sm:ml-auto sm:flex">
              {role === 'admin' && <button type="button" className={QUIET} onClick={() => setOpen({ sheet: 'price' })}>Price and sharing</button>}
              <button type="button" className={`inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 ${role === 'admin' ? '' : 'col-span-2'}`} onClick={() => setOpen({ sheet: 'print' })}>Print list</button>
            </div>
          </div>
          <div>
            <p className="break-words font-semibold text-muted-foreground">{data.schoolName}</p>
            <h2 className="mt-1 text-balance text-3xl font-bold leading-tight sm:text-5xl">{sums.paid} of {payers} have paid</h2>
          </div>
          <div role="group" aria-label="Learners to show" className="flex flex-wrap gap-2">
            {([['unpaid', 'Not yet', owing.length, null], ['paid', 'Paid', sums.paid, STATE.paid], ['all', 'Everyone', sums.learners, 'currentColor']] as const).map(([key, name, n, colour]) => <button key={key} type="button" aria-pressed={show === key} onClick={() => setShow(key)} className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-semibold ${show === key ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted'}`}><Figure small colour={colour} /><span className="text-base font-bold tabular-nums">{n}</span>{name}</button>)}
            {sums.part > 0 && <span className="inline-flex min-h-11 items-center gap-2 px-2 text-sm font-semibold text-muted-foreground"><Figure small colour={STATE.part} />{sums.part} paid in part</span>}
          </div>
        </div>
        <ul className="divide-y divide-border border-t border-border">
          {data.classes.map((c) => { const key = c.id ?? c.name; return (
            <li key={key}>
              <button type="button" aria-pressed={klass === key} onClick={() => setKlass(klass === key ? '' : key)} className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2 px-5 py-3.5 text-left sm:grid-cols-[13rem_minmax(0,1fr)_6rem] sm:px-8 ${klass === key ? 'bg-muted' : 'hover:bg-muted'}`}>
                <span className="min-w-0 break-words font-semibold">{shortClass(c.name)}</span>
                <span className="text-right text-lg font-bold tabular-nums sm:order-3">{c.people.filter((p) => p.state === 'paid').length} of {c.people.filter((p) => p.state !== 'free').length}</span>
                <span className="col-span-2 flex flex-wrap items-end gap-x-1 gap-y-1.5 sm:order-2 sm:col-span-1">{[...c.people].sort((a, b) => order[a.state] - order[b.state]).map((p) => <Figure key={p.id} colour={STATE[p.state]} turn={turn++} />)}</span>
              </button>
            </li>
          ); })}
        </ul>
        <div className="border-t border-border p-5 sm:p-8">
          {data.terms.fee <= 0 && !Object.keys(data.terms.classPrices).length ? (
            <p className="text-lg font-bold">{role === 'admin' ? 'Set the price for this school, so the money can be worked out.' : 'The Rillcod office has not set the price for this school yet.'}</p>
          ) : (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <div>
                <p className="text-muted-foreground">Received</p>
                <p className="text-3xl font-bold tabular-nums">{naira(received)}</p>
                {sums.received > 0 && <>
                  <div aria-hidden className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full"><span style={{ flexGrow: sums.rillcod }} className="bg-[#3987E5]" /><span style={{ flexGrow: sums.school }} className="bg-slate-400 dark:bg-slate-500" /></div>
                  <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
                    <div><dt className="flex items-center gap-2 text-sm text-muted-foreground"><span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#3987E5]" />Rillcod, {data.terms.pct}%</dt><dd className="text-lg font-bold tabular-nums">{naira(sums.rillcod)}</dd></div>
                    <div><dt className="flex items-center gap-2 text-sm text-muted-foreground"><span aria-hidden className="h-2.5 w-2.5 rounded-full bg-slate-400 dark:bg-slate-500" />School</dt><dd className="text-lg font-bold tabular-nums">{naira(sums.school)}</dd></div>
                    <div><dt className="text-sm text-muted-foreground">Still to come</dt><dd className="text-lg font-bold tabular-nums">{naira(sums.toCome)}</dd></div>
                  </dl>
                </>}
                {sums.received <= 0 && sums.toCome > 0 && <p className="mt-1 text-muted-foreground">{naira(sums.toCome)} still to come</p>}
              </div>
              <div className="rounded-2xl bg-muted p-4 sm:p-5">
                <p className="text-muted-foreground">Rillcod&apos;s money still with the school</p>
                <p className="text-3xl font-bold tabular-nums text-foreground">{naira(sums.withSchool)}</p>
                <p className="mt-1 text-sm text-muted-foreground">{naira(sums.sent)} already with Rillcod</p>
                {sums.extra > 0 && <p className="mt-1 font-semibold text-foreground">{naira(sums.extra)} of it belongs to the school</p>}
                {staff && <button type="button" className={`${PLAIN_BUTTON} mt-3 w-full sm:w-auto`} onClick={() => setOpen({ sheet: 'handed' })}>Write what the school sent</button>}
              </div>
            </div>
          )}
          {role === 'admin' && data.termsFrom !== 'saved' && data.terms.fee > 0 && <button type="button" onClick={() => setOpen({ sheet: 'price' })} className="mt-4 min-h-11 text-left font-semibold text-amber-900 dark:text-amber-300">Please check {naira(data.terms.fee)} and {data.terms.pct}%, then save them.</button>}
        </div>
      </section>

      {staff && owing.length > 0 && (
        <button type="button" onClick={() => setOpen({ sheet: 'remind' })} className="flex w-full items-center justify-between gap-4 rounded-2xl border border-border bg-card p-4 text-left hover:border-primary sm:p-5">
          <span className="min-w-0"><span className="block text-lg font-bold text-foreground">Remind families gently</span><span className="block text-muted-foreground">{data.auto ? 'Emails go every week by themselves. ' : ''}{reachable.length ? `We can write to ${reachable.length} of ${owing.length}.` : 'We have no email or number we can write to today.'}</span></span>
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
                <div className="min-w-0 flex-1"><p className="break-words font-semibold text-foreground">{p.name}</p><p className="text-sm text-muted-foreground">{[naira(claim.amount), niceDay(claim.date), claim.receipt && `receipt ${claim.receipt}`, !claim.photo && 'no photo'].filter(Boolean).join(', ')}</p></div>
                <span className="grid shrink-0 grid-cols-2 gap-2"><button type="button" className={MAIN_BUTTON} disabled={!!marking} onClick={() => void press(claim.uid, { do: 'approve', uid: claim.uid }, () => ({ says: `${p.name} is marked as paid.`, back: () => change({ do: 'remove', uid: claim.uid }) }))}>{marking === claim.uid ? 'Saving…' : 'Approve'}</button><button type="button" className={PLAIN_BUTTON} disabled={!!marking} onClick={() => void press(claim.uid, { do: 'not-paid', uid: claim.uid }, () => ({ says: `${p.name}'s family will be asked for a clearer photo.`, back: () => change({ do: 'ask-again', uid: claim.uid }) }))}>Not paid</button></span>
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
        <div className="flex flex-col gap-3 lg:flex-row">
          <input type="search" aria-label="Find a learner, receipt or phone" placeholder="Find a learner, receipt or phone" value={find} onChange={(e) => setFind(e.target.value)} className={`${FIELD} lg:flex-1`} />
          {data.classes.length > 1 && <select aria-label="Class" value={klass} onChange={(e) => setKlass(e.target.value)} className={`${FIELD} lg:w-60`}><option value="">All classes</option>{data.classes.map((c) => <option key={c.id ?? c.name} value={c.id ?? c.name}>{shortClass(c.name)}</option>)}</select>}
        </div>
        {!classes.some((c) => c.shown.length) && <p className="py-10 text-center text-foreground">{find ? 'Nobody matches that.' : !people.length ? `No learners were in a class in ${data.term.label}.` : show === 'unpaid' ? 'Everyone here has paid.' : 'No payments yet.'}</p>}
        {classes.filter((c) => c.shown.length).map((c) => {
          const left = c.people.filter((p) => p.state === 'none');
          return (
            <div key={c.id ?? c.name} className="mt-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                <h3 className="font-bold text-foreground">{shortClass(c.name)} <span className="font-normal text-muted-foreground">{c.people.filter((p) => p.state === 'paid').length} of {c.people.length} paid</span></h3>
                {fees && data.mayRecord && show !== 'paid' && left.length > 1 && <button type="button" className={PLAIN_BUTTON} disabled={!!marking} onClick={() => void mark(left, true)}>All {left.length} have paid</button>}
              </div>
              <ul className="divide-y divide-border">
                {c.shown.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 py-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-muted"><Figure small colour={STATE[p.state]} /></span>
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-semibold text-foreground">{p.name}</p>
                      {p.payments.map((x, i) => <PaymentLine key={x.uid ?? i} payment={x} onOpen={staff ? () => setOpen({ sheet: 'pay', learner: p, payment: x }) : undefined} />)}
                      {!p.payments.length && <p className="text-sm text-muted-foreground">{p.state === 'free' ? 'Does not pay' : [p.grade, lastReminded(p.reach) ? `Reminded ${niceDay(lastReminded(p.reach)!)}` : ''].filter(Boolean).join(', ') || 'No payment yet'}{p.reach && !p.reach.email && !p.reach.phone && c.id && p.state !== 'free' && <Link href={classParentsHref(c.id)} className={`${LINK} ml-3`}>Add parent&apos;s number</Link>}</p>}
                      {p.reach?.tel && <p className="flex flex-wrap items-center gap-x-4 text-sm text-muted-foreground"><a href={`tel:+${p.reach.tel}`} className={`${LINK} tabular-nums`} aria-label={`Call ${p.reach.parent ?? 'the parent'} of ${p.name}`}>{sayPhone(p.reach.tel)}</a>{p.reach.parent && <span>{p.reach.parent}</span>}</p>}
                      {p.reach && owes(p) && (mayRemind(p.reach, 'email', today) || mayRemind(p.reach, 'whatsapp', today)) && <button type="button" onClick={() => setOpen({ sheet: 'remind', only: p.id })} className={`${LINK} mr-4`}>Send a message</button>}
                      {p.reach && inShow('unpaid', p) && (p.reach.email || p.reach.phone) && <button type="button" disabled={!!marking} onClick={() => void press(p.id, { do: 'quiet', learner: p.id, on: !p.quiet })} className={LINK}>{p.quiet ? 'Start reminders again' : 'Stop reminders'}</button>}
                      {p.state === 'part' && <p className="text-sm font-semibold text-amber-900 dark:text-amber-300">{naira(p.fee - p.payments.reduce((n, x) => n + (x.amount ?? 0), 0))} left</p>}
                    </div>
                    {data.mayRecord && p.state !== 'free' && (fees && (p.state === 'none' || p.payments.some((x) => x.withFees))
                      ? <button type="button" aria-pressed={p.state !== 'none'} aria-label={`${p.name} has paid`} disabled={!!marking} onClick={() => void mark([p], p.state === 'none')} className={`${p.state === 'none' ? PLAIN_BUTTON : MAIN_BUTTON} shrink-0`}>{marking === p.id ? 'Saving…' : p.state === 'none' ? 'Mark paid' : 'Paid ✓'}</button>
                      : staff && p.state !== 'paid' && <button type="button" className={`${PLAIN_BUTTON} shrink-0`} onClick={() => setOpen({ sheet: 'pay', learner: p })}>Add receipt</button>)}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      {loose.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h3 className="font-bold text-foreground">{loose.length} {loose.length === 1 ? 'payer is' : 'payers are'} not on a class list</h3>
          <ul className="mt-2 divide-y divide-border">
            {loose.map((n) => (
              <li key={n.uid} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0"><p className="break-words font-semibold text-foreground">{n.name} <span className="font-normal text-muted-foreground">{n.classLabel}</span></p><PaymentLine payment={n.payment} /></div>
                {staff && <button type="button" className={`${PLAIN_BUTTON} shrink-0`} onClick={() => setOpen({ sheet: 'pay', learner: null, loose: n })}>Choose learner</button>}
              </li>
            ))}
          </ul>
          {staff && <Link href="/dashboard/classes" className={`${PLAIN_BUTTON} mt-3`}>Add them to a class</Link>}
        </section>
      )}

      {open?.sheet === 'pay' && <PaymentSheet data={data} {...open} change={change} onClose={() => setOpen(null)} onRemoved={(row) => setUndo({ says: 'The payment is removed.', back: () => change({ do: 'put-back', row }) })} />}
      {open?.sheet === 'price' && <PriceSheet data={data} change={change} onClose={() => setOpen(null)} />}
      {open?.sheet === 'print' && <PrintSheet data={data} role={role} onClose={() => setOpen(null)} />}
      {open?.sheet === 'handed' && <HandedSheet data={data} role={role} change={change} onClose={() => setOpen(null)} />}
      {open?.sheet === 'remind' && <RemindSheet data={data} only={open.only} change={change} onDone={load} onClose={() => setOpen(null)} />}
    </div>
  );
}
