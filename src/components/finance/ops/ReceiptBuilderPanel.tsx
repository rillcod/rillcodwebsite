'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  ClipboardIcon,
  PlusIcon,
  ReceiptPercentIcon,
  TrashIcon,
} from '@/lib/icons';
import { buildReceiptHTML } from '@/lib/finance/templates/html/receipt-html';
import { liveAcademicSession } from '@/lib/reports/academic-period';
import { ScaledIframePreview } from './ScaledIframePreview';

type PaymentMethod = 'bank_transfer' | 'cash' | 'pos' | 'cheque' | 'online';
type PayerType = 'school' | 'student' | 'other';
type ReceiptDocType = 'Official Payment Receipt' | 'School Settlement Receipt' | 'Payment Acknowledgement';

const QUICK_LINE_PRESETS: Array<{ label: string; description: string }> = [
  { label: 'STEM / Coding Term Fee', description: 'Term STEM / AI / Coding Programme Fee' },
  { label: 'School Settlement', description: 'Partner School Term Programme Settlement' },
  { label: 'Robotics Kit / Lab', description: 'Robotics & STEM Lab Kit Supply' },
  { label: 'Exam & Certification', description: 'Term Assessment & Certification Fee' },
];

interface LineItem {
  description: string;
  quantity: number;
  unit_price: number;
}

interface PaymentAccount {
  id: string;
  label: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  owner_type: 'rillcod' | 'school';
}

interface SchoolOption {
  id: string;
  name: string;
}

function makeBlankForm() {
  const live = liveAcademicSession();
  return {
    school_id: '',
    payer_name: '',
    payer_type: 'school' as PayerType,
    doc_title: 'Official Payment Receipt' as ReceiptDocType,
    term_label: `${live.termLabel} · ${live.periodLabel}`,
    payment_method: 'bank_transfer' as PaymentMethod,
    payment_date: new Date().toISOString().split('T')[0],
    reference: '',
    notes: '',
    pay_to_account_id: '',
    received_by: '',
    items: [
      { description: 'Term STEM / AI / Coding Programme Fee', quantity: 1, unit_price: 0 },
    ] as LineItem[],
  };
}

/**
 * ReceiptBuilderPanel
 *
 * Manual receipt builder — used for offline payments (cash, POS, cheque,
 * bank-transfer) that the gateway didn't process. Generates a rich HTML
 * receipt, shows a live iframe preview, prints via a new window and saves
 * a portal record via /api/receipts.
 *
 * This complements the automated PDF receipts issued by /api/payments/receipt
 * (which fire on successful online transactions via pdfmake templates).
 */
export function ReceiptBuilderPanel() {
  const { profile } = useAuth();
  const db = createClient();
  const canManage = ['admin', 'school'].includes(profile?.role || '');
  const isAdmin = profile?.role === 'admin';

  const [form, setForm] = useState(() => makeBlankForm());
  const [accounts, setAccounts] = useState<PaymentAccount[]>([]);
  const [schools, setSchools] = useState<SchoolOption[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!profile) return;
    fetch('/api/payment-accounts')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => setAccounts(j.data ?? []));
    if (isAdmin) {
      db.from('schools')
        .select('id, name')
        .order('name')
        .then(({ data }) => setSchools(data ?? []));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id]);

  const totalAmount = useMemo(
    () => form.items.reduce((s, i) => s + i.quantity * i.unit_price, 0),
    [form.items],
  );

  const previewHtml = useMemo(() => {
    const sch = form.school_id ? schools.find((s) => s.id === form.school_id) : null;
    const payToAcc = form.pay_to_account_id
      ? accounts.find((a) => a.id === form.pay_to_account_id)
      : null;
    const items = form.items.filter((i) => i.description && i.unit_price > 0);
    const payerLabel = form.payer_name || sch?.name || '\u2014 Enter payer name \u2014';
    const now = new Date();
    const dateStr = now.toLocaleDateString('en-NG', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    const payDateStr = form.payment_date
      ? new Date(form.payment_date).toLocaleDateString('en-NG', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        })
      : dateStr;

    return buildReceiptHTML({
      docRef: form.reference.trim() || 'AUTO-GENERATED',
      docTitle: form.doc_title,
      termLabel: form.term_label.trim() || undefined,
      dateStr,
      payDateStr,
      payerLabel,
      payerType: form.payer_type,
      paymentMethod: form.payment_method,
      receivedBy: form.received_by || profile?.full_name || 'Rillcod Technologies Representative',
      items: items.length > 0 ? items : form.items,
      totalAmount,
      payToAcc,
      notes: form.notes,
    });
  }, [form, schools, accounts, totalAmount, profile?.full_name]);

  const addItem = (presetDescription = '') =>
    setForm((f) => ({
      ...f,
      items: [...f.items, { description: presetDescription, quantity: 1, unit_price: 0 }],
    }));
  const removeItem = (i: number) =>
    setForm((f) => ({ ...f, items: f.items.filter((_, idx) => idx !== i) }));
  const updateItem = (i: number, patch: Partial<LineItem>) =>
    setForm((f) => ({
      ...f,
      items: f.items.map((it, idx) => (idx === i ? { ...it, ...patch } : it)),
    }));

  const handleSave = async (opts?: { silent?: boolean }): Promise<string | null> => {
    const items = form.items.filter((i) => i.description && i.unit_price > 0);
    if (items.length === 0) {
      if (!opts?.silent) toast.error('Add at least one line item with an amount.');
      return null;
    }
    const total = items.reduce((s, i) => s + i.quantity * i.unit_price, 0);
    const sch = form.school_id ? schools.find((s) => s.id === form.school_id) : null;
    const manualNo = form.reference.trim();
    const payToAcc = form.pay_to_account_id
      ? accounts.find((a) => a.id === form.pay_to_account_id)
      : null;

    setSaving(true);
    try {
      const res = await fetch('/api/receipts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          school_id: form.school_id || null,
          amount: total,
          currency: 'NGN',
          ...(manualNo ? { receipt_number: manualNo } : {}),
          metadata: {
            payer_name: form.payer_name.trim() || sch?.name || 'Client',
            payer_type: form.payer_type,
            doc_title: form.doc_title,
            term_label: form.term_label.trim() || null,
            payment_method: form.payment_method,
            payment_date: form.payment_date,
            manual_receipt_number: manualNo || null,
            reference: manualNo || null,
            received_by: form.received_by.trim() || profile?.full_name || 'Finance Officer',
            notes: form.notes.trim(),
            items,
            deposit_account: payToAcc
              ? {
                  bank_name: payToAcc.bank_name,
                  account_number: payToAcc.account_number,
                  account_name: payToAcc.account_name,
                }
              : null,
          },
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(j.error || 'Failed to save receipt');
      }
      const savedNo = String(j.data?.receipt_number || manualNo || 'SAVED');
      if (!manualNo && savedNo && savedNo !== 'SAVED') {
        setForm((f) => ({ ...f, reference: savedNo }));
      }
      if (!opts?.silent) toast.success(`Official receipt ${savedNo} issued and saved.`);
      return savedNo;
    } catch (e: unknown) {
      toast.error((e as Error).message || 'Failed to save receipt');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = async () => {
    const items = form.items.filter((i) => i.description && i.unit_price > 0);
    if (items.length === 0) {
      toast.error('Add at least one line item with an amount.');
      return;
    }
    const w = window.open('', '_blank', 'width=900,height=800');
    if (!w) {
      toast.error('Pop-up blocked \u2014 please allow pop-ups to print.');
      return;
    }
    const savedNo = await handleSave({ silent: true });
    const finalRef = savedNo || form.reference.trim() || `RCPT-${Date.now().toString(36).toUpperCase()}`;
    const finalHtml = previewHtml.replaceAll('AUTO-GENERATED', finalRef);
    w.document.write(finalHtml);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 650);
    if (savedNo) toast.success(`Receipt ${savedNo} saved & opened for printing.`);
  };

  const handleCopySummary = () => {
    const sch = form.school_id ? schools.find((s) => s.id === form.school_id) : null;
    const payer = form.payer_name.trim() || sch?.name || 'Partner School';
    const ref = form.reference.trim() || 'Pending';
    const text = [
      `RILLCOD TECHNOLOGIES — ${form.doc_title}`,
      `Receipt No: ${ref}`,
      `Received From: ${payer}`,
      form.term_label ? `Term: ${form.term_label}` : null,
      `Amount Paid: ₦${totalAmount.toLocaleString('en-NG')}`,
      `Payment Date: ${form.payment_date}`,
    ].filter(Boolean).join('\n');
    navigator.clipboard.writeText(text);
    toast.success('Receipt summary copied.');
  };

  if (!canManage) {
    return (
      <div className="border border-dashed border-border rounded-xl p-10 text-center">
        <p className="text-sm font-bold text-foreground">Staff-only area</p>
      </div>
    );
  }

  return (
    <div className="bg-primary/5 border border-primary/20 rounded-2xl overflow-hidden">
      <div className="px-4 sm:px-6 pt-5 pb-4 border-b border-primary/20">
        <p className="text-xs font-black text-primary uppercase tracking-widest mb-0.5">
          School &amp; Official Receipt Issuer
        </p>
        <p className="text-foreground font-bold text-sm">
          Issue, number, save, and print official financial receipts for partner schools or families.
        </p>
      </div>

      <div className="flex flex-col lg:flex-row">
        {/* Form */}
        <div className="flex-1 min-w-0 p-4 sm:p-6 space-y-5">
          {/* Prominent Manual Receipt Number + Document Type */}
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <Lbl>Manual Receipt Number (leave blank to auto-generate)</Lbl>
              <input
                type="text"
                aria-label="Manual receipt number"
                value={form.reference}
                onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))}
                placeholder="e.g. RCT-2026-041 or school booklet no."
                className="w-full px-3 py-2 bg-card border border-emerald-500/40 font-mono font-bold text-sm rounded-md focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <Lbl>Document Type</Lbl>
              <Select
                value={form.doc_title}
                onChange={(v) => setForm((f) => ({ ...f, doc_title: v as ReceiptDocType }))}
                options={[
                  { v: 'Official Payment Receipt', l: 'Official Payment Receipt' },
                  { v: 'School Settlement Receipt', l: 'School Settlement Receipt' },
                  { v: 'Payment Acknowledgement', l: 'Payment Acknowledgement' },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {isAdmin && (
              <div>
                <Lbl>Partner School (auto-fills payer)</Lbl>
                <Select
                  value={form.school_id}
                  onChange={(v) => {
                    const matched = schools.find((s) => s.id === v);
                    setForm((f) => ({
                      ...f,
                      school_id: v,
                      payer_type: v ? 'school' : f.payer_type,
                      payer_name: matched ? matched.name : f.payer_name,
                    }));
                  }}
                  options={[
                    { v: '', l: '\u2014 Select partner school \u2014' },
                    ...schools.map((s) => ({ v: s.id, l: s.name })),
                  ]}
                />
              </div>
            )}
            <Field
              label="Received From (Payer Name)"
              value={form.payer_name}
              onChange={(v) => setForm((f) => ({ ...f, payer_name: v }))}
              placeholder="School name, student name, or organisation"
            />
            <Field
              label="Term / Academic Session"
              value={form.term_label}
              onChange={(v) => setForm((f) => ({ ...f, term_label: v }))}
              placeholder="e.g. First Term · 2026/2027"
            />
            <div>
              <Lbl>Payer Type</Lbl>
              <Select
                value={form.payer_type}
                onChange={(v) => setForm((f) => ({ ...f, payer_type: v as PayerType }))}
                options={[
                  { v: 'school', l: 'School / Institution' },
                  { v: 'student', l: 'Student / Parent' },
                  { v: 'other', l: 'Other' },
                ]}
              />
            </div>
            <div>
              <Lbl>Payment Method</Lbl>
              <Select
                value={form.payment_method}
                onChange={(v) => setForm((f) => ({ ...f, payment_method: v as PaymentMethod }))}
                options={[
                  { v: 'bank_transfer', l: 'Bank Transfer' },
                  { v: 'cash', l: 'Cash' },
                  { v: 'pos', l: 'POS Terminal' },
                  { v: 'cheque', l: 'Cheque' },
                  { v: 'online', l: 'Online Payment' },
                ]}
              />
            </div>
            <div>
              <Lbl>Payment Date</Lbl>
              <input
                type="date"
                value={form.payment_date}
                onChange={(e) => setForm((f) => ({ ...f, payment_date: e.target.value }))}
                className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {([
                  { label: 'Today', offset: 0 },
                  { label: 'Yesterday', offset: -1 },
                  { label: '2 Days Ago', offset: -2 },
                ]).map(({ label, offset }) => {
                  const d = new Date();
                  d.setDate(d.getDate() + offset);
                  const iso = d.toISOString().split('T')[0];
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, payment_date: iso }))}
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold transition-colors ${
                        form.payment_date === iso
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-muted-foreground border-border hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
            <Field
              label="Received By / Signatory"
              value={form.received_by}
              onChange={(v) => setForm((f) => ({ ...f, received_by: v }))}
              placeholder="e.g. Admin, Finance Officer"
            />
            <div>
              <Lbl>Deposited To (Account)</Lbl>
              <Select
                value={form.pay_to_account_id}
                onChange={(v) => setForm((f) => ({ ...f, pay_to_account_id: v }))}
                options={[
                  { v: '', l: '\u2014 Select account \u2014' },
                  ...accounts.map((a) => ({
                    v: a.id,
                    l: `${a.label} \u2014 ${a.bank_name}`,
                  })),
                ]}
              />
            </div>
            <div className="sm:col-span-2">
              <Field
                label="Notes (optional)"
                value={form.notes}
                onChange={(v) => setForm((f) => ({ ...f, notes: v }))}
                placeholder="e.g. First term 2026/2027 coding club settlement"
              />
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <Lbl>Line Items</Lbl>
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_LINE_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => addItem(preset.description)}
                    className="px-2 py-0.5 rounded-full border border-border bg-card hover:border-primary/40 text-[10px] font-bold text-muted-foreground hover:text-foreground transition-colors"
                  >
                    + {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => addItem('')}
                  className="inline-flex items-center gap-1 text-[10px] font-black text-primary hover:text-primary/80 uppercase tracking-widest ml-1"
                >
                  <PlusIcon className="w-3 h-3" /> Blank line
                </button>
              </div>
            </div>
            <div className="space-y-2">
              {form.items.map((item, idx) => (
                <div key={idx} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    placeholder="Description"
                    value={item.description}
                    onChange={(e) => updateItem(idx, { description: e.target.value })}
                    className="flex-1 px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
                  />
                  <div className="flex gap-2 items-center">
                    <input
                      type="number"
                      min={1}
                      placeholder="Qty"
                      value={item.quantity}
                      onChange={(e) =>
                        updateItem(idx, { quantity: parseInt(e.target.value) || 1 })
                      }
                      className="w-16 px-2 py-2 bg-card border border-border text-sm text-center rounded-md focus:outline-none focus:border-primary"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Unit ₦"
                      value={item.unit_price || ''}
                      onChange={(e) =>
                        updateItem(idx, { unit_price: parseFloat(e.target.value) || 0 })
                      }
                      className="w-28 px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
                    />
                    <span className="text-sm font-black text-emerald-600 dark:text-emerald-400 w-24 text-right flex-shrink-0">
                      ₦{(item.quantity * item.unit_price).toLocaleString()}
                    </span>
                    {form.items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300"
                      >
                        <TrashIcon className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end mt-2">
              <div className="bg-emerald-500/10 border border-emerald-500/20 px-5 py-2 rounded-md">
                <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-widest">
                  Total:{' '}
                </span>
                <span className="text-lg font-black text-emerald-700 dark:text-emerald-300">
                  ₦{totalAmount.toLocaleString()}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setForm(makeBlankForm())}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-card hover:bg-muted border border-border text-muted-foreground hover:text-foreground font-bold text-xs rounded-md"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={handleCopySummary}
              disabled={totalAmount === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-card hover:bg-muted border border-border disabled:opacity-40 text-foreground font-bold text-xs rounded-md"
            >
              <ClipboardIcon className="w-4 h-4" /> Copy Summary
            </button>
            <button
              type="button"
              onClick={() => void handlePrint()}
              disabled={
                (!form.payer_name && !form.school_id) || form.items.every((i) => i.unit_price === 0) || saving
              }
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-black text-xs uppercase tracking-widest rounded-md shadow"
            >
              <ReceiptPercentIcon className="w-4 h-4" /> Issue &amp; Print
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={
                saving || (!form.payer_name && !form.school_id) || form.items.every((i) => i.unit_price === 0)
              }
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground font-black text-xs uppercase tracking-widest rounded-md shadow"
            >
              {saving ? (
                <ArrowPathIcon className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowDownTrayIcon className="w-4 h-4" />
              )}
              Save Receipt
            </button>
          </div>
        </div>

        {/* Live preview */}
        <div className="w-full lg:w-[460px] lg:flex-shrink-0 border-t lg:border-t-0 lg:border-l border-primary/20 bg-white/[0.02] p-4 sm:p-5 lg:self-start lg:sticky lg:top-6">
          <ScaledIframePreview html={previewHtml} label="Live Receipt Preview" />
        </div>
      </div>
    </div>
  );
}

// ── Tiny UI primitives ────────────────────────────────────────────────

function Lbl({ children }: { children: React.ReactNode }) {
  return (
    <label className="block text-[10px] font-black text-muted-foreground uppercase tracking-widest mb-1.5">
      {children}
    </label>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div>
      <Lbl>{label}</Lbl>
      <input
        type="text"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
      />
    </div>
  );
}

function Select({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { v: string; l: string }[];
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
    >
      {options.map((o) => (
        <option key={o.v} value={o.v}>
          {o.l}
        </option>
      ))}
    </select>
  );
}

export default ReceiptBuilderPanel;
