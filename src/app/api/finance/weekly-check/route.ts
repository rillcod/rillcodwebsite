/**
 * GET    /api/finance/weekly-check?term=2026/2027:2  the weekly numbers
 * POST   { school, note?, met_on? }                  record an owner who was met
 * PUT    { term, targets }                           change a term's targets
 * DELETE ?id=…                                       remove a meeting typed by mistake
 *
 * Admin only: it adds up every school's money.
 */
import { withRiver } from '@/lib/finance/load-river';
import { stillWithUs } from '@/lib/academic/standing';
import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isOwnOnlineSchool } from '@/lib/partnerships/proof-points';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import {
  buildWeeklyCheck,
  cleanTargets,
  nextActions,
  pickTerm,
  targetsFor,
  termKey,
  termWindow,
  lastSevenDays,
  type CheckInvoice,
  type CheckTerm,
} from '@/lib/finance/weekly-check';

export const dynamic = 'force-dynamic';

const TARGETS_KEY = 'weekly_check_targets';
/** Its own type: "meeting" is also written by live classes, which are not owners. */
const OWNER_MET = 'owner_met';
const IS_TERM = /^\d{4}\/\d{4}:[123]$/;

/** Today in Nigeria, which has no clock changes and is one hour ahead of UTC. */
const todayInLagos = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);

async function requireAdmin() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const db = createAdminClient() as any;
  const { data } = await db
    .from('portal_users')
    .select('id, full_name, role, is_active, is_deleted')
    .eq('id', user.id)
    .maybeSingle();
  if (!data || data.role !== 'admin' || data.is_active === false || data.is_deleted) return null;
  return { db, caller: data as { id: string; full_name: string | null } };
}

const refused = () => NextResponse.json({ error: 'Only an admin can open this page.' }, { status: 403 });

function parseTargets(raw: unknown): Record<string, object> {
  try {
    const v = JSON.parse(String(raw ?? '{}'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth) return refused();
  const { db } = auth;

  const today = todayInLagos();
  const week = lastSevenDays(today);
  const { data: termRows, error: termError } = await db
    .from('academic_terms')
    .select('academic_year, term_number, term_label, start_date, end_date')
    .order('start_date');
  if (termError) return NextResponse.json({ error: 'The school calendar could not be read.' }, { status: 500 });
  const terms = (termRows ?? []) as CheckTerm[];
  const term = pickTerm(terms, today, req.nextUrl.searchParams.get('term'));
  if (!term) return NextResponse.json({ error: 'Add the school terms to the calendar first.' }, { status: 409 });
  const window = termWindow(terms, term);

  const [schools, learners, invoices, payments, registers, met, saved] = await Promise.all([
    allRows(db.from('schools').select('id, name').not('is_deleted', 'is', true)),
    allRows(
      db
        .from('portal_users')
        .select('id, school_id')
        .eq('role', 'student')
        .eq('is_active', true)
        .not('is_deleted', 'is', true)
        .not('school_id', 'is', null),
    ),
    allRows(
      db
        .from('invoices')
        .select(
          'id, school_id, portal_user_id, stream, status, amount, original_amount, amount_paid, amount_remaining, due_date, created_at, items, metadata',
        ),
    ),
    allRows(
      db
        .from('payment_transactions')
        .select('id, amount')
        .in('payment_status', ['completed', 'success', 'paid'])
        .is('refunded_at', null)
        .gte('paid_at', window.from)
        .lt('paid_at', window.before),
    ),
    allRows(
      db
        .from('finance_workspace_records')
        .select('id, school_id, kind, row_count, payload')
        .in('kind', ['sbs_register', 'manual_receipts'])
        .eq('academic_year', term.academic_year.slice(0, 4))
        .eq('term_number', String(term.term_number))
        .is('deleted_at', null),
    ),
    db
      .from('crm_interactions')
      .select('id, contact_name, content, staff_name, created_at')
      .eq('type', OWNER_MET)
      .gte('created_at', `${week.from}T00:00:00+01:00`)
      .lte('created_at', `${week.to}T23:59:59+01:00`)
      .order('created_at', { ascending: false }),
    db.from('app_settings').select('value').eq('key', TARGETS_KEY).maybeSingle(),
  ]);

  // Half the numbers look like all of them, so a failed read stops the page.
  const failed = [schools, learners, invoices, payments, registers, met, saved].find((r: any) => r.error);
  if (failed) {
    console.error('[weekly-check]', (failed as any).error);
    return NextResponse.json({ error: 'The records could not be read. Try again.' }, { status: 500 });
  }

  const learnersBySchool = new Map<string, number>();
  for (const l of await stillWithUs<any>(db, (learners as any).data ?? [])) {
    learnersBySchool.set(l.school_id, (learnersBySchool.get(l.school_id) ?? 0) + 1);
  }

  // The register and the receipt list can hold the same families, so take the longer.
  const registerBySchool = new Map<string, number>();
  for (const r of (registers as any).data ?? []) {
    if (r.school_id) {
      // The documents write the price beside every learner. Only one with a receipt has paid.
      const paid = r.kind === 'manual_receipts' ? Object.values(r.payload ?? {}).filter((v: any) => String(v?.receiptNo ?? '').trim()).length : Number(r.row_count) || 0;
      registerBySchool.set(r.school_id, Math.max(registerBySchool.get(r.school_id) ?? 0, paid));
    }
  }

  const partners = ((schools as any).data ?? []).filter((s: any) => !isOwnOnlineSchool(s.name));
  const received = ((payments as any).data ?? []).reduce((n: number, p: any) => n + (Number(p.amount) || 0), 0);
  const check = buildWeeklyCheck({
    term,
    window,
    // Our own online school pays nobody, so it never needs a bill or a call.
    schools: partners,
    learnersBySchool,
    registerBySchool,
    invoices: (await withRiver<any>(db, (invoices as any).data ?? [])) as CheckInvoice[],
  });
  const targets = targetsFor(term.academic_year, term.term_number, parseTargets((saved as any).data?.value));
  const owners = (met as any).data ?? [];

  return NextResponse.json({
    today,
    week,
    term: { ...term, key: termKey(term.academic_year, term.term_number) },
    // From last year to the end of the plan; the calendar itself goes further back.
    terms: terms
      .filter((t) => t.start_date >= '2026-01-01' && t.start_date <= '2027-12-31')
      .map((t) => ({ key: termKey(t.academic_year, t.term_number), label: `${t.term_label} ${t.academic_year}` })),
    targets,
    received,
    owners,
    check,
    actions: nextActions(check, targets, owners.length, received),
    schoolNames: partners.map((s: any) => s.name).sort(),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth) return refused();
  const { db, caller } = auth;
  const body = await req.json().catch(() => ({}));
  const name = String(body.school ?? '').trim().slice(0, 160);
  if (!name) return NextResponse.json({ error: 'Type the name of the school.' }, { status: 400 });

  const today = todayInLagos();
  const metOn = /^\d{4}-\d{2}-\d{2}$/.test(String(body.met_on ?? '')) ? String(body.met_on) : today;
  if (Number.isNaN(new Date(`${metOn}T12:00:00+01:00`).getTime()) || metOn > today) {
    return NextResponse.json({ error: 'Choose today or an earlier day.' }, { status: 400 });
  }

  // A school already on the system keeps its own record; a new one is only a name.
  const { data: schools } = await db.from('schools').select('id, name').not('is_deleted', 'is', true);
  const known = (schools ?? []).find((s: any) => String(s.name).trim().toLowerCase() === name.toLowerCase());
  const { data, error } = await db
    .from('crm_interactions')
    .insert({
      contact_id: known?.id ?? `school:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      contact_type: 'school',
      contact_name: known?.name ?? name,
      type: OWNER_MET,
      direction: 'outbound',
      content: String(body.note ?? '').trim().slice(0, 1000) || 'Met the school owner.',
      staff_id: caller.id,
      staff_name: caller.full_name,
      created_at: `${metOn}T12:00:00+01:00`,
    })
    .select('id')
    .single();
  if (error) return NextResponse.json({ error: 'That meeting could not be saved.' }, { status: 500 });
  return NextResponse.json({ id: data.id }, { status: 201 });
}

export async function PUT(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth) return refused();
  const { db } = auth;
  const body = await req.json().catch(() => ({}));
  const key = String(body.term ?? '');
  const targets = cleanTargets(body.targets);
  if (!IS_TERM.test(key) || Object.keys(targets).length !== 3) {
    return NextResponse.json({ error: 'Each target needs a number above zero.' }, { status: 400 });
  }
  const { data: row, error: readError } = await db.from('app_settings').select('value').eq('key', TARGETS_KEY).maybeSingle();
  if (readError) return NextResponse.json({ error: 'The targets could not be read.' }, { status: 500 });
  const { error } = await db.from('app_settings').upsert(
    {
      key: TARGETS_KEY,
      value: JSON.stringify({ ...parseTargets(row?.value), [key]: targets }),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key' },
  );
  if (error) return NextResponse.json({ error: 'The targets could not be saved.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth) return refused();
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Which meeting?' }, { status: 400 });
  // Limited to this page's own entries, so it can never remove other contact history.
  const { error } = await auth.db.from('crm_interactions').delete().eq('id', id).eq('type', OWNER_MET);
  if (error) return NextResponse.json({ error: 'That meeting could not be removed.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
