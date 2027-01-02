'use client';

import { useId } from 'react';
import { Check, Copy, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Choices, boxLook, labelLook } from '@/components/forms/FormKit';
import { BankTransferAmountField } from '@/components/summer-school/BankTransferAmountField';
import { receiptAcceptAttribute } from '@/lib/summer-school/receipt-upload';
import type { BankTransferSettlement } from '@/lib/summer-school/bank-transfer-amount';
import { sayDue } from '@/lib/special-programs/small-group';

export type BankAccount = { bank_name: string; account_number: string; account_name: string; label?: string | null };

const naira = (n: number) => `₦${n.toLocaleString('en-NG')}`;

/** How the fee is paid. The same box on the term form and the special programme form. */
export function PaymentBox(p: {
  total: number;
  deposit: number;
  depositPercent: number;
  canSplit: boolean;
  plan: 'full' | 'part';
  onPlan: (plan: 'full' | 'part') => void;
  method: string;
  onMethod: (method: 'paystack' | 'bank_transfer') => void;
  /** Null while they are still being read. */
  accounts: BankAccount[] | null;
  amount: string;
  onAmount: (value: string) => void;
  settlement: { ok: true; settlement: BankTransferSettlement } | { ok: false; error: string } | null;
  reference: string;
  onReference: (value: string) => void;
  uploading: boolean;
  onReceipt: (file: File) => void;
  attempted: boolean;
  /** When the whole price can also be paid by the month. */
  monthly?: { term: number; now: number; later: number; due?: string | null } | null;
  /** Amounts in the money this family reads. */
  say?: (amount: number) => string;
  /** A family outside Nigeria cannot send to our bank account. */
  cardOnly?: boolean;
}) {
  const id = useId();
  const say = p.say ?? naira;
  const sent = /^(https?:|\/)/.test(p.reference);
  const noProof = p.attempted && !p.reference.trim();
  return (
    <div className="space-y-5">
      {p.canSplit && (
        <Choices label={p.monthly ? 'How would you like to pay?' : 'How much will you pay now?'} name="plan" value={p.plan} onChange={(v) => p.onPlan(v as 'full' | 'part')} columns={2}
          options={p.monthly ? [
            { value: 'full', label: 'For the term', note: `${say(p.monthly.term)}, once` },
            { value: 'part', label: 'Monthly', note: `${say(p.monthly.now)} now, ${say(p.monthly.later)} ${p.monthly.due ? `on ${sayDue(p.monthly.due)}` : 'next month'}` },
          ] : [
            { value: 'full', label: 'Full fee', note: say(p.total) },
            { value: 'part', label: 'Part now', note: `${say(p.deposit)}, the rest later` },
          ]} />
      )}
      {p.cardOnly ? <p className="text-sm text-muted-foreground">You pay by card on the next page.</p> : <Choices label="How will you pay?" name="method" value={p.method} onChange={(v) => p.onMethod(v as 'paystack' | 'bank_transfer')} columns={1}
        options={[
          { value: 'paystack', label: 'Pay online now', note: 'Card, bank transfer or USSD. It is confirmed at once.' },
          { value: 'bank_transfer', label: 'I will send it to your bank account', note: 'Send it, then add your receipt here. We check it before the login is sent.' },
        ]} />}

      {!p.cardOnly && p.method === 'bank_transfer' && p.total > 0 && (
        <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4">
          {p.accounts?.map((a) => (
            <div key={a.account_number} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-muted-foreground">{a.bank_name}</p>
                <p className="select-all text-xl font-bold tabular-nums text-foreground">{a.account_number}</p>
                <p className="text-sm text-foreground">{a.account_name}</p>
              </div>
              <button type="button" onClick={() => { void navigator.clipboard?.writeText(a.account_number); toast.success('Account number copied'); }}
                className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground">
                <Copy className="h-4 w-4" /> Copy
              </button>
            </div>
          ))}
          {p.accounts?.length === 0 && (
            <p className="text-sm font-medium text-amber-700 dark:text-amber-400">We could not show the account number. Please pay online, or ask us for it before you send any money.</p>
          )}
          <BankTransferAmountField value={p.amount} onChange={p.onAmount} attempted={p.attempted} totalTuition={p.total}
            suggestedAmount={p.plan === 'part' ? p.deposit : p.total} depositPercent={p.depositPercent} settlement={p.settlement}
            labelCls={labelLook} inputCls={boxLook} />
          <div className="space-y-2">
            <p className={labelLook(noProof)} id={`${id}-l`}>Your receipt</p>
            <input id={`${id}-f`} type="file" accept={receiptAcceptAttribute()} className="sr-only" disabled={p.uploading} aria-labelledby={`${id}-l`}
              aria-invalid={noProof ? true : undefined}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) p.onReceipt(f); e.target.value = ''; }} />
            <label htmlFor={`${id}-f`} className={`flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed px-4 text-sm font-semibold ${sent ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'border-primary/40 bg-primary/5 text-primary'}`}>
              {p.uploading ? <><Loader2 className="h-4 w-4 animate-spin" /> Adding your receipt…</> : sent ? <><Check className="h-4 w-4" /> Receipt added. Tap to change it</> : <><Upload className="h-4 w-4" /> Add a photo or PDF of the receipt</>}
            </label>
            {!sent && (
              <div className="space-y-1.5">
                <label htmlFor={`${id}-r`} className="block text-sm text-muted-foreground">No receipt with you? Type the transfer reference or the name on the account that paid.</label>
                <input id={`${id}-r`} type="text" value={p.reference} onChange={(e) => p.onReference(e.target.value)} className={boxLook(noProof)} />
              </div>
            )}
            {sent && !/\.pdf($|\?)/i.test(p.reference) && (
              <img src={p.reference} alt="Your receipt" className="max-h-48 rounded-lg border border-border object-contain" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
            )}
            {sent && <button type="button" onClick={() => p.onReference('')} className="min-h-11 text-sm font-semibold text-rose-600 dark:text-rose-400">Remove this receipt</button>}
            {noProof && <p className="text-sm font-medium text-rose-600 dark:text-rose-400">Add your receipt, or type the transfer reference.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
