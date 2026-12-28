'use client';

import type { River } from '@/lib/finance/school-river';
import { printHtml } from '@/lib/print/print-document';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import {
  ArrowPathIcon,
  CheckBadgeIcon,
  DocumentTextIcon,
  ShieldCheckIcon,
} from '@/lib/icons';
import { buildSchoolInvoiceHTML } from '@/lib/finance/templates/html/school-invoice-html';
import { formatShortDate } from '@/lib/finance/formatters';
import { ScaledIframePreview } from './ScaledIframePreview';
import { DEFAULT_COMMISSION_RATE } from '@/lib/finance/streams';
import type { ResolvedRateForBuilder } from '@/lib/billing/docs-data';
import { academicYearOptions, periodStartYear } from '@/lib/reports/academic-period';
import {
  defaultBuilderAcademicYear,
  deriveSchoolPricingFromInvoice,
  priorTermRef,
  type DerivedSchoolPricing,
} from '@/lib/billing/derive-school-pricing';
import { buildSchoolTermMetadata, liveSchoolTermRef, schoolSessionDisplay } from '@/lib/finance/school-term';
import { invoiceOverpaidAmount } from '@/lib/finance/invoice-state';

interface SchoolRow {
  id: string;
  name: string;
  rillcod_quota_percent?: number | null;
  commission_rate?: number | null;
}

interface PaymentAccount {
  id: string;
  label: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  owner_type: 'rillcod' | 'school';
}

type PricingMode = 'per_student' | 'fixed_package' | 'tiered';
type Currency = 'NGN' | 'USD';

interface PricingTier {
  label: string;
  count: string;
  rate: string;
}

const YEAR_OPTIONS = academicYearOptions().map((p) => periodStartYear(p)).filter(Boolean);

type PaymentMode = 'bank_transfer' | 'cash' | 'pos' | 'cheque' | 'online';

const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  bank_transfer: 'Bank Transfer',
  cash: 'Cash Payment',
  pos: 'POS Terminal',
  cheque: 'Cheque',
  online: 'Online Payment',
};

type FormState = {
  school_id: string;
  academic_year: string;
  term_number: '1' | '2' | '3';
  pricing_mode: PricingMode;
  rate_per_child: string;
  fixed_package_price: string;
  tiers: PricingTier[];
  rillcod_quota_percent: string;
  currency: Currency;
  payment_method: PaymentMode;
  notes: string;
  due_date: string;
  deposit_amount: string;
  pay_to_account_id: string;
  manual_student_count: string;
  show_revenue_share: boolean;
  show_whatsapp_option: boolean;
};

function makeBlank(): FormState {
  const live = liveSchoolTermRef();
  return {
    school_id: '',
    academic_year: defaultBuilderAcademicYear() || live.academicYear,
    term_number: live.termNumber,
    pricing_mode: 'per_student',
    rate_per_child: '',
    fixed_package_price: '',
    tiers: [{ label: '', count: '', rate: '' }],
    rillcod_quota_percent: '',
    currency: 'NGN',
    payment_method: 'bank_transfer',
    notes: '',
    due_date: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
    deposit_amount: '',
    pay_to_account_id: '',
    manual_student_count: '',
    show_revenue_share: true,
    show_whatsapp_option: true,
  };
}

function applyDerivedToForm(f: FormState, pricing: DerivedSchoolPricing, opts?: { overwriteCommission?: boolean }): FormState {
  const payment = (['bank_transfer', 'cash', 'pos', 'cheque', 'online'].includes(pricing.payment_method)
    ? pricing.payment_method
    : f.payment_method) as PaymentMode;
  return {
    ...f,
    pricing_mode: pricing.pricing_mode,
    rate_per_child: pricing.rate_per_child || f.rate_per_child,
    fixed_package_price: pricing.fixed_package_price || f.fixed_package_price,
    tiers: pricing.tiers?.length ? pricing.tiers : f.tiers,
    currency: pricing.currency || f.currency,
    payment_method: payment,
    deposit_amount: pricing.deposit_amount || f.deposit_amount,
    manual_student_count: pricing.manual_student_count || f.manual_student_count,
    show_revenue_share: pricing.show_revenue_share,
    rillcod_quota_percent:
      opts?.overwriteCommission || !f.rillcod_quota_percent
        ? (pricing.commission_rate || f.rillcod_quota_percent)
        : f.rillcod_quota_percent,
  };
}

type LinkedInvoiceSummary = {
  id: string;
  invoice_number: string;
  amount: number;
  currency: string;
  status: string;
  metadata?: { pay_to_account_id?: string } | null;
};

/**
 * SchoolInvoiceBuilderPanel (admin only)
 *
 * Specialised invoice builder for partner-school billing. Supports per-student
 * or fixed-package pricing, commission split (Rillcod % vs school %), deposit
 * offsets and a live HTML preview of the actual printable invoice.
 *
 * Saves into public.invoices with stream=school so it flows through the
 * the canonical finance ledger, Today workspace and Reconciliation workspace seamlessly.
 */
interface SchoolInvoiceBuilderPanelProps {
  /** Pre-load an existing school invoice for editing (passed from OperationsHub via ?edit_invoice=) */
  editInvoiceId?: string;
  /** Prefill from school report or Finance deep link when creating a new invoice. */
  initialSchoolId?: string;
  initialAcademicTermId?: string;
  initialAcademicYear?: string;
  initialTermNumber?: '1' | '2' | '3';
  onSaved?: () => void;
}

export function SchoolInvoiceBuilderPanel({
  editInvoiceId,
  initialSchoolId,
  initialAcademicTermId,
  initialAcademicYear,
  initialTermNumber,
  onSaved,
}: SchoolInvoiceBuilderPanelProps = {}) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';

  const [form, setForm] = useState<FormState>(() => makeBlank());
  const [schools, setSchools] = useState<SchoolRow[]>([]);
  const [accounts, setAccounts] = useState<PaymentAccount[]>([]);
  const [studentCount, setStudentCount] = useState<number | null>(null);
  const [confirmedStudentCount, setConfirmedStudentCount] = useState<number | null>(null);
  const [unconfirmedStudentCount, setUnconfirmedStudentCount] = useState<number | null>(null);
  const [loadingCount, setLoadingCount] = useState(false);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [loadingEdit, setLoadingEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [linkedInvoice, setLinkedInvoice] = useState<LinkedInvoiceSummary | null>(null);
  const [billingRate, setBillingRate] = useState<ResolvedRateForBuilder | null>(null);
  const [copyingLastTerm, setCopyingLastTerm] = useState(false);
  const [bootstrapError, setBootstrapError] = useState('');
  const [bootstrapRevision, setBootstrapRevision] = useState(0);
  const [contextError, setContextError] = useState('');
  const [contextRevision, setContextRevision] = useState(0);
  const [priorSchoolCredit, setPriorSchoolCredit] = useState<number>(0);
  const [usedCredit, setUsedCredit] = useState(0);
  const [mobilePane, setMobilePane] = useState<'form' | 'preview'>('form');

  const hydrateFromInvoicePayload = useCallback((inv: any) => {
    if (!inv) return;
    setEditingInvoiceId(inv.id);
    const pricing = deriveSchoolPricingFromInvoice(inv);
    const meta = inv.metadata ?? {};
    const metaDeposit = Number(meta.deposit_amount ?? 0) || Number(inv.amount_paid ?? 0) || 0;
    setForm((f) => {
      const base: FormState = {
        ...f,
        school_id: inv.school_id ?? '',
        academic_year: String(meta.academic_year ?? defaultBuilderAcademicYear()),
        term_number: (['1', '2', '3'].includes(String(meta.term_number))
          ? String(meta.term_number)
          : f.term_number) as '1' | '2' | '3',
        due_date: inv.due_date ? String(inv.due_date).split('T')[0] : f.due_date,
        notes: inv.notes ?? '',
        pay_to_account_id: meta.pay_to_account_id ? String(meta.pay_to_account_id) : f.pay_to_account_id,
      };
      const next = pricing ? applyDerivedToForm(base, pricing, { overwriteCommission: true }) : base;
      if (!next.deposit_amount && metaDeposit > 0) {
        return { ...next, deposit_amount: String(metaDeposit) };
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!profile || !isAdmin) return;
    setBootstrapError('');
    fetch('/api/billing/docs/data?bootstrap=1', { cache: 'no-store' })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || 'Schools and payment accounts could not be loaded.');
        return body;
      })
      .then((j) => {
        setSchools((j.data?.schools ?? []) as SchoolRow[]);
        const banks = (j.data?.bankAccounts ?? []) as PaymentAccount[];
        setAccounts(banks);
        setForm((f) => {
          if (f.pay_to_account_id) return f;
          const first = banks[0];
          return first?.id ? { ...f, pay_to_account_id: first.id } : f;
        });
      })
      .catch((error) => {
        setSchools([]);
        setAccounts([]);
        setBootstrapError(error instanceof Error ? error.message : 'Schools and payment accounts could not be loaded.');
      });
  }, [profile?.id, isAdmin, bootstrapRevision]);

  // Load existing invoice when editInvoiceId prop arrives
  useEffect(() => {
    if (!editInvoiceId || !isAdmin) return;
    setLoadingEdit(true);
    fetch(`/api/invoices/${editInvoiceId}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || 'Failed to load invoice for editing');
        return body;
      })
      .then((j) => {
        hydrateFromInvoicePayload(j.data);
      })
      .catch(() => toast.error('Failed to load invoice for editing'))
      .finally(() => setLoadingEdit(false));
  }, [editInvoiceId, isAdmin, hydrateFromInvoicePayload]);

  useEffect(() => {
    if (editInvoiceId || !isAdmin) return;
    if (!initialSchoolId && !initialAcademicYear && !initialTermNumber) return;
    const normalizedYear = initialAcademicYear
      ? periodStartYear(initialAcademicYear) || initialAcademicYear
      : undefined;
    setForm((f) => ({
      ...f,
      ...(initialSchoolId ? { school_id: initialSchoolId } : {}),
      ...(normalizedYear ? { academic_year: normalizedYear } : {}),
      ...(initialTermNumber ? { term_number: initialTermNumber } : {}),
    }));
  }, [editInvoiceId, initialAcademicYear, initialSchoolId, initialTermNumber, isAdmin]);

  // School context: count + linked invoice + smart prefill
  useEffect(() => {
    if (!form.school_id || !isAdmin) {
      setStudentCount(null);
      setLinkedInvoice(null);
      setContextError('');
      return;
    }
    let cancelled = false;
    setLoadingCount(true);
    setContextError('');
    const url =
      `/api/billing/docs/data?mode=school-context` +
      `&schoolId=${encodeURIComponent(form.school_id)}` +
      `&academicYear=${encodeURIComponent(form.academic_year)}` +
      `&termNumber=${encodeURIComponent(form.term_number)}`;
    fetch(url, { cache: 'no-store' })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || 'School term billing context could not be loaded.');
        return body;
      })
      .then((j) => {
        if (cancelled) return;
        setStudentCount(typeof j.data?.studentCount === 'number' ? j.data.studentCount : 0);
        setConfirmedStudentCount(typeof j.data?.confirmedStudentCount === 'number' ? j.data.confirmedStudentCount : null);
        setUnconfirmedStudentCount(typeof j.data?.unconfirmedStudentCount === 'number' ? j.data.unconfirmedStudentCount : null);
        const linked = (j.data?.linkedInvoice ?? null) as LinkedInvoiceSummary | null;
        setLinkedInvoice(linked);
        const pricing = (j.data?.pricing ?? null) as DerivedSchoolPricing | null;
        /**
         * Rillcod's share, resolved server-side by `resolveBillingRate`.
         *
         * This replaces `rillcod_quota_percent ?? commission_rate ?? DEFAULT`.
         * Every school row holds `rillcod_quota_percent = 0`, and `??` treats 0
         * as a value rather than a gap, so that chain prefilled Rillcod's share
         * as 0% — handing the school the entire invoice.
         */
        const resolved = (j.data?.billingRate ?? null) as ResolvedRateForBuilder | null;
        setBillingRate(resolved);

        setForm((f) => {
          if (editingInvoiceId) {
            // Editing: only fill empty commission / bank
            let next = f;
            if (!next.rillcod_quota_percent && resolved) {
              next = { ...next, rillcod_quota_percent: String(resolved.rate) };
            }
            return next;
          }
          let next = f;
          if (!next.rillcod_quota_percent) {
            // A rate already invoiced for this term wins — re-issuing must not
            // silently change what the school was billed at.
            const quotaVal = pricing?.commission_rate || (resolved ? String(resolved.rate) : '');
            if (quotaVal) next = { ...next, rillcod_quota_percent: String(quotaVal) };
          }
          // Prefill pricing from this term's invoice (create mode) so Edit or re-issue is one step
          if (pricing && (!next.rate_per_child && !next.fixed_package_price && next.tiers.every((t) => !t.rate))) {
            next = applyDerivedToForm(next, pricing);
          } else if (pricing && pricing.pricing_mode === 'per_student' && !next.rate_per_child && pricing.rate_per_child) {
            next = applyDerivedToForm(next, pricing);
          }
          if (linked?.metadata?.pay_to_account_id && !next.pay_to_account_id) {
            next = { ...next, pay_to_account_id: linked.metadata.pay_to_account_id };
          }
          return next;
        });
      })
      .catch((error) => {
        if (cancelled) return;
        setStudentCount(null);
        setLinkedInvoice(null);
        setContextError(
          error instanceof Error ? error.message : 'School term billing context could not be loaded.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingCount(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.school_id, form.academic_year, form.term_number, isAdmin, editingInvoiceId, schools, contextRevision]);

  // Detect any prior overpayment credit on this school's invoices
  useEffect(() => {
    if (!form.school_id || !isAdmin) {
      setPriorSchoolCredit(0);
      return;
    }
    let cancelled = false;
    setUsedCredit(0);
    fetch(`/api/finance/who-paid?river=${encodeURIComponent(form.school_id)}`, {
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => {
        if (cancelled) return;
        // What the school has with us and no invoice has used, plus what already flows into this one.
        const river = j.data as River | null, own = river?.credits[editingInvoiceId ?? linkedInvoice?.id ?? ''] ?? 0;
        const free = river?.bends.reduce((n, b) => n + b.spare, 0) ?? 0;
        setPriorSchoolCredit(Math.round((free + own) * 100) / 100);
      })
      .catch(() => {
        if (!cancelled) setPriorSchoolCredit(0);
      });
    return () => {
      cancelled = true;
    };
  }, [form.school_id, isAdmin, editingInvoiceId, linkedInvoice?.id]);

  const copyLastTermFigures = async () => {
    if (!form.school_id) {
      toast.error('Select a school first');
      return;
    }
    setCopyingLastTerm(true);
    try {
      const prior = priorTermRef(form.academic_year, form.term_number);
      const url =
        `/api/billing/docs/data?mode=school-context` +
        `&schoolId=${encodeURIComponent(form.school_id)}` +
        `&academicYear=${encodeURIComponent(prior.academicYear)}` +
        `&termNumber=${encodeURIComponent(prior.termNumber)}`;
      const r = await fetch(url, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Failed to load last term');
      const pricing = j.data?.pricing as DerivedSchoolPricing | null;
      if (!pricing) {
        toast.error('No invoice found for the previous term');
        return;
      }
      setForm((f) => applyDerivedToForm(f, pricing, { overwriteCommission: true }));
      toast.success(`Copied figures from Term ${prior.termNumber} ${prior.academicYear}`);
    } catch (e: any) {
      toast.error(e?.message || 'Could not copy last term');
    } finally {
      setCopyingLastTerm(false);
    }
  };

  const openLinkedForEdit = () => {
    if (!linkedInvoice?.id) return;
    setLoadingEdit(true);
    fetch(`/api/invoices/${linkedInvoice.id}`)
      .then((r) => r.json())
      .then((j) => hydrateFromInvoicePayload(j.data))
      .catch(() => toast.error('Failed to open invoice'))
      .finally(() => setLoadingEdit(false));
  };

  const computed = useMemo(() => {
    const isFixed = form.pricing_mode === 'fixed_package';
    const isTiered = form.pricing_mode === 'tiered';
    const count = parseInt(form.manual_student_count) || studentCount || 0;
    const ratePerChild = parseFloat(form.rate_per_child) || 0;
    const fixedPrice = parseFloat(form.fixed_package_price) || 0;
    const quotaPct = parseFloat(form.rillcod_quota_percent) || 0;

    const computedTiers = isTiered
      ? form.tiers.map((t) => {
          const c = parseInt(t.count) || 0;
          const r = parseFloat(t.rate) || 0;
          return { label: t.label || 'Students', count: c, rate: r, total: c * r };
        })
      : [] as Array<{ label: string; count: number; rate: number; total: number }>;

    const subtotal = isTiered
      ? computedTiers.reduce((s, t) => s + t.total, 0)
      : isFixed ? fixedPrice : ratePerChild * count;

    const deposit = parseFloat(form.deposit_amount) || 0;
    const revenueShareOn = form.show_revenue_share && quotaPct > 0;
    const rillcodShare = Math.round(subtotal * (quotaPct / 100));
    const schoolShare = subtotal - rillcodShare;
    const netBilled = revenueShareOn ? rillcodShare : subtotal;
    const balance = Math.max(0, netBilled - deposit);
    const overpaymentCredit = Math.max(0, Math.round((deposit - netBilled) * 100) / 100);

    return {
      isFixed,
      isTiered,
      computedTiers,
      count,
      ratePerChild,
      fixedPrice,
      quotaPct,
      subtotal,
      deposit,
      revenueShareOn,
      rillcodShare,
      schoolShare,
      netBilled,
      balance,
      overpaymentCredit,
    };
  }, [form, studentCount]);

  const previewHtml = useMemo(() => {
    const sch = schools.find((s) => s.id === form.school_id);
    if (!sch) {
      return `<html><body style="font-family:sans-serif;padding:32px;color:#9ca3af;background:#fff"><p style="font-size:14px">Select a school to see the live preview</p></body></html>`;
    }
    const payToAcc = accounts.find((a) => a.id === form.pay_to_account_id);
    const now = new Date();
    const dateStr = formatShortDate(now);
    const dueStr = form.due_date ? formatShortDate(form.due_date) : '\u2014';

    return buildSchoolInvoiceHTML({
      sch,
      isFixed: computed.isFixed,
      isTiered: computed.isTiered,
      tiers: computed.computedTiers.length > 0 ? computed.computedTiers : undefined,
      count: computed.count,
      ratePerChild: computed.ratePerChild,
      fixedPrice: computed.fixedPrice,
      quotaPct: computed.quotaPct,
      subtotal: computed.subtotal,
      deposit: computed.deposit,
      rillcodShare: computed.rillcodShare,
      schoolShare: computed.schoolShare,
      balance: computed.balance,
      overpaymentCredit: computed.overpaymentCredit,
      revenueShareOn: computed.revenueShareOn,
      dateStr,
      dueStr,
      docRef: editingInvoiceId ? `EDIT-${editingInvoiceId.slice(0, 8)}` : 'PREVIEW',
      payToAcc,
      showRevenueShare: form.show_revenue_share,
      showWhatsapp: form.show_whatsapp_option,
      paymentMethod: form.payment_method,
      notes: [
        schoolSessionDisplay(form.academic_year, form.term_number),
        form.notes,
      ].filter(Boolean).join(' · '),
      currency: form.currency,
    });
  }, [form, computed, schools, accounts, editingInvoiceId]);

  const canProceed =
    !bootstrapError &&
    !contextError &&
    !loadingCount &&
    !!form.school_id &&
    (form.payment_method !== 'bank_transfer' || !!form.pay_to_account_id) &&
    (form.pricing_mode === 'per_student'
      ? computed.ratePerChild > 0
      : form.pricing_mode === 'tiered'
      ? computed.subtotal > 0
      : computed.fixedPrice > 0);

  const handlePrint = () => {
    if (!canProceed) {
      toast.error(
        form.pricing_mode === 'per_student'
          ? 'Enter a rate per child first.'
          : 'Enter a fixed package price first.',
      );
      return;
    }
    const docRef = `SINV-${Date.now().toString(36).toUpperCase()}`;
    const finalHtml = previewHtml.replaceAll('PREVIEW', docRef);
    printHtml(finalHtml, { features: 'width=900,height=800' });
    void handleSave({ silent: true, docRef });
  };

  const handleSave = async (opts?: { silent?: boolean; docRef?: string }) => {
    if (bootstrapError || contextError || loadingCount) {
      if (!opts?.silent) {
        toast.error('Reload the billing context before saving this invoice.');
      }
      return;
    }
    if (!canProceed) {
      if (!opts?.silent) toast.error('Complete required fields before saving.');
      return;
    }
    const sch = schools.find((s) => s.id === form.school_id);
    if (!sch) return;

    setSaving(true);
    try {
      const lineItems = computed.isTiered
        ? computed.computedTiers
            .filter((t) => t.count > 0 && t.rate > 0)
            .map((t) => ({
              description: `${t.label} \u2014 ${sch.name}`,
              quantity: t.count,
              unit_price: t.rate,
              total: t.total,
            }))
        : computed.isFixed
        ? [
            {
              description:
                'STEM Programme \u2014 School Package (All Students) \u00b7 Fixed Pricing',
              quantity: 1,
              unit_price: computed.subtotal,
              total: computed.subtotal,
            },
          ]
        : [
            {
              description: `STEM / AI / Coding Programme \u2014 ${sch.name}`,
              quantity: computed.count,
              unit_price: computed.ratePerChild,
              total: computed.subtotal,
            },
          ];

      const items = lineItems;

      const termLabel = schoolSessionDisplay(form.academic_year, form.term_number);
      const dueISO =
        form.due_date ||
        new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];

      // When the school's deposit/payment covers 100% of the net billed amount (or overpays),
      // keep the invoice amount equal to the net billed total so the ledger item check passes,
      // and then settle the full payment + overpayment credit via /api/invoices/mark-paid.
      const settlesInFullOrOverpaid = computed.deposit > 0 && computed.deposit >= computed.netBilled;
      const effectiveInvoiceAmount = settlesInFullOrOverpaid ? computed.netBilled : computed.balance;
      const inlineDepositDeduction = !settlesInFullOrOverpaid && computed.deposit > 0 ? computed.deposit : 0;

      const invPayload = {
        amount: effectiveInvoiceAmount,
        currency: form.currency,
        status: 'sent' as const,
        due_date: dueISO,
        metadata: buildSchoolTermMetadata(form.academic_year, form.term_number, {
          ...(initialAcademicTermId ? { academic_term_id: initialAcademicTermId } : {}),
          payment_method: form.payment_method,
          // What was typed, else what the school's terms resolve to. The 15%
          // constant is the last resort it always was, not the second opinion
          // it used to be.
          commission_rate:
            parseFloat(form.rillcod_quota_percent) || billingRate?.rate || DEFAULT_COMMISSION_RATE,
          student_count: computed.count,
          ...(computed.deposit > 0 ? { deposit_amount: computed.deposit } : {}),
          ...(computed.overpaymentCredit > 0 ? { overpayment_credit: computed.overpaymentCredit } : {}),
          // How much of the deposit is money we already held, so it is never counted as new.
          ...(usedCredit > 0 && inlineDepositDeduction > 0 ? { carried_credit: Math.min(usedCredit, computed.deposit) } : {}),
          ...(form.pay_to_account_id ? { pay_to_account_id: form.pay_to_account_id } : {}),
        }),
        items: computed.revenueShareOn
          ? [
              ...items,
              {
                description: `School Commission / Share (${100 - computed.quotaPct}%)`,
                quantity: 1,
                unit_price: -computed.schoolShare,
                total: -computed.schoolShare,
              },
              ...(inlineDepositDeduction > 0
                ? [
                    {
                      description: 'Less Previous Deposit / Payment',
                      quantity: 1,
                      unit_price: -inlineDepositDeduction,
                      total: -inlineDepositDeduction,
                    },
                  ]
                : []),
            ]
          : [
              ...items,
              ...(inlineDepositDeduction > 0
                ? [
                    {
                      description: 'Less Previous Deposit / Payment',
                      quantity: 1,
                      unit_price: -inlineDepositDeduction,
                      total: -inlineDepositDeduction,
                    },
                  ]
                : []),
            ],
        notes: form.notes || null,
      };

      let savedInvoiceId: string | null = editingInvoiceId;

      if (editingInvoiceId) {
        const response = await fetch('/api/invoices/' + editingInvoiceId, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(invPayload),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Failed to update invoice');
        if (!opts?.silent && !settlesInFullOrOverpaid) {
          toast.success(`Invoice updated · Term billing ${termLabel}`);
        }
      } else {
        if (linkedInvoice?.id) {
          if (!opts?.silent) {
            toast.error('An invoice already exists for this school and term. Open Edit instead of creating a duplicate.');
          }
          setSaving(false);
          return;
        }

        const response = await fetch('/api/invoices', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...invPayload, school_id: form.school_id, stream: 'school' }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Failed to create invoice');
        savedInvoiceId = result.data?.id ?? null;
        if (!opts?.silent && !settlesInFullOrOverpaid) {
          toast.success(
            `Invoice ${result.data?.invoice_number || ''} created · Term billing ${termLabel}`,
          );
        }
      }

      // Money we already hold pays the invoice by itself. Only new money is written as a payment.
      const newMoney = Math.max(0, computed.deposit - usedCredit);
      if (settlesInFullOrOverpaid && savedInvoiceId && newMoney > 0) {
        const paidRes = await fetch('/api/invoices/mark-paid', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            invoiceId: savedInvoiceId,
            amount: newMoney,
            method: form.payment_method,
            note:
              computed.overpaymentCredit > 0
                ? `Paid ${form.currency} ${computed.deposit.toLocaleString()} via School Invoice Builder (+${computed.overpaymentCredit.toLocaleString()} overpayment credit)`
                : `Paid in full (${form.currency} ${computed.deposit.toLocaleString()}) via School Invoice Builder`,
          }),
        });
        const paidJson = await paidRes.json().catch(() => ({}));
        if (!paidRes.ok) {
          toast.warning(
            paidJson.error ||
              'Invoice saved, but automatic payment settlement needs manual verification.',
          );
        } else if (!opts?.silent) {
          toast.success(
            computed.overpaymentCredit > 0
              ? `Invoice settled · +₦${computed.overpaymentCredit.toLocaleString()} overpayment credit recorded for ${sch.name}`
              : `Invoice saved & marked Paid (₦${computed.deposit.toLocaleString()})`,
          );
        }
      }

      setEditingInvoiceId(null);
      setLinkedInvoice(null);
      if (!opts?.silent) {
        setForm(makeBlank());
        onSaved?.();
      }
    } catch (e: unknown) {
      toast.error((e as Error).message || 'Failed to save invoice');
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="border border-dashed border-border rounded-xl p-10 text-center">
        <p className="text-sm font-bold text-foreground">Admin-only area</p>
        <p className="text-xs text-muted-foreground mt-1">
          School invoice building requires Rillcod admin access.
        </p>
      </div>
    );
  }

  if (loadingEdit) {
    return (
      <div className="flex items-center justify-center py-16 gap-3">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-black uppercase tracking-widest text-muted-foreground">Loading invoice…</p>
      </div>
    );
  }

  return (
    <div className="bg-primary/5 border border-primary/20 rounded-2xl overflow-hidden">
      <div className="px-4 sm:px-6 pt-5 pb-4 border-b border-primary/20">
        <p className="text-xs font-black text-primary uppercase tracking-widest mb-0.5">
          {editingInvoiceId ? 'Edit School Invoice' : 'School Invoice Builder'}
        </p>
        <p className="text-foreground font-bold text-sm">
          {editingInvoiceId
            ? 'Update amount, line items, due date, and notes — term reminders stay in sync automatically.'
            : 'Build a school term invoice — figures, reminders, and payment tracking stay on one record.'}
        </p>
        {bootstrapError ? (
          <div role="alert" className="mt-3 flex flex-col gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300 sm:flex-row sm:items-center sm:justify-between">
            <span>{bootstrapError} Invoice creation is paused to prevent a duplicate or misdirected payment record.</span>
            <button type="button" onClick={() => setBootstrapRevision((value) => value + 1)} className="min-h-10 shrink-0 rounded-lg border border-rose-500/30 px-3 py-2 font-black">Try again</button>
          </div>
        ) : null}
        {editingInvoiceId && (
          <div className="mt-2 inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-[10px] font-black uppercase tracking-widest">
            Editing existing invoice
            <button
              onClick={() => { setEditingInvoiceId(null); setForm(makeBlank()); setLinkedInvoice(null); }}
              className="ml-1 hover:text-amber-800 dark:hover:text-amber-200 transition-colors"
              title="Discard and start a new invoice"
            >✕</button>
          </div>
        )}
        {!editingInvoiceId && linkedInvoice && (
          <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2">
            <p className="text-xs text-amber-800 dark:text-amber-200 flex-1">
              Invoice <span className="font-mono font-bold">{linkedInvoice.invoice_number}</span> already exists for this school and term.
            </p>
            <button
              type="button"
              onClick={openLinkedForEdit}
              className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-amber-500 text-black text-xs font-black uppercase tracking-widest hover:bg-amber-400"
            >
              Edit existing
            </button>
          </div>
        )}
        {!editingInvoiceId && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="text-[11px] text-muted-foreground flex-1 min-w-[12rem]">
              One invoice per school and term — reminders and collections follow automatically after you save.
            </p>
            <button
              type="button"
              onClick={() => void copyLastTermFigures()}
              disabled={!form.school_id || copyingLastTerm}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-[10px] font-black uppercase tracking-widest text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-50"
            >
              {copyingLastTerm ? <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" /> : null}
              Copy last term&apos;s figures
            </button>
          </div>
        )}
      </div>

      {/* Mobile-only Form / Live Preview switcher */}
      <div className="lg:hidden sticky top-0 z-20 px-4 py-2.5 bg-card/95 backdrop-blur-md border-b border-primary/20">
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-muted border border-border">
          <button
            type="button"
            onClick={() => setMobilePane('form')}
            className={`min-h-9 rounded-lg text-[11px] font-black uppercase tracking-widest transition-all ${
              mobilePane === 'form'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Edit Details
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('preview')}
            className={`min-h-9 rounded-lg text-[11px] font-black uppercase tracking-widest transition-all inline-flex items-center justify-center gap-1.5 ${
              mobilePane === 'preview'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Live Preview
            {computed.balance > 0 && (
              <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono ${
                mobilePane === 'preview'
                  ? 'bg-white/20 text-primary-foreground'
                  : 'bg-background text-foreground'
              }`}>
                ₦{computed.balance.toLocaleString()}
              </span>
            )}
          </button>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row">
        <div className={`flex-1 min-w-0 p-4 sm:p-6 space-y-5 ${mobilePane === 'preview' ? 'hidden lg:block' : 'block'}`}>
          {/* School + pricing mode */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <Lbl>School</Lbl>
              <select
                value={form.school_id}
                onChange={(e) => setForm((f) => ({ ...f, school_id: e.target.value }))}
                className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
              >
                <option value="">— Select partner school —</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <Lbl>Academic Year</Lbl>
              <select
                value={form.academic_year}
                onChange={(e) => setForm((f) => ({ ...f, academic_year: e.target.value }))}
                className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
              >
                {YEAR_OPTIONS.map((y) => (
                  <option key={y} value={y}>{y}/{Number(y) + 1}</option>
                ))}
              </select>
            </div>

            <div>
              <Lbl>Term</Lbl>
              <div className="grid grid-cols-3 gap-1 border border-border rounded-md overflow-hidden">
                {(['1', '2', '3'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, term_number: t }))}
                    className={`py-2 text-[10px] font-black uppercase tracking-widest ${
                      form.term_number === t
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-background text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {t === '1' ? '1st' : t === '2' ? '2nd' : '3rd'}
                  </button>
                ))}
              </div>
            </div>

            {form.school_id && form.academic_year && form.term_number ? (
              <div className="sm:col-span-2 lg:col-span-4 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3">
                <p className="text-[10px] font-black uppercase tracking-widest text-primary">Term billing</p>
                <p className="mt-0.5 text-sm font-bold text-foreground">
                  {editingInvoiceId || linkedInvoice
                    ? `Term billing linked · ${schoolSessionDisplay(form.academic_year, form.term_number)}`
                    : `Creates / links term billing for this school · ${schoolSessionDisplay(form.academic_year, form.term_number)}`}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Reminders and settlement stay aligned with this term automatically.
                </p>
              </div>
            ) : null}

            <div>
              <Lbl>Pricing Mode</Lbl>
              <div className="grid grid-cols-3 gap-1 border border-border rounded-md overflow-hidden">
                {(['per_student', 'tiered', 'fixed_package'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, pricing_mode: m }))}
                    className={`py-2 text-[10px] font-black uppercase tracking-widest ${
                      form.pricing_mode === m
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-background text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {m === 'per_student' ? 'Per student' : m === 'tiered' ? 'Tiered' : 'Fixed'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <Lbl>Currency</Lbl>
              <select
                value={form.currency}
                onChange={(e) =>
                  setForm((f) => ({ ...f, currency: e.target.value as Currency }))
                }
                className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
              >
                <option value="NGN">NGN (₦)</option>
                <option value="USD">USD ($)</option>
              </select>
            </div>

            {form.pricing_mode === 'per_student' && (
              <>
                <div>
                  <Lbl>Student Count {studentCount != null ? `(auto: ${studentCount})` : ''}</Lbl>
                  <input
                    type="number"
                    min={0}
                    placeholder={studentCount != null ? String(studentCount) : 'auto-count'}
                    value={form.manual_student_count}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, manual_student_count: e.target.value }))
                    }
                    className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
                  />
                  {confirmedStudentCount != null && unconfirmedStudentCount != null && unconfirmedStudentCount > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, manual_student_count: String(confirmedStudentCount) }))}
                        className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-black text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                      >
                        Confirmed: {confirmedStudentCount}
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, manual_student_count: String(confirmedStudentCount + unconfirmedStudentCount) }))}
                        className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
                        title="Includes unconfirmed 3rd-term carryover students"
                      >
                        +{unconfirmedStudentCount} 3rd-term (Total {confirmedStudentCount + unconfirmedStudentCount})
                      </button>
                    </div>
                  )}
                </div>
                <div>
                  <Lbl>Rate per Child (₦)</Lbl>
                  <input
                    type="number"
                    min={0}
                    placeholder="e.g. 5000"
                    value={form.rate_per_child}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, rate_per_child: e.target.value }))
                    }
                    className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
                  />
                </div>
              </>
            )}

            {form.pricing_mode === 'fixed_package' && (
              <div className="sm:col-span-2">
                <Lbl>Fixed Package Price (₦)</Lbl>
                <input
                  type="number"
                  min={0}
                  placeholder="e.g. 150000"
                  value={form.fixed_package_price}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, fixed_package_price: e.target.value }))
                  }
                  className="w-full px-3 py-2 bg-primary/10 border border-primary/30 text-sm rounded-md focus:outline-none focus:border-primary font-bold"
                />
              </div>
            )}

            {form.pricing_mode === 'tiered' && (
              <div className="sm:col-span-2 lg:col-span-4 space-y-3">
                <Lbl>Student Tiers (group label · count · rate per student)</Lbl>
                <div className="space-y-2">
                  {form.tiers.map((tier, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        placeholder="e.g. Basic Students"
                        value={tier.label}
                        onChange={(e) =>
                          setForm((f) => {
                            const tiers = f.tiers.map((t, i) =>
                              i === idx ? { ...t, label: e.target.value } : t,
                            );
                            return { ...f, tiers };
                          })
                        }
                        className="flex-1 min-w-0 px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
                      />
                      <input
                        type="number"
                        min={0}
                        placeholder="Count"
                        value={tier.count}
                        onChange={(e) =>
                          setForm((f) => {
                            const tiers = f.tiers.map((t, i) =>
                              i === idx ? { ...t, count: e.target.value } : t,
                            );
                            return { ...f, tiers };
                          })
                        }
                        className="w-20 px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary text-center"
                      />
                      <input
                        type="number"
                        min={0}
                        placeholder="Rate ₦"
                        value={tier.rate}
                        onChange={(e) =>
                          setForm((f) => {
                            const tiers = f.tiers.map((t, i) =>
                              i === idx ? { ...t, rate: e.target.value } : t,
                            );
                            return { ...f, tiers };
                          })
                        }
                        className="w-28 px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setForm((f) => ({ ...f, tiers: f.tiers.filter((_, i) => i !== idx) }))
                        }
                        disabled={form.tiers.length === 1}
                        className="p-2 text-muted-foreground hover:text-red-600 dark:hover:text-red-400 disabled:opacity-25 transition-colors shrink-0"
                        title="Remove tier"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      tiers: [...f.tiers, { label: '', count: '', rate: '' }],
                    }))
                  }
                  className="text-[10px] font-black text-primary uppercase tracking-widest hover:underline"
                >
                  + Add tier
                </button>
              </div>
            )}

            <div>
              <Lbl>Rillcod Commission %</Lbl>
              <input
                type="number"
                min={0}
                max={100}
                placeholder={
                  billingRate ? String(billingRate.rate) : `default ${DEFAULT_COMMISSION_RATE}`
                }
                value={form.rillcod_quota_percent}
                onChange={(e) =>
                  setForm((f) => ({ ...f, rillcod_quota_percent: e.target.value }))
                }
                className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
              />
              {/* Where the number came from. A provisional rate is one nobody
                  agreed, and the person issuing the invoice should know that
                  before they send it. */}
              {billingRate && (
                <p
                  className={`text-[10px] mt-1 leading-snug ${
                    billingRate.provisional
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-muted-foreground'
                  }`}
                >
                  {billingRate.note}
                </p>
              )}
            </div>

            <div>
              <Lbl>Due Date</Lbl>
              <input
                type="date"
                value={form.due_date}
                onChange={(e) => setForm((f) => ({ ...f, due_date: e.target.value }))}
                className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <Lbl>Payment Mode</Lbl>
              <select
                value={form.payment_method}
                onChange={(e) => setForm((f) => ({ ...f, payment_method: e.target.value as PaymentMode }))}
                className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
              >
                {(Object.entries(PAYMENT_MODE_LABELS) as [PaymentMode, string][]).map(([v, label]) => (
                  <option key={v} value={v}>{label}</option>
                ))}
              </select>
            </div>

            <div>
              <Lbl>Deposit / Amount Paid (₦)</Lbl>
              <input
                type="number"
                min={0}
                placeholder="Amount paid or credit offset"
                value={form.deposit_amount}
                onChange={(e) => setForm((f) => ({ ...f, deposit_amount: e.target.value }))}
                className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary font-bold"
              />
              {priorSchoolCredit > 0 && !usedCredit && (
                <button
                  type="button"
                  onClick={() => {
                    const currentDep = parseFloat(form.deposit_amount) || 0;
                    // Never more than the invoice. The rest waits for the next one.
                    const use = Math.min(priorSchoolCredit, Math.max(0, computed.netBilled - currentDep));
                    const nextDep = currentDep + use;
                    setUsedCredit(use);
                    setForm((f) => ({
                      ...f,
                      deposit_amount: String(nextDep),
                      notes: f.notes
                        ? f.notes
                        : `₦${use.toLocaleString()} paid from money already with Rillcod`,
                    }));
                    toast.success(`₦${use.toLocaleString()} taken off this invoice.`);
                  }}
                  className="mt-1.5 inline-flex items-center gap-1 min-h-11 px-3 py-2 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-sm font-semibold hover:bg-emerald-500/25 transition-colors"
                >
                  Use ₦{priorSchoolCredit.toLocaleString()} already with us
                </button>
              )}
            </div>

            <div className="lg:col-span-2">
              <Lbl>Pay To (Rillcod Account)</Lbl>
              <select
                value={form.pay_to_account_id}
                onChange={(e) =>
                  setForm((f) => ({ ...f, pay_to_account_id: e.target.value }))
                }
                className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
              >
                <option value="">— Select payment account —</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label} ({a.bank_name})
                  </option>
                ))}
              </select>
              {form.payment_method === 'bank_transfer' && !form.pay_to_account_id ? (
                <p className="mt-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                  Select an active Rillcod account so it appears on the saved PDF and every resend.
                </p>
              ) : null}
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <Lbl>Notes (optional)</Lbl>
              <input
                type="text"
                placeholder="e.g. First term 2025/2026 session"
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                className="w-full px-3 py-2 bg-card border border-border text-sm rounded-md focus:outline-none focus:border-primary"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-5 py-1">
              <Toggle
                checked={form.show_revenue_share}
                onChange={(v) => setForm((f) => ({ ...f, show_revenue_share: v }))}
                label="Revenue Share"
                activeClass="bg-primary"
              />
              <Toggle
                checked={form.show_whatsapp_option}
                onChange={(v) => setForm((f) => ({ ...f, show_whatsapp_option: v }))}
                label="WhatsApp Receipt"
                activeClass="bg-emerald-600"
              />
            </div>
          </div>

          {/* Computation summary */}
          {form.school_id && (
            <div className="bg-card border border-border rounded-xl p-4">
              {contextError ? (
                <div role="alert" className="flex flex-col gap-3 text-sm text-rose-700 dark:text-rose-300 sm:flex-row sm:items-center sm:justify-between">
                  <span>{contextError} Saving is paused until the existing invoice check succeeds.</span>
                  <button type="button" onClick={() => setContextRevision((value) => value + 1)} className="min-h-10 shrink-0 rounded-lg border border-rose-500/30 px-3 py-2 text-xs font-black">Try again</button>
                </div>
              ) : loadingCount ? (
                <div className="flex items-center gap-2 text-muted-foreground text-sm">
                  <ArrowPathIcon className="w-4 h-4 animate-spin" /> Counting students…
                </div>
              ) : (
                <div className="flex flex-wrap gap-5 items-center">
                  {computed.isTiered ? (
                    computed.computedTiers.map((t, i) => (
                      <Stat
                        key={i}
                        label={`${t.label} (${t.count}×)`}
                        value={`₦${t.total.toLocaleString()}`}
                        tone="primary"
                      />
                    ))
                  ) : (
                    <>
                      <Stat label="Students" value={String(computed.count)} tone="primary" />
                      {!computed.isFixed && (
                        <Stat
                          label="Rate / Child"
                          value={`₦${computed.ratePerChild.toLocaleString()}`}
                        />
                      )}
                      {computed.isFixed && (
                        <Stat
                          label="Fixed Package"
                          value={`₦${computed.fixedPrice.toLocaleString()}`}
                          tone="primary"
                        />
                      )}
                    </>
                  )}
                  <Stat
                    label="Invoice Total"
                    value={`₦${computed.subtotal.toLocaleString()}`}
                  />
                  {computed.revenueShareOn && (
                    <>
                      <Stat
                        label={`Rillcod ${computed.quotaPct}%`}
                        value={`₦${computed.rillcodShare.toLocaleString()}`}
                        tone="primary"
                      />
                      <Stat
                        label={`School ${100 - computed.quotaPct}%`}
                        value={`₦${computed.schoolShare.toLocaleString()}`}
                      />
                    </>
                  )}
                  {computed.deposit > 0 && (
                    <Stat
                      label="Paid / Deposit"
                      value={`−₦${computed.deposit.toLocaleString()}`}
                      tone="emerald"
                    />
                  )}
                  <div className="bg-primary/10 px-4 py-2 rounded-md border border-primary/20">
                    <p className="text-[9px] font-black text-primary uppercase tracking-widest">
                      {computed.revenueShareOn ? 'Rillcod Outstanding' : 'Total Outstanding'}
                    </p>
                    <p className="text-2xl font-black text-foreground">
                      ₦{computed.balance.toLocaleString()}
                    </p>
                  </div>
                  {computed.overpaymentCredit > 0 && (
                    <div className="bg-emerald-500/10 px-4 py-2 rounded-md border border-emerald-500/30">
                      <p className="text-[9px] font-black text-emerald-700 dark:text-emerald-300 uppercase tracking-widest">
                        Overpayment Credit
                      </p>
                      <p className="text-2xl font-black text-emerald-700 dark:text-emerald-300">
                        +₦{computed.overpaymentCredit.toLocaleString()}
                      </p>
                    </div>
                  )}
                </div>
              )}
              {computed.overpaymentCredit > 0 && (
                <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Overpayment detected:</strong> Amount paid (₦{computed.deposit.toLocaleString()}) exceeds the net term bill (₦{computed.netBilled.toLocaleString()}). Saving will mark this invoice <strong>Paid</strong> and record <strong>+₦{computed.overpaymentCredit.toLocaleString()}</strong> as school credit.
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => handleSave()}
              disabled={!canProceed || saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-primary/40 hover:bg-primary/10 disabled:opacity-40 text-primary font-black text-[10px] uppercase tracking-widest rounded-md"
            >
              {saving ? (
                <ArrowPathIcon className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheckIcon className="w-4 h-4" />
              )}
              {editingInvoiceId ? 'Update invoice' : 'Create invoice'}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={!canProceed || saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground font-black text-[10px] uppercase tracking-widest rounded-md shadow"
            >
              <DocumentTextIcon className="w-4 h-4" />
              Save &amp; print
            </button>
            {editingInvoiceId && (
              <button
                type="button"
                onClick={() => {
                  setEditingInvoiceId(null);
                  setLinkedInvoice(null);
                  setForm(makeBlank());
                }}
                className="inline-flex items-center gap-1 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-muted-foreground hover:text-foreground"
              >
                Cancel edit
              </button>
            )}
            {!editingInvoiceId && computed.balance > 0 && (
              <span className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-600 dark:text-emerald-400">
                <CheckBadgeIcon className="w-3 h-3" />
                {computed.revenueShareOn
                  ? `Rillcod will collect ₦${computed.balance.toLocaleString()}`
                  : `Total due ₦${computed.balance.toLocaleString()}`}
              </span>
            )}
          </div>
        </div>

        {/* Live preview */}
        <div className={`w-full lg:w-[460px] lg:flex-shrink-0 border-t lg:border-t-0 lg:border-l border-primary/20 bg-white/[0.02] p-4 sm:p-5 lg:self-start lg:sticky lg:top-6 space-y-3 ${mobilePane === 'form' ? 'hidden lg:block' : 'block'}`}>
          <ScaledIframePreview html={previewHtml} label="Live Invoice Preview" />
          <div className="flex flex-col sm:flex-row lg:flex-col gap-2">
            <button
              type="button"
              onClick={() => handleSave()}
              disabled={!canProceed || saving}
              className="w-full inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground font-black text-[10px] uppercase tracking-widest rounded-md shadow"
            >
              {saving ? (
                <ArrowPathIcon className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheckIcon className="w-4 h-4" />
              )}
              {editingInvoiceId ? 'Update invoice' : 'Create invoice'}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={!canProceed || saving}
              className="lg:hidden w-full inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 bg-card border border-border hover:bg-muted disabled:opacity-40 text-foreground font-black text-[10px] uppercase tracking-widest rounded-md"
            >
              <DocumentTextIcon className="w-4 h-4" />
              Save &amp; print
            </button>
          </div>
          <p className="text-[11px] text-center text-muted-foreground">
            Review the preview, then save — term billing links automatically.
          </p>
        </div>
      </div>

      {/* Sticky mobile action bar so Create/Update CTA is always reachable without scrolling 1400px */}
      <div className="lg:hidden sticky bottom-0 z-20 border-t border-primary/20 bg-card/95 backdrop-blur-md px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-2 shadow-lg">
        <div className="min-w-0">
          <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
            {computed.overpaymentCredit > 0 ? 'Credit Balance' : 'Balance Due'}
          </p>
          <p className="text-sm font-black text-foreground truncate">
            {computed.overpaymentCredit > 0
              ? `+₦${computed.overpaymentCredit.toLocaleString()}`
              : `₦${computed.balance.toLocaleString()}`}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMobilePane((p) => (p === 'form' ? 'preview' : 'form'))}
            className="min-h-10 px-3 py-2 bg-muted hover:bg-muted/80 text-foreground text-[10px] font-black uppercase tracking-widest rounded-lg border border-border"
          >
            {mobilePane === 'form' ? 'Preview' : 'Form'}
          </button>
          <button
            type="button"
            onClick={() => handleSave()}
            disabled={!canProceed || saving}
            className="min-h-10 inline-flex items-center gap-1.5 px-4 py-2 bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground text-[10px] font-black uppercase tracking-widest rounded-lg shadow"
          >
            {saving ? (
              <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ShieldCheckIcon className="w-3.5 h-3.5" />
            )}
            {editingInvoiceId ? 'Update' : 'Create'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── UI primitives ────────────────────────────────────────────────────

function Lbl({ children }: { children: React.ReactNode }) {
  return (
    <label className="block text-[10px] font-black text-muted-foreground uppercase tracking-widest mb-1.5">
      {children}
    </label>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: 'primary' | 'emerald';
}) {
  const valueColor =
    tone === 'primary'
      ? 'text-primary'
      : tone === 'emerald'
      ? 'text-emerald-600 dark:text-emerald-400'
      : 'text-foreground';
  return (
    <div>
      <p className="text-[9px] font-black text-muted-foreground uppercase tracking-widest">
        {label}
      </p>
      <p className={`text-xl font-black ${valueColor}`}>{value}</p>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  activeClass,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  activeClass: string;
}) {
  return (
    <label className="flex items-center gap-2 cursor-pointer group">
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={`w-10 h-6 rounded-full transition-all flex items-center px-1 ${
          checked ? activeClass : 'bg-muted'
        }`}
        aria-pressed={checked}
      >
        <div
          className={`w-4 h-4 rounded-full bg-card transition-all ${
            checked ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </button>
      <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest group-hover:text-foreground transition-colors">
        {label}
      </span>
    </label>
  );
}

export default SchoolInvoiceBuilderPanel;
