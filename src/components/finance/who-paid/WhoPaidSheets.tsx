'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ReceiptPick } from '@/components/finance/who-paid/ReceiptPick';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import { fetchActionJson } from '@/lib/async-timeout';
import { compressStudentImage } from '@/lib/files/compress-student-image';
import { hasPayments, WHO_WORDS, whoPaidHtml, type PaperChoice } from '@/lib/finance/print-who-paid';
import { receiptPhotoUrl } from '@/lib/finance/receipt-photo';
import { allPayers, gradeChoices, gradeWords, mayRemind, narrow, MOST_REMINDERS, owes, reminderWords, sayPhone, REMIND_GAP, sayTo, share, totals, type HowPaid, type NotInClass, type Payer, type Payment, type WhoPaidData } from '@/lib/finance/who-paid';
import { riverWords } from '@/lib/finance/school-river';
import { ScaledIframePreview } from '@/components/finance/ops/ScaledIframePreview';
import { printHtml } from '@/lib/print/print-document';
import { shortClass } from '@/lib/timetable/class-times';

export const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`;
export const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground sm:text-sm';
export type Change = (body: Record<string, unknown>) => Promise<any>;

const Label = ({ name, children }: { name: string; children: ReactNode }) => <label className="block"><span className="mb-1 block text-sm font-semibold text-foreground">{name}</span>{children}</label>;
const today = () => new Date().toISOString().slice(0, 10);
const said = (cause: unknown) => (cause instanceof Error ? cause.message : 'This was not saved. Please try again.');
const number = (v: string) => Math.max(0, parseFloat(v.replace(/[^\d.]/g, '')) || 0);
const Problem = ({ text }: { text: string }) => (text ? <p role="alert" className="rounded-xl bg-muted p-3 text-sm font-semibold text-foreground">{text}</p> : null);

const asDataUrl = (file: File) => new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.onerror = () => fail(new Error('This photo could not be read.')); r.readAsDataURL(file); });

/** One payment: take a photo of the receipt, check what was read, save. */
export function PaymentSheet({ data, learner, loose, payment, change, onClose, onRemoved }: { data: WhoPaidData; learner: Payer | null; loose?: NotInClass; payment?: Payment; change: Change; onClose: () => void; onRemoved: (row: unknown) => void }) {
  const claim = payment || loose ? undefined : learner?.claim && !learner.claim.no ? learner.claim : undefined;
  const from = payment ?? loose?.payment ?? (claim && { uid: claim.uid, receipt: claim.receipt, date: claim.date || claim.on.slice(0, 10), amount: claim.amount || null, photo: claim.photo });
  const [who, setWho] = useState(learner?.id ?? '');
  const [receipt, setReceipt] = useState(from?.receipt ?? '');
  const [date, setDate] = useState(from ? from.date : data.term.current ? today() : '');
  const [amount, setAmount] = useState(String(from?.amount ?? (learner ? Math.max(0, learner.fee - learner.payments.reduce((n, p) => n + (p.amount ?? 0), 0)) || '' : '')));
  const [photo, setPhoto] = useState(from?.photo ?? null);
  const [seen, setSeen] = useState('');
  const [doing, setDoing] = useState('');
  const [problem, setProblem] = useState('');
  const people = useMemo(() => allPayers(data), [data]);

  const snap = async (file: File | undefined) => {
    if (!file || doing) return;
    setProblem(''); setDoing('Saving the photo…');
    try {
      const small = await compressStudentImage(file, { maxDimension: 1600, targetBytes: 320 * 1024 });
      const picture = await asDataUrl(small);
      setSeen(picture);
      const form = new FormData();
      form.set('school', data.schoolId); form.set('file', small);
      const kept = await fetch('/api/finance/who-paid/photo', { method: 'POST', body: form });
      const json = await kept.json().catch(() => ({}));
      if (!kept.ok) throw new Error(json.error || 'The photo was not saved. Please try again.');
      setPhoto(json.data.key);
      await read(picture);
    } catch (cause) { setProblem(said(cause)); } finally { setDoing(''); }
  };
  const read = async (picture: string) => {
      setDoing('Reading the receipt…');
      const [year, term] = data.term.key.split('-');
      const read = await fetch('/api/ai/finance-extract', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: [{ name: 'Receipt', text: '', imageDataUrl: picture }], schoolName: data.schoolName, defaultAcademicYear: year, defaultTerm: term }) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const row = read?.rows?.[0] ?? read?.data?.rows?.[0];
      if (row?.receipt_no) setReceipt(String(row.receipt_no));
      if (Number(row?.amount) > 0) setAmount(String(row.amount));
      if (/^\d{4}-\d{2}-\d{2}$/.test(row?.payment_date ?? '')) setDate(row.payment_date);
      if (!row) setProblem('The photo is saved, but the writing could not be read. Please type the details.');
      setDoing('');
  };
  // The parent sent only a photo: read it at once, so the teacher just checks and saves.
  const readOnce = useRef(false);
  useEffect(() => {
    if (readOnce.current || !claim?.photo || (claim.amount && claim.receipt)) return;
    readOnce.current = true;
    void fetch(receiptPhotoUrl(claim.photo)).then((r) => { if (!r.ok) throw new Error('The photo did not open. Please try again.'); return r.blob(); }).then((b) => asDataUrl(new File([b], 'receipt', { type: b.type }))).then(read).catch((cause) => { setProblem(said(cause)); setDoing(''); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the window opens
  }, []);
  const save = async () => {
    setProblem(''); setDoing('Saving…');
    try { await change({ do: 'paid', learner: who, uid: from?.uid ?? '', receipt, date, amount: number(amount), photo }); onClose(); } catch (cause) { setProblem(said(cause)); setDoing(''); }
  };
  const remove = async () => {
    setProblem(''); setDoing('Removing…');
    try { const { row } = await change({ do: 'remove', uid: from!.uid }); if (row) onRemoved(row); onClose(); } catch (cause) { setProblem(said(cause)); setDoing(''); }
  };
  return (
    <Sheet title={learner?.name ?? loose?.name ?? 'Payment'} note={`${data.term.label}`} onClose={onClose} foot={<><button type="button" className={`${MAIN_BUTTON} flex-1`} disabled={!!doing || !who || !number(amount) || (!receipt.trim() && !photo)} onClick={() => void save()}>{doing || 'Save payment'}</button>{from?.uid && !claim && !from.uid.startsWith('doc-') && <button type="button" className={PLAIN_BUTTON} disabled={!!doing} onClick={() => void remove()}>Remove</button>}</>}>
      <div className="space-y-4">
        {!learner && <Label name="Learner"><select value={who} onChange={(e) => setWho(e.target.value)} className={FIELD}><option value="">Choose the learner</option>{data.classes.map((c) => <optgroup key={c.id ?? c.name} label={shortClass(c.name)}>{c.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}</select></Label>}
        {claim && <p className="text-muted-foreground">The parent sent this. Check the details with the photo, then save. The learner then shows as paid.</p>}
        <ReceiptPick picture={seen || (photo ? receiptPhotoUrl(photo) : '')} status={doing} disabled={!!doing} onPick={(file) => void snap(file)} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Label name="Receipt number"><input value={receipt} onChange={(e) => setReceipt(e.target.value)} className={FIELD} /></Label>
          <Label name="Amount (₦)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={FIELD} /></Label>
        </div>
        <Label name="Date paid"><input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} className={FIELD} /></Label>
        <Problem text={problem} />
        {!people.length && <p className="text-sm text-muted-foreground">This school has no learners in this term.</p>}
      </div>
    </Sheet>
  );
}

const FROM: Partial<Record<WhoPaidData['termsFrom'], string>> = { settlement: 'Taken from the settlement papers. Check it, then save.', invoice: 'Taken from the last invoice. Check it, then save.', agreed: 'Taken from the signed agreement. Check it, then save.', usual: 'This is the usual share. Check it, then save.' };

/** The price of the school and how the money is shared. A class or one learner can have its own price. */
export function PriceSheet({ data, change, onClose }: { data: WhoPaidData; change: Change; onClose: () => void }) {
  const { terms } = data;
  const [how, setHow] = useState<HowPaid>(terms.how);
  const [fee, setFee] = useState(String(terms.fee || ''));
  const [keep, setKeep] = useState(String(terms.keep || ''));
  const [pct, setPct] = useState(String(terms.pct));
  const [online, setOnline] = useState(terms.online);
  const [classPrices, setClassPrices] = useState<Record<string, string>>(terms.classPrices);
  const [people, setPeople] = useState<Record<string, string>>(Object.fromEntries(Object.entries(terms.people).map(([k, v]) => [k, String(v)])));
  const [doing, setDoing] = useState(false);
  const [problem, setProblem] = useState('');
  const everyone = data.classes.flatMap((c) => c.people);
  const grades = [...new Set([...Object.keys(terms.classPrices), ...everyone.map((p) => p.grade ?? '').filter(Boolean)])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const one = share([number(fee)], { ...terms, fee: number(fee), keep: number(keep), pct: number(pct) });
  const save = async () => {
    setDoing(true); setProblem('');
    try { await change({ do: 'price', how, fee: number(fee), keep: number(keep), pct: number(pct), online, classPrices, people }); onClose(); } catch (cause) { setProblem(said(cause)); setDoing(false); }
  };
  return (
    <Sheet title="Price and sharing" note={data.schoolName} onClose={onClose} foot={<button type="button" className={`${MAIN_BUTTON} flex-1`} disabled={doing || !number(fee) || number(pct) > 100} onClick={() => void save()}>{doing ? 'Saving…' : 'Save'}</button>}>
      <div className="space-y-4">
        {FROM[data.termsFrom] && <p className="rounded-xl bg-muted p-3 text-sm font-semibold text-foreground">{FROM[data.termsFrom]}</p>}
        <Label name="How families pay"><select value={how} onChange={(e) => setHow(e.target.value as HowPaid)} className={FIELD}><option value="receipt">They pay and get a receipt</option><option value="school">Our fee is inside the school fees</option></select></Label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Label name="Price a term (₦)"><input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} className={FIELD} /></Label>
          <Label name="Rillcod's share (%)"><input inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} className={FIELD} /></Label>
        </div>
        <Label name="Kept for school facilities, each learner (₦)"><input inputMode="decimal" value={keep} placeholder="0" onChange={(e) => setKeep(e.target.value)} className={FIELD} /></Label>
        {number(fee) > 0 && <p className="text-sm font-semibold text-foreground">From each {naira(number(fee))}: {naira(one.rillcod)} to Rillcod, {naira(one.school)} to the school.</p>}
        <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 rounded-xl border border-border px-3 text-sm font-semibold text-foreground">Families can also pay online<input type="checkbox" role="switch" checked={online} onChange={(e) => setOnline(e.target.checked)} className="h-6 w-6 shrink-0 accent-primary" /></label>
        {grades.length > 0 && <details className="rounded-xl border border-border px-3"><summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-foreground">Different price for a class</summary><div className="grid grid-cols-2 gap-3 pb-3">{grades.map((g) => <Label key={g} name={g}><input inputMode="decimal" value={classPrices[g] ?? ''} placeholder={fee} onChange={(e) => setClassPrices((v) => ({ ...v, [g]: e.target.value.replace(/[^\d.]/g, '') }))} className={FIELD} /></Label>)}</div></details>}
        <details open={Object.keys(people).length > 0} className="rounded-xl border border-border px-3"><summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-foreground">Different price for one learner</summary>
          <div className="space-y-3 pb-3">
            {Object.keys(people).map((id) => <div key={id} className="flex items-end gap-2"><div className="flex-1"><Label name={everyone.find((p) => p.id === id)?.name ?? 'Learner from another term'}><input inputMode="decimal" value={people[id]} onChange={(e) => setPeople((v) => ({ ...v, [id]: e.target.value.replace(/[^\d.]/g, '') }))} className={FIELD} /></Label></div><button type="button" className={PLAIN_BUTTON} onClick={() => setPeople((v) => { const next = { ...v }; delete next[id]; return next; })}>Remove</button></div>)}
            <select aria-label="Add a learner" value="" onChange={(e) => setPeople((v) => ({ ...v, [e.target.value]: '0' }))} className={FIELD}><option value="">Add a learner</option>{everyone.filter((p) => !(p.id in people)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <p className="text-sm text-muted-foreground">0 means the learner does not pay.</p>
          </div>
        </details>
        <Problem text={problem} />
      </div>
    </Sheet>
  );
}

export function PrintSheet({ data: every, role, about, start, whole: wholeSchool, onClose }: { /** Only what is chosen on the page. */ data: WhoPaidData; role: string; /** The class or grade chosen, in words. */ about: string; start: PaperChoice['who']; /** The whole school, so the money can be shared. */ whole: boolean; onClose: () => void }) {
  const [grade, setGrade] = useState('');
  const data = useMemo(() => (grade ? narrow(every, { grade }) : every), [every, grade]), whole = wholeSchool && !grade, grades = useMemo(() => gradeChoices(every), [every]);
  const [choice, setChoice] = useState<PaperChoice>({ who: start, classes: null, amounts: true, sharing: wholeSchool && role !== 'teacher', sign: wholeSchool, about, note: '', phones: role !== 'school' && start === 'paid' });
  const keys = data.classes.map((c) => c.id ?? c.name);
  const flip = (key: string) => setChoice((v) => { const now = v.classes ?? keys, next = now.includes(key) ? now.filter((k) => k !== key) : [...now, key]; return { ...v, classes: next.length === keys.length ? null : next }; });
  const Tick = ({ on, name, onChange }: { on: boolean; name: string; onChange: () => void }) => <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-foreground"><input type="checkbox" checked={on} onChange={onChange} className="h-5 w-5 accent-primary" />{name}</label>;
  const some = hasPayments(data, choice.who), status = choice.status ?? some, receipts = choice.receipts ?? some;
  const paper = useMemo(() => whoPaidHtml(data, { ...choice, sharing: choice.sharing && whole, about: [about, grade && gradeWords(grade)].filter(Boolean).join(', ') }, { logo: `${window.location.origin}/logo.png`, date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) }), [data, choice, whole, about, grade]);
  const print = () => printHtml(paper);
  return (
    <Sheet title="Print list" note={[data.schoolName, data.term.label, about, grade && gradeWords(grade)].filter(Boolean).join(', ')} onClose={onClose} foot={<button type="button" className={`${MAIN_BUTTON} flex-1`} disabled={choice.classes?.length === 0} onClick={print}>Print or save as PDF</button>}>
      <div className="space-y-4">
        <Label name="Who to list"><select value={choice.who} onChange={(e) => setChoice((v) => ({ ...v, who: e.target.value as PaperChoice['who'] }))} className={FIELD}>{Object.entries(WHO_WORDS).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></Label>
        {grades.length > 1 && <Label name="Class in school"><select value={grade} onChange={(e) => { const to = e.target.value; setGrade(to); setChoice((v) => ({ ...v, classes: null, oneList: !!to })); }} className={FIELD}><option value="">Every class</option>{grades.map((g) => <option key={g.value} value={g.value}>{g.name}</option>)}</select></Label>}
        {keys.length > 1 && <fieldset><legend className="text-sm font-semibold text-foreground">Rillcod classes</legend>{data.classes.map((c) => { const key = c.id ?? c.name; return <Tick key={key} on={!choice.classes || choice.classes.includes(key)} name={shortClass(c.name)} onChange={() => flip(key)} />; })}</fieldset>}
        <fieldset><legend className="text-sm font-semibold text-foreground">Show</legend>
          <Tick on={!!choice.oneList} name="One list, in order of class" onChange={() => setChoice((v) => ({ ...v, oneList: !v.oneList }))} />
          <Tick on={status} name="Status (paid, part, not yet)" onChange={() => setChoice((v) => ({ ...v, status: !status }))} />
          <Tick on={receipts} name="Receipt and date" onChange={() => setChoice((v) => ({ ...v, receipts: !receipts }))} />
          <Tick on={choice.amounts} name={choice.who === 'unpaid' ? 'How much each one has to pay' : 'How much each one paid'} onChange={() => setChoice((v) => ({ ...v, amounts: !v.amounts }))} />
          {data.classes.some((c) => c.people.some((p) => p.reach?.tel)) && <Tick on={!!choice.phones} name="Parents' phone numbers" onChange={() => setChoice((v) => ({ ...v, phones: !v.phones }))} />}
          {whole && !choice.classes && <Tick on={choice.sharing} name="How the money is shared" onChange={() => setChoice((v) => ({ ...v, sharing: !v.sharing }))} />}
          <Tick on={choice.sign} name="Places to sign" onChange={() => setChoice((v) => ({ ...v, sign: !v.sign }))} />
        </fieldset>
        <Label name="A note at the end (if you want)"><textarea rows={2} value={choice.note} onChange={(e) => setChoice((v) => ({ ...v, note: e.target.value }))} className={`${FIELD} py-2`} /></Label>
        <div><h3 className="mb-2 text-sm font-semibold text-foreground">How it will print</h3><ScaledIframePreview html={paper} label="Payment list" minHeight={420} /></div>
      </div>
    </Sheet>
  );
}

/** What the school has sent to Rillcod for this term, and what it is still holding. */
export function HandedSheet({ data, role, change, onClose }: { data: WhoPaidData; role: string; change: Change; onClose: () => void }) {
  const sums = totals(data);
  const [amount, setAmount] = useState(String(sums.withSchool || ''));
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [doing, setDoing] = useState(false);
  const [problem, setProblem] = useState('');
  const run = async (body: Record<string, unknown>, after?: () => void) => { setDoing(true); setProblem(''); try { await change(body); after?.(); } catch (cause) { setProblem(said(cause)); } finally { setDoing(false); } };
  return (
    <Sheet title="Money the school paid" note={`${data.schoolName}, ${data.term.label}`} onClose={onClose} foot={<button type="button" className={`${MAIN_BUTTON} flex-1`} disabled={doing || !number(amount) || !date} onClick={() => void run({ do: 'handed', amount: number(amount), date, note }, () => { setAmount(''); setNote(''); })}>{doing ? 'Saving…' : 'Save'}</button>}>
      <div className="space-y-4">
        {data.river && <p className="text-muted-foreground">{riverWords(data.river.balance, naira)} If this payment is more than the term needs, the rest pays the next invoice by itself.</p>}
        {(data.bend?.invoices.length ?? 0) > 0 && <p className="text-muted-foreground">Write it here or on the invoice, not in both places.</p>}
        <p className="text-lg font-bold text-foreground">{sums.withSchool ? `${naira(sums.withSchool)} is still with the school` : sums.extra ? `Rillcod has ${naira(sums.extra)} of the school's money` : 'Nothing is waiting with the school'}</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Label name="Amount (₦)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={FIELD} /></Label><Label name="Date"><input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} className={FIELD} /></Label></div>
        <Label name="Bank or reference (if you want)"><input value={note} onChange={(e) => setNote(e.target.value)} className={FIELD} /></Label>
        <Problem text={problem} />
        {(data.sent.list.length > 0 || data.sent.invoices > 0 || sums.online > 0) && <ul className="divide-y divide-border">
          {sums.online > 0 && <li className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm text-foreground"><span>Paid online by families</span><b className="tabular-nums">{naira(sums.online)}</b></li>}
          {data.sent.invoices > 0 && <li className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm text-foreground"><span>Paid on invoices</span><b className="tabular-nums">{naira(data.sent.invoices)}</b></li>}
          {data.sent.list.map((h) => <li key={h.uid} className="flex items-center justify-between gap-3 py-2 text-sm text-foreground"><span className="min-w-0"><b className="block tabular-nums">{naira(h.amount)}</b>{[new Date(`${h.date}T00:00:00`).toLocaleDateString('en-GB'), h.note, h.by && `written by ${h.by.name}`].filter(Boolean).join(', ')}</span>{role === 'admin' && <button type="button" className={PLAIN_BUTTON} disabled={doing} onClick={() => void run({ do: 'handed-remove', uid: h.uid })}>Remove</button>}</li>)}
        </ul>}
      </div>
    </Sheet>
  );
}

/** A soft reminder to families with no payment written down. */
export function RemindSheet({ data, only, start = '', change, onDone, onClose }: { data: WhoPaidData; /** Write to one family. */ only?: string; start?: 'whatsapp' | ''; change: Change; onDone: () => Promise<void>; onClose: () => void }) {
  const [words, setWords] = useState(() => data.auto?.words ?? reminderWords({ how: data.terms.how, term: data.term.label, school: data.schoolName }));
  const [off, setOff] = useState<Set<string>>(new Set());
  const [by, setBy] = useState<'email' | 'whatsapp' | ''>(start);
  const [link, setLink] = useState(data.auto?.link !== false);
  const [editing, setEditing] = useState(false);
  const [doing, setDoing] = useState('');
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');
  const owing = data.classes.flatMap((c) => c.people).filter((p) => owes(p) && (!only || p.id === only));
  const ready = owing.filter((p) => mayRemind(p.reach, 'email', today()) || mayRemind(p.reach, 'whatsapp', today()));
  const mail = ready.filter((p) => mayRemind(p.reach, 'email', today())), chat = ready.filter((p) => mayRemind(p.reach, 'whatsapp', today()));
  const late = owing.filter((p) => p.reach && (p.reach.email || p.reach.phone) && !ready.includes(p)).length;
  const silent = owing.filter((p) => !p.reach?.email && !p.reach?.phone).length;
  const chosen = mail.filter((p) => !off.has(p.id));
  const way = by && (by === 'email' ? mail : chat).length ? by : mail.length ? 'email' : 'whatsapp';
  const [next] = chat;
  const first = (way === 'email' ? mail : chat)[0], sample = first?.name ?? 'your child';
  const read = first ? sayTo(words, first) : words;
  const button = data.terms.online ? 'Pay or send your receipt' : 'Send your receipt';
  const post = async (body: Record<string, unknown>) => {
    const { response, data: json } = await fetchActionJson<{ data?: any; error?: string }>('/api/finance/who-paid/remind', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ school: data.schoolId, term: data.term.key, words, link, ...body }) }, 'This is taking long. Please look again in a minute before you send again.', 90_000);
    if (!response.ok) throw new Error(json.error || 'The message was not sent. Please try again.');
    return json.data;
  };
  const email = async () => {
    setDoing('email'); setProblem('');
    try { const r = await post({ by: 'email', learners: chosen.map((p) => p.id) }); setDone(`${r.sent} email${r.sent === 1 ? '' : 's'} sent.${r.failed.length ? ` Not sent: ${r.failed.join(', ')}.` : ''}`); await onDone(); } catch (cause) { setProblem(said(cause)); } finally { setDoing(''); }
  };
  const weekly = async (on: boolean) => {
    setDoing('weekly'); setProblem('');
    try { await change({ do: 'weekly', on, words, link }); } catch (cause) { setProblem(said(cause)); } finally { setDoing(''); }
  };
  const whatsapp = async (id: string) => {
    // Opened at once: a phone blocks a window that opens after waiting.
    const win = window.open('', '_blank');
    setDoing(id); setProblem('');
    try { const r = await post({ by: 'whatsapp', learners: [id] }); if (win) win.location.href = r.link; else window.location.href = r.link; await onDone(); } catch (cause) { win?.close(); setProblem(said(cause)); } finally { setDoing(''); }
  };
  return (
    <Sheet title={only ? `Write to ${owing[0]?.name ?? 'this'}'s family` : 'Remind families'} note={`${data.schoolName}, ${data.term.label}`} onClose={onClose} foot={way === 'whatsapp' ? next && <button type="button" className={`${MAIN_BUTTON} flex-1`} disabled={!!doing || words.trim().length < 20} onClick={() => void whatsapp(next.id)}>{doing ? 'Opening…' : only ? 'Open WhatsApp' : `Open WhatsApp for ${next.name}`}</button> : mail.length > 0 && <button type="button" className={`${MAIN_BUTTON} flex-1`} disabled={!!doing || !chosen.length || words.trim().length < 20} onClick={() => void email()}>{doing === 'email' ? 'Sending…' : `Send ${chosen.length} email${chosen.length === 1 ? '' : 's'}`}</button>}>
      <div className="space-y-5">
        {done && <p role="status" className="rounded-xl bg-primary/10 p-4 font-semibold text-foreground">{done}</p>}
        <Problem text={problem} />
        {ready.length > 0 && <>
          <div role="group" aria-label="How to write" className="grid grid-cols-2 gap-2">
            {([['email', 'Email', mail.length], ['whatsapp', 'WhatsApp', chat.length]] as const).map(([key, name, n]) => (
              <button key={key} type="button" aria-pressed={way === key} disabled={!n} onClick={() => setBy(key)} className={`flex min-h-16 flex-col items-start justify-center rounded-2xl border-2 px-4 text-left disabled:opacity-60 ${way === key ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted'}`}>
                <span className="font-bold text-foreground">{name}</span><span className="text-sm text-muted-foreground">{n} famil{n === 1 ? 'y' : 'ies'}</span>
              </button>
            ))}
          </div>
          <div>
            <div className="flex items-center justify-between gap-3"><h3 className="font-bold text-foreground">What they will read</h3><button type="button" onClick={() => setEditing((v) => !v)} className="min-h-11 text-sm font-semibold text-primary">{editing ? 'Done' : 'Change the words'}</button></div>
            {editing ? <><textarea aria-label="Message" rows={8} value={words} onChange={(e) => setWords(e.target.value)} className={`${FIELD} py-2 leading-relaxed`} /><p className="mt-1 text-sm text-muted-foreground">Leave {'{child}'}, {'{class}'} and {'{fee}'} as they are. They turn into each child&apos;s name, their class, and what is paid.</p></>
              : way === 'email' ? (
                <div className="overflow-hidden rounded-2xl border border-border">
                  <div className="flex items-center gap-3 border-b border-border bg-muted px-4 py-3 text-foreground"><img src="/logo.png" alt="" className="h-9 w-auto rounded bg-white p-0.5" /><span className="min-w-0"><span className="block font-bold">Rillcod Technologies</span><span className="block break-words text-sm text-muted-foreground">{sample}: {data.term.label} class fee</span></span></div>
                  <p className="whitespace-pre-line bg-card p-4 leading-relaxed text-foreground">{read}</p>
                  {link && <p className="bg-card px-4 pb-4"><span className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 font-semibold text-primary-foreground">{button}</span></p>}
                </div>
              ) : <div className="rounded-2xl bg-[#E5DDD3] dark:bg-[#0B141A] p-4"><p className="whitespace-pre-line rounded-2xl rounded-tr-sm bg-[#D9FDD3] p-3 leading-relaxed text-slate-900 dark:bg-[#005C4B] dark:text-slate-50">{read}{link ? `\n\n${button} here: rillcod.com/fee/…` : ''}{'\n\n'}Rillcod Technologies</p></div>}
          </div>
          <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 rounded-2xl border border-border p-4"><span><span className="block font-bold text-foreground">Add their own page</span><span className="block text-sm text-muted-foreground">{data.terms.online ? 'They can pay online or send a receipt photo. No password.' : 'They can send a receipt photo. No password.'}</span></span><input type="checkbox" role="switch" checked={link} onChange={(e) => setLink(e.target.checked)} className="h-6 w-6 shrink-0 accent-primary" /></label>
          {!only && <div>
            <h3 className="font-bold text-foreground">{way === 'email' ? 'Send to' : `${chat.length} to send, one after another`}</h3>
            <ul className="divide-y divide-border">
              {way === 'email' ? mail.map((p) => <li key={p.id}><label className="flex min-h-12 items-center gap-3 text-foreground"><input type="checkbox" checked={!off.has(p.id)} onChange={() => setOff((v) => { const next = new Set(v); if (next.has(p.id)) next.delete(p.id); else next.add(p.id); return next; })} className="h-5 w-5 shrink-0 accent-primary" /><span className="min-w-0 break-words font-semibold">{p.name}<span className="block text-sm font-normal text-muted-foreground">{[p.grade, shortClass(p.className)].filter(Boolean).join(', ')}</span></span></label></li>)
                : chat.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-foreground"><span className="min-w-0 break-words font-semibold">{p.name}<span className="block text-sm font-normal text-muted-foreground">{[p.grade, p.reach?.parent, p.reach?.tel && sayPhone(p.reach.tel)].filter(Boolean).join(', ')}</span></span><button type="button" className={PLAIN_BUTTON} disabled={!!doing || words.trim().length < 20} onClick={() => void whatsapp(p.id)}>{doing === p.id ? 'Opening…' : 'Open'}</button></li>)}
            </ul>
          </div>}
        </>}
        {!only && owing.some((p) => p.reach?.email || p.reach?.phone) && <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 rounded-2xl border border-border p-4"><span><span className="block font-bold text-foreground">Remind them every week by itself</span><span className="block text-sm text-muted-foreground">Emails go in the morning. For families with only WhatsApp, the teacher gets one notice a week with the messages ready to send. It stops when they pay, or after {MOST_REMINDERS} messages.</span></span><input type="checkbox" role="switch" checked={!!data.auto} disabled={!!doing || words.trim().length < 20} onChange={(e) => void weekly(e.target.checked)} className="h-6 w-6 shrink-0 accent-primary" /></label>}
        {!ready.length && <p className="py-6 text-center text-lg font-bold text-foreground">Nobody can be reminded today.</p>}
        {(late > 0 || silent > 0) && <p className="text-sm text-muted-foreground">{[late > 0 && `${late} reminded in the last ${REMIND_GAP} days.`, silent > 0 && `${silent} with no email or number yet.`].filter(Boolean).join(' ')}</p>}
      </div>
    </Sheet>
  );
}
