'use client';

/**
 * A family sees what it owes and its payments. Staff see only what needs doing,
 * beside the schools on the Fees page (`brief`).
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, ChevronRight, Download, Loader2, Receipt, Search, Wallet } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { toast } from 'sonner';
import type { FinanceStream } from '@/lib/finance/streams';
import { FINANCE_ACADEMIC_YEAR_PARAM, FINANCE_TERM_NUMBER_PARAM } from '@/lib/school-reports/finance-links';
import { billTerm, termName, thisTerm } from '@/lib/finance/invoice-term';
import { txPrimaryLabel } from '@/lib/finance/contact-link';
import { invoiceOutstandingAmount, invoiceOverpaidAmount } from '@/lib/finance/invoice-state';
import { analyzeInvoiceIntelligence } from '@/lib/finance/smart-communication';

type Role = 'admin' | 'school' | 'teacher' | 'student' | 'parent' | string;

interface Transaction {
  id: string;
  amount: number;
  currency: string;
  payment_method: string | null;
  payment_status: string;
  transaction_reference: string | null;
  description?: string;
  source?: string;
  payerName?: string | null;
  studentName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  paid_at: string | null;
  created_at: string;
  receipt_url: string | null;
  school_id: string | null;
  portal_user_id: string | null;
  portal_users?: { full_name?: string; email?: string } | null;
  invoices?: { invoice_number?: string; stream?: string; billing_cycle_id?: string | null } | null;
  courses?: { title?: string } | null;
  refunded_at?: string | null;
}

interface InvoiceRow {
  id: string;
  invoice_number: string;
  amount: number;
  original_amount?: number | null;
  amount_paid?: number | null;
  amount_remaining?: number | null;
  currency: string;
  status: string;
  created_at?: string | null;
  due_date: string | null;
  school_id: string | null;
  portal_user_id: string | null;
  billing_cycle_id?: string | null;
  stream?: FinanceStream | null;
  metadata?: Record<string, any> | null;
  schools?: { name?: string } | null;
  portal_users?: { full_name?: string } | null;
  resolved_recipient?: { name?: string | null; email?: string | null; phone?: string | null } | null;
}

const formatMoney = (amount: number, currency = 'NGN') => {
  try {
    return new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString('en-NG', { maximumFractionDigits: 0 })}`;
  }
};

const formatDate = (iso?: string | null) => {
  if (!iso) return '—';
  const raw = iso.trim();
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00` : raw);
  if (Number.isNaN(d.getTime())) return raw;
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
};

const STATUS_STYLES: Record<string, { label: string; cls: string }> = {
  completed: { label: 'Paid', cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300' },
  success: { label: 'Paid', cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300' },
  pending: { label: 'Pending', cls: 'bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-300' },
  processing: { label: 'Processing', cls: 'bg-sky-500/15 border-sky-500/30 text-sky-700 dark:text-sky-300' },
  failed: { label: 'Failed', cls: 'bg-rose-500/15 border-rose-500/30 text-rose-700 dark:text-rose-300' },
  refunded: { label: 'Refunded', cls: 'bg-fuchsia-500/15 border-fuchsia-500/30 text-fuchsia-700 dark:text-fuchsia-300' },
  paid: { label: 'Paid', cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300' },
  overdue: { label: 'Overdue', cls: 'bg-rose-500/15 border-rose-500/30 text-rose-700 dark:text-rose-300' },
  sent: { label: 'Sent', cls: 'bg-sky-500/15 border-sky-500/30 text-sky-700 dark:text-sky-300' },
};

/** How late a bill is, or how long is left. */
const lateWords = (due?: string | null) => {
  if (!due) return '';
  const days = Math.round((new Date(`${due.slice(0, 10)}T00:00:00`).getTime() - new Date(new Date().toDateString()).getTime()) / 86_400_000);
  if (Number.isNaN(days)) return '';
  return days === 0 ? 'to be paid today' : `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ${days < 0 ? 'late' : 'left'}`;
};

/** The invoices of one term. */
const invoicesAt = (term: string | null) => `/dashboard/finance?workspace=invoices&ops=invoices${term ? `&${FINANCE_ACADEMIC_YEAR_PARAM}=${term.split('-')[0]}&${FINANCE_TERM_NUMBER_PARAM}=${term.split('-')[1]}` : ''}`;

function StatusPill({ status }: { status: string }) {
  const s = STATUS_STYLES[status?.toLowerCase()] || { label: status || 'Unknown', cls: 'bg-muted border-border text-muted-foreground' };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${s.cls}`}>
      {s.label}
    </span>
  );
}

export default function MoneyHubPage({ brief = false }: { brief?: boolean }) {
  const { profile, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const role = profile?.role as Role | undefined;
  const paymentParam = searchParams.get('payment');

  const [txs, setTxs] = useState<Transaction[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busyRow, setBusyRow] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const isAdmin = role === 'admin';
  const isSchool = role === 'school';
  const isPayer = role === 'student' || role === 'parent';

  const fetchEverything = useCallback(async () => {
    setErr(null);
    try {
      const loadTransactions = async () => {
        const all: Transaction[] = [];
        let cursor: { created_at: string; id: string } | null = null;
        for (let page = 0; page < 10; page++) {
          const q = new URLSearchParams({ limit: '50' });
          if (cursor) {
            q.set('cursor_created_at', cursor.created_at);
            q.set('cursor_id', cursor.id);
          }
          const res = await fetch(`/api/payments/transactions?${q}`, { cache: 'no-store' });
          const json = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(json.error || 'Failed to load transactions');
          all.push(...(Array.isArray(json.data) ? json.data : []));
          if (!json.nextCursor) break;
          cursor = json.nextCursor;
        }
        return all;
      };

      const [txRows, invRes] = await Promise.all([
        loadTransactions(),
        fetch('/api/invoices?limit=500', { cache: 'no-store' }),
      ]);
      const invJson = await invRes.json().catch(() => ({}));
      if (!invRes.ok) throw new Error(invJson.error || 'Failed to load invoices');
      setTxs(txRows);
      setInvoices(Array.isArray(invJson?.data) ? invJson.data : []);
    } catch (e: any) {
      setErr(e?.message ?? 'Failed to load finance data');
      setTxs([]);
      setInvoices([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && profile?.id) fetchEverything();
  }, [authLoading, profile?.id, fetchEverything]);

  const outstanding = useMemo(
    () => invoices.filter((i) => !['paid', 'cancelled', 'void', 'draft'].includes((i.status || '').toLowerCase()) && ((i as any).amounts_hidden || invoiceOutstandingAmount(i as any) > 0.01)),
    [invoices],
  );
  const overdue = useMemo(
    () => outstanding.filter((i) => i.due_date && new Date(i.due_date) < new Date()),
    [outstanding],
  );
  const pendingTxs = useMemo(
    () => txs.filter((t) => ['pending', 'processing'].includes((t.payment_status || '').toLowerCase())),
    [txs],
  );
  const paidTxs = useMemo(
    () => txs.filter((t) => ['completed', 'success', 'paid'].includes((t.payment_status || '').toLowerCase())),
    [txs],
  );

  const totals = useMemo(() => {
    const overpaidInvoices = invoices.filter((i) => invoiceOverpaidAmount(i as any) > 0);
    const overpaidSum = overpaidInvoices.reduce((s, i) => s + invoiceOverpaidAmount(i as any), 0);
    return {
      paidSum: paidTxs.reduce((s, t) => s + Number(t.amount || 0), 0),
      paidCount: paidTxs.length,
      pendingSum: pendingTxs.reduce((s, t) => s + Number(t.amount || 0), 0),
      pendingCount: pendingTxs.length,
      outstandingSum: outstanding.reduce((s, i) => s + invoiceOutstandingAmount(i as any), 0),
      outstandingCount: outstanding.length,
      overdueCount: overdue.length,
      overpaidSum,
      overpaidCount: overpaidInvoices.length,
    };
  }, [paidTxs, pendingTxs, outstanding, overdue, invoices]);

  const priorityInvoices = useMemo(() => {
    const rank: Record<string, number> = { overdue: 0, due_soon: 1, partial: 2, open: 3 };
    return outstanding
      .filter((inv) => !(inv as any).amounts_hidden)
      .map((inv) => ({ inv, diag: analyzeInvoiceIntelligence(inv as any) }))
      .filter((x) => x.diag.remaining > 0)
      .sort((a, b) => {
        const ra = rank[a.diag.urgency] ?? 9;
        const rb = rank[b.diag.urgency] ?? 9;
        if (ra !== rb) return ra - rb;
        return b.diag.remaining - a.diag.remaining;
      });
  }, [outstanding]);
  // This term first and by itself. Older unpaid bills have their own list, each with its term.
  const dueLists = useMemo(() => {
    const now = thisTerm(), sum = (list: typeof priorityInvoices) => list.reduce((n, x) => n + x.diag.remaining, 0);
    const current = priorityInvoices.filter(({ inv }) => billTerm(inv) === now), older = priorityInvoices.filter(({ inv }) => billTerm(inv) !== now);
    return [{ key: 'now', name: termName(now), list: current, sum: sum(current) }, { key: 'older', name: 'Earlier terms', list: older, sum: sum(older) }].filter((g) => g.list.length);
  }, [priorityInvoices]);

  const recentTxs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return txs
      .filter((t) => {
        if (!q) return true;
        return (
          t.transaction_reference?.toLowerCase().includes(q) ||
          t.portal_users?.full_name?.toLowerCase().includes(q) ||
          t.invoices?.invoice_number?.toLowerCase().includes(q)
        );
      })
      .slice(0, 25);
  }, [txs, search]);

  const handleDownloadReceipt = async (txId: string) => {
    setBusyRow(txId);
    try {
      const res = await fetch(`/api/payments/receipt/${txId}`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate receipt');
      if (json.url) {
        window.open(json.url, '_blank', 'noopener,noreferrer');
        setTxs((prev) => prev.map((t) => (t.id === txId ? { ...t, receipt_url: json.url } : t)));
      }
    } catch (e: any) {
      toast.error(e.message || 'Failed to download receipt');
    } finally {
      setBusyRow(null);
    }
  };

  if (brief) {
    if (authLoading || loading) return <p role="status" className="rounded-2xl border border-border bg-card p-4 text-muted-foreground sm:p-5">Looking for what needs doing…</p>;
    if (err) return <p role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 font-semibold text-foreground sm:p-5">The invoices could not be opened.<button type="button" onClick={() => { setLoading(true); void fetchEverything(); }} className="min-h-11 font-semibold text-primary">Try again</button></p>;
    const jobs = [
      isAdmin && pendingTxs.length > 0 && { says: `${pendingTxs.length} payment${pendingTxs.length === 1 ? '' : 's'} to check`, href: '/dashboard/finance?workspace=collections&ops=approvals' },
      overdue.length > 0 && { says: `${overdue.length} invoice${overdue.length === 1 ? ' is' : 's are'} late`, href: invoicesAt(null) },
      !isSchool && totals.overpaidSum > 0 && { says: `${formatMoney(totals.overpaidSum)} paid above the invoice`, href: invoicesAt(null) },
    ].filter((x): x is { says: string; href: string } => !!x);
    // A school or teacher with nothing waiting sees no empty box.
    if (!isAdmin && !jobs.length && !dueLists.length) return null;
    return (
      <section aria-label="To do" className="rounded-2xl border border-border bg-card p-4 text-foreground sm:p-5">
        <h3 className="text-lg font-bold">{isSchool ? 'Your invoices' : 'To do'}</h3>
        {!jobs.length && !dueLists.length && <p className="mt-1 text-muted-foreground">Nothing is waiting. Every invoice is paid.</p>}
        {jobs.length > 0 && <ul className="mt-1 divide-y divide-border">{jobs.map((j) => <li key={j.says}><Link href={j.href} className="flex min-h-11 items-center justify-between gap-3 py-2 font-semibold hover:text-primary">{j.says}<ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" /></Link></li>)}</ul>}
        {/* On a phone each amount is one line, so the list of schools is close. */}
        {isAdmin && dueLists.map((group) => (
          <Link key={group.key} href={invoicesAt(group.key === 'now' ? thisTerm() : null)} className="flex min-h-11 items-center justify-between gap-3 border-t border-border py-2 hover:text-primary lg:hidden">
            <span className="min-w-0 text-sm">Invoices to be paid, {group.name.replace(/^Earlier/, 'earlier')}</span><span className="shrink-0 font-bold tabular-nums">{formatMoney(group.sum)}</span>
          </Link>
        ))}
        {dueLists.map((group) => (
          <div key={group.key} className={`mt-4 border-t border-border pt-4 ${isAdmin ? 'hidden lg:block' : ''}`}>
            <p className="text-sm text-muted-foreground">Invoices, {group.name.replace(/^Earlier/, 'earlier')}</p>
            <p className="text-2xl font-bold tabular-nums">{formatMoney(group.sum)}</p>
            <p className="text-sm text-muted-foreground">still to be paid</p>
            {/* On a phone the schools come first, so only the total is shown here. */}
            <ul className="mt-2 hidden divide-y divide-border lg:block">
              {group.list.slice(0, 4).map(({ inv, diag }) => (
                <li key={inv.id}>
                  <Link href={invoicesAt(billTerm(inv))} className="flex min-h-11 items-start justify-between gap-3 py-2.5 hover:text-primary">
                    <span className="min-w-0"><span className="block break-words font-semibold">{inv.schools?.name || inv.resolved_recipient?.name || inv.portal_users?.full_name || inv.invoice_number}</span><span className="block text-sm text-muted-foreground">{[group.key === 'older' && billTerm(inv) && termName(billTerm(inv)!), lateWords(inv.due_date)].filter(Boolean).join(', ')}</span></span>
                    <span className="shrink-0 font-bold tabular-nums">{formatMoney(diag.remaining, inv.currency)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link href={invoicesAt(group.key === 'now' ? thisTerm() : null)} className={`inline-flex min-h-11 items-center text-sm font-semibold text-primary ${group.list.length > 4 ? '' : 'lg:hidden'}`}>See {group.list.length === 1 ? 'the invoice' : `all ${group.list.length}`}</Link>
          </div>
        ))}
      </section>
    );
  }

  if (authLoading || loading) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground gap-3">
        <Loader2 className="w-5 h-5 animate-spin" />
        <span className="text-xs font-black uppercase tracking-widest">Opening your payments…</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {paymentParam === 'success' && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300 font-bold">
          Payment confirmed. Receipts and invoices update in their workspaces.
        </div>
      )}
      {err && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {err}
        </div>
      )}

      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-foreground mt-0.5">
            Your money
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Balances due and recent payments.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => { setLoading(true); fetchEverything(); }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-xs font-bold text-muted-foreground hover:text-foreground"
          >
            Refresh
          </button>
        </div>
      </div>

        <div className="grid gap-3 grid-cols-2 lg:grid-cols-3">
          <Kpi label="Paid" value={formatMoney(totals.paidSum)} sub={`${totals.paidCount} payments`} tone="emerald" />
          <Kpi label="Pending" value={formatMoney(totals.pendingSum)} sub={`${totals.pendingCount} awaiting`} tone="amber" />
          <Kpi label="Outstanding" value={formatMoney(totals.outstandingSum)} sub={`${totals.outstandingCount} open`} tone="rose" />
        </div>

      {/* Payer outstanding strip */}
      {isPayer && outstanding.length > 0 && (
        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/5 overflow-hidden">
          <div className="px-4 py-3 border-b border-amber-500/20 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <h3 className="text-[11px] font-black uppercase tracking-widest">Due now</h3>
            <span className="ml-auto text-[10px] text-muted-foreground">{outstanding.length} open</span>
          </div>
          <ul className="divide-y divide-border">
            {outstanding.slice(0, 8).map((inv) => {
              const rem = invoiceOutstandingAmount(inv as any);
              const paid = Math.max(0, Number(inv.amount_paid ?? 0) || 0);
              return (
                <li key={inv.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold truncate">#{inv.invoice_number}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Due {formatDate(inv.due_date)}
                      {paid > 0 ? ` · Paid ${formatMoney(paid, inv.currency)}` : ''}
                    </p>
                  </div>
                  <p className="text-sm font-black">{formatMoney(rem, inv.currency)}</p>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <section className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Receipt className="w-4 h-4 text-muted-foreground" />
            <h3 className="text-[11px] font-black uppercase tracking-widest">Live payments</h3>
            <span className="text-[10px] text-muted-foreground">{txs.length} loaded</span>
          </div>
          <div className="relative sm:ml-auto w-full sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ref, payer, invoice…"
              className="w-full pl-8 pr-3 py-2 text-xs border border-border bg-background rounded-lg focus:outline-none focus:border-primary"
            />
          </div>
        </div>

        {recentTxs.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">No payments yet.</div>
        ) : (
          <ul className="divide-y divide-border">
            {recentTxs.map((t) => {
              return (
                <li key={t.id} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/30">
                  <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
                    <Wallet className="w-4 h-4 text-muted-foreground" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <StatusPill status={t.payment_status} />
                      <span className="text-[11px] font-mono text-muted-foreground truncate">
                        {t.transaction_reference || t.id.slice(0, 8)}
                      </span>
                    </div>
                    <p className="text-sm font-bold truncate mt-0.5">
                      {txPrimaryLabel(t)}
                      {t.invoices?.invoice_number ? ` · #${t.invoices.invoice_number}` : ''}
                    </p>
                    {t.payerName && !(t.description || '').includes(t.payerName) && (
                      <p className="text-[11px] text-muted-foreground truncate">
                        Parent: {t.payerName}
                        {t.studentName ? ` · Learner: ${t.studentName}` : ''}
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      {formatDate(t.paid_at || t.created_at)} · {t.payment_method?.replace(/_/g, ' ') || '—'}
                      {t.source ? ` · ${t.source}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <p className="text-sm font-black">{formatMoney(Number(t.amount), t.currency)}</p>
                    {['completed', 'success', 'paid'].includes((t.payment_status || '').toLowerCase()) && (
                      <button
                        type="button"
                        disabled={busyRow === t.id}
                        onClick={() => handleDownloadReceipt(t.id)}
                        className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-primary disabled:opacity-50"
                      >
                        <Download className="w-3 h-3" /> Receipt
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

      </section>
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  tone: 'emerald' | 'amber' | 'rose' | 'sky';
}) {
  const tones = {
    emerald: 'border-emerald-500/25 bg-emerald-500/5',
    amber: 'border-amber-500/25 bg-amber-500/5',
    rose: 'border-rose-500/25 bg-rose-500/5',
    sky: 'border-sky-500/25 bg-sky-500/5',
  };
  return (
    <div className={`rounded-xl border p-4 ${tones[tone]}`}>
      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">{label}</p>
      <p className="text-xl font-black mt-1 text-foreground">{value}</p>
      <p className="text-[11px] text-muted-foreground mt-1">{sub}</p>
    </div>
  );
}
