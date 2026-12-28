import { isSchoolStreamInvoice } from '@/lib/finance/redact-invoice';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { classifyInvoiceStream, splitSchoolAmount, DEFAULT_COMMISSION_RATE } from '@/lib/finance/streams';
import { invoiceMoney, invoiceSheetHtml } from '@/lib/finance/templates/html/invoice-sheet';
import { buildSchoolInvoiceHTML } from '@/lib/finance/templates/html/school-invoice-html';
import { getParentLinkScope } from '@/lib/parents/links';
import { brandContact } from '@/config/brand';
import {
  loadInvoicePaymentAccounts,
  type InvoicePaymentAccount,
} from '@/lib/finance/invoice-payment-accounts';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

async function getCallerAndInvoice(req: NextRequest, invoiceId: string) {
  const supabase = await createServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;

  const admin = adminClient();
  const { data: profile } = await admin
    .from('portal_users')
    .select('id, role, school_id, email')
    .eq('id', user.id)
    .single();

  if (!profile) return null;

  const { data: invoice } = await admin
    .from('invoices')
    .select('*, portal_users!invoices_portal_user_id_fkey(id, full_name, email), schools(id, name, address, commission_rate)')
    .eq('id', invoiceId)
    .single();

  if (!invoice) return null;

  // Load the linked billing cycle. Some older invoices are only linked
  // from billing_cycles.invoice_id, so recover that relationship too.
  let cycle: any = null;
  const cycleSelect = 'id, owner_type, owner_school_id, school_id, term_label, items, rillcod_retain_amount, school_settlement_amount, due_date, period_start, period_end';
  if (invoice.billing_cycle_id) {
    const { data } = await admin
      .from('billing_cycles')
      .select(cycleSelect)
      .eq('id', invoice.billing_cycle_id)
      .single();
    cycle = data;
  }
  if (!cycle) {
    const { data } = await admin
      .from('billing_cycles')
      .select(cycleSelect)
      .eq('invoice_id', invoiceId)
      .maybeSingle();
    cycle = data;
  }

  const cycleSchoolId = cycle?.owner_school_id || cycle?.school_id || null;
  if (cycle?.id && !invoice.billing_cycle_id) invoice.billing_cycle_id = cycle.id;

  if (cycleSchoolId && (!invoice.school_id || !invoice.schools)) {
    invoice.school_id = invoice.school_id || cycleSchoolId;
    const { data: school } = await admin
      .from('schools')
      .select('id, name, address, commission_rate')
      .eq('id', cycleSchoolId)
      .maybeSingle();
    if (school) invoice.schools = school;
  }

  // Access control: admin sees all; school/teacher see their school(s)/cycle;
  // students see their own; parents see invoices billed to any linked child.
  if (profile.role === 'school' || profile.role === 'teacher') {
    const { getTeacherSchoolIds } = await import('@/lib/auth-utils');
    const schoolIds =
      profile.role === 'teacher'
        ? await getTeacherSchoolIds(profile.id, profile.school_id ?? null)
        : profile.school_id
          ? [profile.school_id]
          : [];
    const schoolMatches =
      schoolIds.length > 0 &&
      ((invoice.school_id && schoolIds.includes(invoice.school_id)) ||
        (cycleSchoolId && schoolIds.includes(cycleSchoolId)));
    if (!schoolMatches) return null;
    // Being in the right school is not enough: this endpoint renders a COMPLETE
    // invoice document. For a family invoice that means the parent's name and the
    // amount Rillcod charged them — the margin over what the school is billed.
    if (profile.role === 'school' && !isSchoolStreamInvoice(invoice)) return null;
  }
  if (profile.role === 'student' && invoice.portal_user_id !== profile.id) return null;
  if (profile.role === 'parent') {
    if (!invoice.portal_user_id) return null;
    const { studentUserIds } = await getParentLinkScope(admin as any, {
      id: profile.id,
      email: profile.email || undefined,
    });
    if (!studentUserIds.includes(invoice.portal_user_id) && invoice.portal_user_id !== profile.id) return null;
  }

  return { profile, invoice, cycle };
}

// GET /api/invoices/[id]/pdf — returns printable HTML invoice page.
// Two distinct layouts depending on stream:
//   • SCHOOL — bold indigo header, term / cycle breakdown, retain
//     & settlement block, aggregate of student line items.
//   • INDIVIDUAL — clean neutral header, learner bill-to, single
//     payment prompt with bank-transfer proof upload hint.
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id: invoiceId } = await context.params;
  const ctx = await getCallerAndInvoice(req, invoiceId);
  if (!ctx) return NextResponse.json({ error: 'Not found or forbidden' }, { status: 404 });

  const { invoice, cycle } = ctx;
  const cycleIsSchool = cycle?.owner_type === 'school' || Boolean(cycle?.owner_school_id);
  const stream = cycleIsSchool
    ? 'school'
    : classifyInvoiceStream({
        ...invoice,
        billing_cycle_id: invoice.billing_cycle_id ?? cycle?.id ?? null,
      });

  let paymentAccounts: InvoicePaymentAccount[];
  try {
    paymentAccounts = await loadInvoicePaymentAccounts(adminClient(), invoice, 1);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Payment instructions could not be loaded.' },
      { status: 409 },
    );
  }
  const payToAccount = paymentAccounts[0] ?? null;
  const expectsBankDetails = !invoice.metadata?.payment_method || invoice.metadata.payment_method === 'bank_transfer';
  if (expectsBankDetails && !payToAccount) {
    return NextResponse.json(
      { error: 'No active Rillcod payment account is available. Add an account or edit the invoice before creating its PDF.' },
      { status: 409 },
    );
  }

  // School builder invoices (stream=school, no billing cycle) use the builder HTML template.
  // Billing-cycle school invoices (cycle present) use the cycle-breakdown template.
  const html = stream === 'school'
    ? (cycle
        ? renderSchoolInvoiceHtml(invoice, cycle, payToAccount)
        : renderSchoolBuilderInvoiceHtml(invoice, payToAccount))
    : renderIndividualInvoiceHtml(invoice, payToAccount);

  return new NextResponse(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Invoice-Number': invoice.invoice_number ?? `INV-${invoiceId.slice(0, 8).toUpperCase()}`,
      'X-Invoice-Stream': stream,
    },
  });
}

// ──────────────────────────────────────────────────────────────
// SCHOOL BUILDER TEMPLATE (direct school invoice, no billing cycle)
// Reconstructs buildSchoolInvoiceHTML params from stored line items.
// ──────────────────────────────────────────────────────────────
function renderSchoolBuilderInvoiceHtml(invoice: any, payToAcc: InvoicePaymentAccount | null): string {
  type Item = { description?: string; quantity?: number; unit_price?: number; total?: number };
  const rawItems: Item[] = Array.isArray(invoice.items) ? invoice.items : [];

  const commissionItem = rawItems.find((it) =>
    String(it.description ?? '').toLowerCase().includes('commission'),
  );
  const depositItem = rawItems.find((it) =>
    String(it.description ?? '').toLowerCase().includes('deposit'),
  );

  // All items that are not commission/deposit adjustments are programme line items
  const progItems = rawItems.filter(
    (it) =>
      !String(it.description ?? '').toLowerCase().includes('commission') &&
      !String(it.description ?? '').toLowerCase().includes('deposit'),
  );

  const isFixed = progItems.length === 1 && String(progItems[0]?.description ?? '').toLowerCase().includes('package');
  const isTiered = !isFixed && progItems.length > 1;

  // Tier rows for multi-tier invoices
  const tiers = isTiered
    ? progItems.map((it) => ({
        label: String(it.description ?? 'Students').split('—')[0]?.trim() ?? 'Students',
        count: Number(it.quantity ?? 0),
        rate: Number(it.unit_price ?? 0),
        total: Number(it.total ?? 0),
      }))
    : undefined;

  const firstItem = progItems[0] ?? {};
  const count = Number(firstItem.quantity ?? 0);
  const ratePerChild = isFixed ? 0 : Number(firstItem.unit_price ?? 0);
  const fixedPrice = isFixed ? Number(firstItem.unit_price ?? 0) : 0;
  const subtotal = isTiered
    ? progItems.reduce((s, it) => s + Number(it.total ?? 0), 0)
    : Number(firstItem.total ?? 0);
  const revenueShareOn = !!commissionItem;
  const schoolShare = commissionItem ? Math.abs(Number(commissionItem.total ?? 0)) : 0;
  const deposit = depositItem ? Math.abs(Number(depositItem.total ?? 0)) : 0;
  const rillcodShare = subtotal - schoolShare;
  const pctMatch = String(commissionItem?.description ?? '').match(/\((\d+)%\)/);
  const quotaPct = pctMatch ? 100 - parseInt(pctMatch[1]) : 75;

  const fmtDate = (d: string) =>
    new Date(d).toLocaleDateString('en-NG', { year: 'numeric', month: 'long', day: 'numeric' });

  return buildSchoolInvoiceHTML({
    sch: { name: invoice.schools?.name || 'Partner School' },
    isFixed,
    isTiered,
    tiers,
    count,
    ratePerChild,
    fixedPrice,
    quotaPct,
    subtotal,
    deposit,
    rillcodShare,
    schoolShare,
    balance: Number(invoice.amount),
    revenueShareOn,
    dateStr: fmtDate(invoice.created_at),
    dueStr: invoice.due_date ? fmtDate(invoice.due_date) : '—',
    docRef: invoice.invoice_number,
    payToAcc,
    showRevenueShare: revenueShareOn,
    showWhatsapp: false,
    paymentMethod: invoice.metadata?.payment_method,
    notes: invoice.notes || '',
    currency: invoice.currency,
  });
}

type StatusTone = 'good' | 'late' | 'waiting';
const statusOf = (invoice: any): { status: string; statusTone: StatusTone } => {
  const words = String(invoice.status || 'issued').replace(/_/g, ' ');
  return { status: words.charAt(0).toUpperCase() + words.slice(1), statusTone: invoice.status === 'paid' ? 'good' : invoice.status === 'overdue' ? 'late' : 'waiting' };
};
const longDate = (value: unknown, none: string) =>
  value ? new Date(String(value)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : none;

/** One learner's or family's invoice. */
function renderIndividualInvoiceHtml(invoice: any, payToAcc: InvoicePaymentAccount | null): string {
  const money = invoiceMoney(invoice.currency);
  const amount = Number(invoice.amount);
  const items: any[] = Array.isArray(invoice.items) ? invoice.items : [];
  return invoiceSheetHtml({
    title: 'Invoice',
    number: invoice.invoice_number ?? `INV-${String(invoice.id).slice(0, 8).toUpperCase()}`,
    ...statusOf(invoice),
    billTo: { name: invoice.portal_users?.full_name ?? 'Student', lines: [invoice.portal_users?.email] },
    facts: [{ label: 'Date', value: longDate(invoice.created_at, 'Not given') }, { label: 'Due', value: longDate(invoice.due_date, 'Not given') }],
    columns: ['Description', 'Qty', 'Unit price', 'Total'],
    rows: items.map((item) => {
      const quantity = item.quantity ?? 1;
      const price = Number(item.unit_price ?? 0);
      return { name: item.description ?? '', cells: [String(quantity), money(price), money(quantity * price)] };
    }),
    sums: [],
    total: { label: 'Amount to pay', value: money(amount) },
    account: payToAcc,
    message: `Paid by bank transfer? Sign in to your Rillcod page and add your receipt under Invoices and Payments, or send it to ${brandContact.email} with the invoice number. We confirm within 24 hours.`,
    notes: invoice.notes,
    buttons: true,
  });
}

/** A school's term invoice: every learner billed, then how the fee is shared. */
function renderSchoolInvoiceHtml(invoice: any, cycle: any, payToAcc: InvoicePaymentAccount | null): string {
  const school = invoice.schools as any;
  const money = invoiceMoney(invoice.currency);
  const amount = Number(invoice.amount);
  const commissionRate = Number(school?.commission_rate ?? DEFAULT_COMMISSION_RATE);
  const split = splitSchoolAmount(amount, commissionRate);
  const retain = cycle?.rillcod_retain_amount != null ? Number(cycle.rillcod_retain_amount) : split.rillcodRetain;
  const settle = cycle?.school_settlement_amount != null ? Number(cycle.school_settlement_amount) : split.schoolSettlement;
  const items: any[] = Array.isArray(cycle?.items) ? cycle.items : Array.isArray(invoice.items) ? invoice.items : [];
  const itemAmount = (item: any) => {
    const qty = Number(item.quantity ?? item.qty ?? 1) || 1;
    return Number(item.total ?? item.amount ?? (Number(item.unit_price ?? 0) * qty)) || 0;
  };
  // A column nobody filled in only takes space.
  const numbered = items.some((item) => item.invoice_number);
  const tracked = items.some((item) => item.status);
  return invoiceSheetHtml({
    title: 'School Invoice',
    number: invoice.invoice_number ?? `INV-SCH-${String(invoice.id).slice(0, 8).toUpperCase()}`,
    ...statusOf(invoice),
    billTo: { name: school?.name ?? 'Partner School', lines: [school?.address] },
    facts: [
      { label: 'Term', value: cycle?.term_label || invoice.metadata?.term_label || 'This term' },
      { label: 'Date', value: longDate(invoice.created_at, 'Not given') },
      { label: 'Due', value: longDate(cycle?.due_date || invoice.due_date, 'Before next term') },
      ...(items.length ? [{ label: 'Lines billed', value: String(items.length) }] : []),
    ],
    columns: ['Learner or description', ...(numbered ? ['Invoice'] : []), ...(tracked ? ['Status'] : []), 'Amount'],
    rows: items.map((item) => ({
      name: item.student_name ?? item.description ?? 'Student',
      cells: [...(numbered ? [item.invoice_number ?? ''] : []), ...(tracked ? [item.status ?? ''] : []), money(itemAmount(item))],
    })),
    sums: [],
    total: { label: 'Total for the term', value: money(amount) },
    shares: [
      { label: `Rillcod Technologies (${commissionRate}%)`, value: money(retain) },
      { label: 'School keeps', value: money(settle) },
    ],
    account: payToAcc,
    notes: invoice.notes,
    buttons: true,
  });
}
