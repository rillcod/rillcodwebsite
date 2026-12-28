'use client';

import { useCallback, useEffect, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { ReceiptPick } from '@/components/finance/who-paid/ReceiptPick';
import { brandContact } from '@/config/brand';
import { fetchActionJson } from '@/lib/async-timeout';
import { compressStudentImage } from '@/lib/files/compress-student-image';

type Fee = { child: string; school: string; term: string; fee: number; paid: number; left: number; state: 'paid' | 'part' | 'none' | 'free'; online: boolean; withFees: boolean; claim: { on: string; no: boolean } | null };
const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`;
const FIELD = 'min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground';
const number = (v: string) => Math.max(0, parseFloat(v.replace(/[^\d.]/g, '')) || 0);
const said = (cause: unknown) => (cause instanceof Error ? cause.message : 'Please try again.');

/** One family's page for one term: pay online, or send the receipt for the teacher to check. No password. */
export function FamilyFeePage({ token }: { token: string }) {
  const url = `/api/fee/${encodeURIComponent(token)}`;
  const [fee, setFee] = useState<Fee | null>(null);
  const [problem, setProblem] = useState('');
  const [doing, setDoing] = useState('');
  const [amount, setAmount] = useState('');
  const [sending, setSending] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [seen, setSeen] = useState('');
  const [paid, setPaid] = useState('');
  const [date, setDate] = useState('');
  const [receipt, setReceipt] = useState('');

  const load = useCallback(async () => {
    setProblem('');
    try {
      const back = new URLSearchParams(window.location.search), reference = back.get('reference') ?? back.get('trxref');
      const { response, data } = await fetchActionJson<{ data?: Fee; error?: string }>(`${url}${reference ? `?${new URLSearchParams({ reference })}` : ''}`, { cache: 'no-store' }, 'This is taking long. Please try again.', 45_000);
      if (!response.ok || !data.data) throw new Error(data.error || 'The page could not be opened. Please try again.');
      setFee(data.data); setAmount(String(data.data.left || '')); setPaid(String(data.data.left || ''));
    } catch (cause) { setProblem(said(cause)); }
  }, [url]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- opens the family's page
  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => { if (seen) URL.revokeObjectURL(seen); }, [seen]);

  const pay = async () => {
    setDoing('pay'); setProblem('');
    try {
      const { response, data } = await fetchActionJson<{ data?: { go: string }; error?: string }>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ do: 'pay', amount: number(amount) }) }, 'This is taking long. Please try again.', 45_000);
      if (!response.ok || !data.data) throw new Error(data.error || 'Online payment did not open. Please try again.');
      window.location.assign(data.data.go);
    } catch (cause) { setProblem(said(cause)); setDoing(''); }
  };
  const send = async () => {
    setDoing('send'); setProblem('');
    try {
      const form = new FormData();
      if (file) form.set('file', await compressStudentImage(file, { maxDimension: 1600, targetBytes: 320 * 1024 }));
      form.set('amount', String(number(paid))); form.set('date', date); form.set('receipt', receipt);
      const { response, data } = await fetchActionJson<{ data?: Fee; error?: string }>(url, { method: 'POST', body: form }, 'This is taking long. Please check your internet and try again.', 60_000);
      if (!response.ok || !data.data) throw new Error(data.error || 'This was not sent. Please try again.');
      setFee(data.data); setSending(false);
    } catch (cause) { setProblem(said(cause)); } finally { setDoing(''); }
  };
  const waiting = fee?.claim && !fee.claim.no, clear = fee?.state === 'paid' || fee?.state === 'free';

  return (
    <main className="mx-auto min-h-dvh max-w-lg bg-background px-4 py-8 text-foreground">
      <div className="flex items-center gap-3"><img src="/logo.png" alt="" className="h-11 w-auto rounded-lg bg-white p-1" /><p className="font-bold">Rillcod Technologies</p></div>
      {!fee ? (
        <div className="mt-10 rounded-2xl border border-border bg-card p-6 text-center">
          {problem ? <><p role="alert" className="font-semibold">{problem}</p><button type="button" className={`${PLAIN_BUTTON} mt-4`} onClick={() => void load()}>Try again</button></> : <p role="status" className="font-semibold">Opening…</p>}
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          <section className="rounded-3xl border border-border bg-card p-5 sm:p-6">
            <p className="text-muted-foreground">{fee.school}</p>
            <h1 className="mt-1 break-words text-3xl font-bold leading-tight">{fee.child}</h1>
            <p className="mt-1 text-lg font-semibold">Class fee, {fee.term}</p>
            {clear ? <p role="status" className="mt-5 text-2xl font-bold text-emerald-800 dark:text-emerald-300">Paid. Thank you.</p>
              : fee.fee > 0 && <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-3"><div><dt className="text-muted-foreground">{fee.paid ? 'Left to pay' : 'To pay'}</dt><dd className="text-3xl font-bold tabular-nums">{naira(fee.left)}</dd></div>{fee.paid > 0 && <div><dt className="text-muted-foreground">Paid</dt><dd className="text-3xl font-bold tabular-nums">{naira(fee.paid)}</dd></div>}</dl>}
          </section>
          {problem && <p role="alert" className="rounded-2xl border border-border bg-card p-4 font-semibold">{problem}</p>}
          {!clear && waiting && !sending && <p role="status" className="rounded-2xl border border-border bg-card p-5 font-semibold">We have what you sent. The teacher will check it, then this page will say Paid.</p>}
          {!clear && fee.claim?.no && !sending && <p role="status" className="rounded-2xl border border-border bg-card p-5 font-semibold">The teacher could not match what you sent. Please send a clearer photo, or call us.</p>}
          {!clear && fee.online && !waiting && !sending && (
            <section className="space-y-4 rounded-2xl border border-border bg-card p-5">
              <h2 className="text-xl font-bold">Pay online</h2>
              <label className="block"><span className="mb-1 block font-semibold">Amount (₦)</span><input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} className={FIELD} /></label>
              <button type="button" className={`${MAIN_BUTTON} min-h-12 w-full text-base`} disabled={!!doing || !number(amount) || number(amount) > fee.left} onClick={() => void pay()}>{doing === 'pay' ? 'Opening…' : `Pay ${naira(number(amount))}`}</button>
              <p className="text-sm text-muted-foreground">Card, bank transfer or USSD, through Paystack.</p>
            </section>
          )}
          {!clear && !sending && <button type="button" className={`${fee.online ? PLAIN_BUTTON : MAIN_BUTTON} min-h-12 w-full text-base`} onClick={() => setSending(true)}>{waiting ? 'Send it again' : 'I have paid already'}</button>}
          {!clear && sending && (
            <section className="space-y-4 rounded-2xl border border-border bg-card p-5">
              <h2 className="text-xl font-bold">Tell us what you paid</h2>
              <ReceiptPick picture={seen} note={fee.withFees ? 'If you have one' : undefined} disabled={!!doing} onPick={(one) => { setFile(one); setSeen(URL.createObjectURL(one)); }} />
              <label className="block"><span className="mb-1 block font-semibold">{file ? 'How much (₦), if you know' : 'How much (₦)'}</span><input inputMode="numeric" value={paid} onChange={(e) => setPaid(e.target.value)} className={FIELD} /></label>
              <label className="block"><span className="mb-1 block font-semibold">Date paid</span><input type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} className={FIELD} /></label>
              {!fee.withFees && <label className="block"><span className="mb-1 block font-semibold">Receipt number (if you have it)</span><input value={receipt} onChange={(e) => setReceipt(e.target.value)} className={FIELD} /></label>}
              <div className="grid grid-cols-2 gap-2"><button type="button" className={`${MAIN_BUTTON} min-h-12`} disabled={!!doing || (!file && (!fee.withFees || !number(paid)))} onClick={() => void send()}>{doing === 'send' ? 'Sending…' : 'Send'}</button><button type="button" className={`${PLAIN_BUTTON} min-h-12`} disabled={!!doing} onClick={() => setSending(false)}>Back</button></div>
            </section>
          )}
          <p className="text-center text-muted-foreground">Any question? <a href={`tel:${brandContact.phone.replace(/\s/g, '')}`} className="font-semibold text-primary">Call {brandContact.phoneShort}</a></p>
        </div>
      )}
    </main>
  );
}
