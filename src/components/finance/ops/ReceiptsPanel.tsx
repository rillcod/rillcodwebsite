'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import { roleHasCapability } from '@/lib/auth/capabilities';
import { createClient } from '@/lib/supabase/client';
import {
  ReceiptPercentIcon,
  MagnifyingGlassIcon,
  ArrowPathIcon,
  DocumentArrowDownIcon,
  BuildingOfficeIcon,
  UserIcon,
  TrashIcon,
  ShieldCheckIcon,
  EnvelopeIcon,
} from '@/lib/icons';
import { formatMoney, formatShortDate } from '@/lib/finance/formatters';
import {
  classifyReceiptStream,
  streamPillClasses,
  streamLabel,
  type FinanceStream,
} from '@/lib/finance/streams';
import {
  buildSmartFinanceWhatsAppText,
  buildWhatsAppShareHref,
} from '@/lib/finance/smart-communication';
import { DocPreviewModal, type DocPreviewData } from './DocPreviewModal';

interface AuditEntry {
  id: string;
  resource_id: string;
  old_value: string | null;
  new_value: string | null;
  new_values?: { reason?: string } | null;
  created_at: string;
  portal_users?: { full_name?: string } | null;
}

interface ReceiptRow {
  id: string;
  receipt_number: string;
  amount: number;
  currency: string | null;
  issued_at: string;
  pdf_url: string | null;
  stream?: string | null;
  school_id?: string | null;
  portal_user_id?: string | null;
  billing_cycle_id?: string | null;
  portal_users?: { full_name?: string; email?: string } | null;
  schools?: { name?: string } | null;
  metadata?: {
    items?: Array<{ description?: string; quantity?: number; unit_price?: number; total?: number }>;
    payer_name?: string;
    payment_method?: string;
    notes?: string;
    reference?: string;
    withdrawn?: boolean;
    withdrawn_at?: string;
    withdrawn_by?: string;
    withdrawal_reason?: string;
    received_by?: string;
    deposit_account?: { bank_name: string; account_number: string; account_name: string };
  } | null;
}

function isWithdrawnReceipt(receipt: ReceiptRow): boolean {
  return receipt.metadata?.withdrawn === true;
}

/**
 * ReceiptsPanel — browse issued receipts (manual + automated).
 *
 * Replaces the "Issued Receipts" grid from the legacy PaymentsHub monitoring
 * view. Clicking a card opens the rich SmartDocument preview inside
 * DocPreviewModal. Each receipt can be downloaded (signed PDF URL) or
 * re-opened for printing.
 */
export function ReceiptsPanel() {
  const { profile } = useAuth();
  const db = createClient();
  const isAdmin = roleHasCapability(profile?.role, 'manage_finance');
  const canManage = roleHasCapability(profile?.role, 'view_school_finance');

  const [rows, setRows] = useState<ReceiptRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [streamFilter, setStreamFilter] = useState<'all' | FinanceStream>('all');
  const [preview, setPreview] = useState<DocPreviewData | null>(null);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [editingNumberId, setEditingNumberId] = useState<string | null>(null);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);
  const [showAudit, setShowAudit] = useState(false);

  const editReceiptNumber = async (r: ReceiptRow) => {
    const next = window.prompt(
      `Enter the manual receipt number for ${r.metadata?.payer_name || r.schools?.name || 'this receipt'}:`,
      r.receipt_number || '',
    );
    if (next === null) return;
    const trimmed = next.trim();
    if (!trimmed || trimmed === r.receipt_number) return;
    setEditingNumberId(r.id);
    try {
      const res = await fetch(`/api/receipts/${r.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ receipt_number: trimmed }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not update receipt number');
      setRows((prev) =>
        prev.map((row) =>
          row.id === r.id
            ? { ...row, receipt_number: trimmed, metadata: { ...(row.metadata ?? {}), reference: trimmed } }
            : row,
        ),
      );
      toast.success(`Receipt number updated to ${trimmed}.`);
    } catch (err: any) {
      toast.error(err?.message || 'Could not update receipt number');
    } finally {
      setEditingNumberId(null);
    }
  };

  const loadAuditLog = async () => {
    if (!isAdmin) return;
    const { data } = await (db as any)
      .from('audit_logs')
      .select('id, resource_id, old_value, new_value, new_values, created_at, portal_users!audit_logs_user_id_fkey(full_name)')
      .eq('resource_type', 'receipt')
      .in('action', ['receipt_withdrawn', 'delete_receipt', 'deleted'])
      .order('created_at', { ascending: false })
      .limit(20);
    setAuditLog((data ?? []) as AuditEntry[]);
  };

  const withdrawReceipt = async (r: ReceiptRow) => {
    const payer = r.metadata?.payer_name || r.schools?.name || r.portal_users?.full_name || r.receipt_number;
    const reason = window.prompt(
      `Withdraw receipt ${r.receipt_number} for ${payer}?\n\nThe record will be preserved. Enter a withdrawal reason:`,
      '',
    );
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error('A withdrawal reason is required.');
      return;
    }
    setWithdrawingId(r.id);
    try {
      const res = await fetch(`/api/receipts/${r.id}?reason=${encodeURIComponent(reason.trim())}`, { method: 'DELETE' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Withdrawal failed');
      toast.success(
        `Receipt ${r.receipt_number} withdrawn and preserved · Reason: "${j.audit?.reason ?? reason}"`,
        { duration: 6000 },
      );
      await load();
      loadAuditLog();
    } catch (e: unknown) {
      toast.error((e as Error).message);
    } finally {
      setWithdrawingId(null);
    }
  };

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/receipts?limit=100');
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to load receipts');
      setRows((j.data ?? []) as ReceiptRow[]);
    } catch (e: unknown) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (profile) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id]);

  const enriched = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .map((r) => ({
        ...r,
        stream: classifyReceiptStream({
          stream: r.stream,
          school_id: r.school_id ?? null,
          student_id: r.portal_user_id ?? null,
          metadata: r.metadata ?? null,
          schools: r.schools ?? null,
        }),
      }))
      .filter((r) => (streamFilter === 'all' ? true : r.stream === streamFilter))
      .filter((r) => {
        if (!q) return true;
        return (
          (r.receipt_number || '').toLowerCase().includes(q) ||
          (r.schools?.name || '').toLowerCase().includes(q) ||
          (r.portal_users?.full_name || '').toLowerCase().includes(q) ||
          (r.metadata?.payer_name || '').toLowerCase().includes(q)
        );
      });
  }, [rows, search, streamFilter]);

  const openPreview = (r: ReceiptRow) => {
    const meta = r.metadata || {};
    const stream = classifyReceiptStream({
      stream: r.stream,
      school_id: r.school_id ?? null,
      student_id: r.portal_user_id ?? null,
      metadata: r.metadata ?? null,
      schools: r.schools ?? null,
    });
    const items =
      meta.items && meta.items.length > 0
        ? meta.items.map((it) => ({
            description: String(it.description ?? 'Payment'),
            quantity: Number(it.quantity ?? 1),
            unit_price: Number(it.unit_price ?? 0),
            total: Number(
              it.total ?? Number(it.quantity ?? 1) * Number(it.unit_price ?? 0),
            ),
          }))
        : [
            {
              description: 'Payment',
              quantity: 1,
              unit_price: r.amount,
              total: r.amount,
            },
          ];

    setPreview({
      id: r.id,
      number: r.receipt_number,
      date: new Date(r.issued_at).toLocaleDateString(),
      status: isWithdrawnReceipt(r) ? 'withdrawn' : 'paid',
      stream,
      items,
      amount: r.amount,
      currency: r.currency || 'NGN',
      notes: meta.notes,
      studentName: stream === 'school'
        ? (r.schools?.name || meta.payer_name || 'Partner School')
        : (meta.payer_name || r.portal_users?.full_name || 'Client'),
      studentEmail: stream === 'school' ? undefined : r.portal_users?.email,
      schoolName: 'RILLCOD TECHNOLOGIES',
      paymentMethod: meta.payment_method,
      depositAccount: meta.deposit_account,
      receivedBy: meta.received_by,
      transactionRef: meta.reference || r.receipt_number,
      instructorName: meta.received_by || 'Accounts Department',
    });
  };

  const resendReceipt = async (r: ReceiptRow, customEmail?: string) => {
    setResendingId(r.id);
    try {
      const res = await fetch('/api/payments/resend-receipt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          receiptId: r.id,
          ...(r.portal_user_id ? { portalUserId: r.portal_user_id } : {}),
          ...(customEmail ? { recipientEmail: customEmail } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.needsEmail) {
          const entered = window.prompt(
            `Enter recipient email address for receipt ${r.receipt_number}:`,
            r.portal_users?.email || '',
          );
          if (entered && entered.trim()) {
            setResendingId(null);
            await resendReceipt(r, entered.trim());
            return;
          }
        }
        throw new Error(data.error || 'Failed to resend');
      }
      toast.success(`Receipt emailed to ${data.sent_to || r.portal_users?.email || 'recipient'}`);
    } catch (err: any) {
      toast.error(err.message || 'Resend failed');
    } finally {
      setResendingId(null);
    }
  };

  const shareReceiptWhatsApp = (r: ReceiptRow) => {
    const payer =
      r.metadata?.payer_name ||
      r.schools?.name ||
      r.portal_users?.full_name ||
      'Valued Partner';
    const text = buildSmartFinanceWhatsAppText({
      mode: 'receipt',
      recipientName: payer,
      invoiceNumber: r.metadata?.reference || r.receipt_number,
      currency: r.currency || 'NGN',
      totalAmount: r.amount,
      amountPaid: r.amount,
      remainingAmount: 0,
      receiptUrl: r.pdf_url || null,
      customNote: r.metadata?.notes || null,
    });
    window.open(buildWhatsAppShareHref(null, text), '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex items-center gap-2">
          <ReceiptPercentIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">
            {enriched.length} receipt{enriched.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="flex-1" />

        {canManage && (
          <div className="inline-flex border border-border rounded-xl overflow-hidden text-xs">
            {(['all', 'school', 'individual'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setStreamFilter(s)}
                className={`px-3 py-1.5 font-black uppercase tracking-widest ${
                  streamFilter === s
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {s === 'all' ? 'All' : streamLabel(s)}
              </button>
            ))}
          </div>
        )}

        <div className="relative">
          <MagnifyingGlassIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search receipt #, payer, school…"
            className="w-full md:w-64 pl-9 pr-3 py-2 text-xs border border-border bg-background rounded-md focus:outline-none focus:border-primary"
          />
        </div>

        {isAdmin && (
          <button
            onClick={() => { setShowAudit(v => !v); if (!showAudit) loadAuditLog(); }}
            className={`inline-flex items-center gap-1 px-3 py-2 text-xs font-black uppercase tracking-widest rounded-md border ${showAudit ? 'border-primary/40 text-primary bg-primary/5' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            <ShieldCheckIcon className="w-4 h-4" /> Audit log
          </button>
        )}

        <button
          onClick={load}
          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-black uppercase tracking-widest text-muted-foreground hover:text-foreground"
        >
          <ArrowPathIcon className="w-4 h-4" /> Refresh
        </button>
      </div>

      {showAudit && isAdmin && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-2">
          <div className="flex items-center gap-2 mb-1">
            <ShieldCheckIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <p className="text-xs font-black uppercase tracking-widest text-amber-600 dark:text-amber-400">Receipt withdrawal audit trail</p>
          </div>
          {auditLog.length === 0 ? (
            <p className="text-xs text-muted-foreground">No receipt withdrawals recorded yet.</p>
          ) : (
            <div className="space-y-1.5">
              {auditLog.map((entry) => (
                <div key={entry.id} className="rounded-lg bg-card border border-border px-3 py-2 text-xs flex flex-col gap-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-foreground">{entry.old_value}</span>
                    <span className="text-muted-foreground">·</span>
                    <span className="text-muted-foreground">by {entry.portal_users?.full_name ?? 'Admin'}</span>
                    <span className="text-muted-foreground ml-auto">{formatShortDate(entry.created_at)}</span>
                  </div>
                  <p className="text-amber-700/80 dark:text-amber-300/80">Reason: {entry.new_values?.reason ?? entry.new_value ?? '—'}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : enriched.length === 0 ? (
        <div className="border border-dashed border-border rounded-xl p-10 text-center">
          <ReceiptPercentIcon className="w-10 h-10 mx-auto text-muted-foreground/40" />
          <p className="text-sm font-bold text-foreground mt-2">No receipts yet</p>
          <p className="text-xs text-muted-foreground mt-1">
            Receipts appear here when a payment is marked complete or when one is built
            from the Receipt Builder.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {enriched.map((r) => {
            const payer =
              r.metadata?.payer_name ||
              r.portal_users?.full_name ||
              r.schools?.name ||
              'Client';
            const withdrawn = isWithdrawnReceipt(r);
            return (
              <div key={r.id} className={`relative group ${withdrawn ? 'opacity-75' : ''}`}>
              {isAdmin && !withdrawn && (
                <button
                  onClick={(e) => { e.stopPropagation(); withdrawReceipt(r); }}
                  disabled={withdrawingId === r.id}
                  className="absolute top-2 right-2 z-10 p-1.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 disabled:opacity-40 opacity-0 group-hover:opacity-100 transition-opacity"
                  title="Withdraw this receipt and preserve its audit record"
                >
                  <TrashIcon className="w-3 h-3" />
                </button>
              )}
              <button
                onClick={() => openPreview(r)}
                className="text-left w-full bg-card border border-border rounded-xl p-4 hover:border-primary/40 transition-all"
              >
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black border ${streamPillClasses(
                          r.stream,
                        )}`}
                      >
                        {streamLabel(r.stream)}
                      </span>
                      <span className="text-[10px] font-mono text-muted-foreground truncate">
                        {r.receipt_number}
                      </span>
                      {isAdmin && !withdrawn && (
                        <button
                          type="button"
                          disabled={editingNumberId === r.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            void editReceiptNumber(r);
                          }}
                          title="Manually set or edit receipt number"
                          className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted hover:bg-primary/15 text-muted-foreground hover:text-primary border border-border transition-colors disabled:opacity-50"
                        >
                          {editingNumberId === r.id ? 'Saving…' : 'Edit No.'}
                        </button>
                      )}
                    </div>
                    <p className="text-sm font-black text-foreground mt-1 truncate">{payer}</p>
                  </div>
                  <span className={`px-2 py-0.5 text-[9px] font-black rounded-full uppercase shrink-0 ${withdrawn ? 'bg-zinc-500/10 text-muted-foreground' : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'}`}>
                    {withdrawn ? 'Withdrawn' : 'Paid'}
                  </span>
                </div>

                <div className="flex justify-between items-end mt-3">
                  <div>
                    <p className="text-[10px] text-muted-foreground uppercase tracking-widest">Amount</p>
                    <p className="text-xl font-black text-foreground">
                      {formatMoney(r.amount, r.currency || 'NGN')}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-muted-foreground uppercase tracking-widest">Issued</p>
                    <p className="text-xs font-bold text-muted-foreground">
                      {formatShortDate(r.issued_at)}
                    </p>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between text-[10px] text-muted-foreground">
                  <span className="capitalize">
                    {r.metadata?.payment_method
                      ? `via ${r.metadata.payment_method.replace('_', ' ')}`
                      : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    {!withdrawn && r.pdf_url && (
                      <a
                        href={r.pdf_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-primary hover:text-primary/80 font-black uppercase tracking-widest"
                      >
                        <DocumentArrowDownIcon className="w-3 h-3" /> PDF
                      </a>
                    )}
                    {!withdrawn && canManage && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); void resendReceipt(r); }}
                          disabled={resendingId === r.id}
                          title={`Email receipt to ${r.portal_users?.email || r.schools?.name || 'recipient'}`}
                          className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 font-black uppercase tracking-widest disabled:opacity-40"
                        >
                          {resendingId === r.id
                            ? <ArrowPathIcon className="w-3 h-3 animate-spin" />
                            : <EnvelopeIcon className="w-3 h-3" />}
                          {resendingId === r.id ? '…' : 'Email'}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); shareReceiptWhatsApp(r); }}
                          title="Share receipt summary on WhatsApp"
                          className="inline-flex items-center gap-1 text-primary hover:text-primary/80 font-black uppercase tracking-widest"
                        >
                          WhatsApp
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="mt-2 flex items-center gap-2 flex-wrap text-[11px] text-muted-foreground">
                  {r.schools?.name && (
                    <span className="inline-flex items-center gap-1">
                      <BuildingOfficeIcon className="w-3 h-3" /> {r.schools.name}
                    </span>
                  )}
                  {r.portal_users?.email && (
                    <span className="inline-flex items-center gap-1 truncate">
                      <UserIcon className="w-3 h-3" /> {r.portal_users.email}
                    </span>
                  )}
                </div>
              </button>
              </div>
            );
          })}
        </div>
      )}

      {preview && (
        <DocPreviewModal
          type="receipt"
          data={preview}
          canManage={canManage}
          onClose={() => setPreview(null)}
          onChanged={load}
        />
      )}
    </div>
  );
}

export default ReceiptsPanel;
