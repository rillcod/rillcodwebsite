import { billingDocsDb } from '@/lib/billing/docs-auth';
import { termOfDate } from '@/lib/finance/extract-finance-rows';
import { billTerm, dateTerm } from '@/lib/finance/invoice-term';
import { deriveSchoolPricingFromInvoice } from '@/lib/billing/derive-school-pricing';
import { loadStandings } from '@/lib/academic/standing';
import { getSessionBoundary, shouldReplaceRosterRow, type StudentSessionStatus } from '@/lib/academic/session-scope';
import { allRows, fetchAllSupabaseRows } from '@/lib/supabase/fetch-all-rows';

export type BillingDocsStudent = {
  id: string;
  full_name: string;
  section_class: string | null;
  /** Academic class level (e.g. Basic 5, JSS 1) — portal_users.grade */
  grade: string | null;
  email: string | null;
  class_id?: string | null;
  is_active?: boolean;
  session_status?: StudentSessionStatus;
};

export type BillingDocsClassOption = {
  id: string;
  name: string;
  status: string | null;
  student_count: number;
};

export type BillingDocsInvoice = {
  portal_user_id: string | null;
  amount: number;
  currency: string;
  status: string;
  due_date: string | null;
};

export type BillingDocsReceipt = {
  id: string;
  receipt_number: string;
  amount: number;
  issued_at: string;
  /** Canonical FK on receipts — portal student id */
  student_id: string | null;
  /** Alias of student_id for payment-register maps keyed by portal user */
  portal_user_id: string | null;
  metadata?: { payment_method?: string } | null;
};

export type BillingDocsAttendanceStudent = {
  student_id: string;
  full_name: string;
  section_class: string;
  grade: string;
  sessions: string[];
};

export type LinkedSchoolInvoice = {
  id: string;
  invoice_number: string;
  amount: number;
  currency: string;
  status: string;
  due_date?: string | null;
  payment_link?: string | null;
  items: Array<{ description?: string; quantity?: number; unit_price?: number; total?: number }>;
  metadata?: {
    term_label?: string;
    academic_year?: number;
    term_number?: number;
    payment_method?: string;
    commission_rate?: number;
    pay_to_account_id?: string;
  } | null;
};

export type BillingDocsSchool = {
  id: string;
  name: string;
  rillcod_quota_percent?: number | null;
  commission_rate?: number | null;
};

/** Classify a school's students (active, and optionally historical/archived class & term records). */
async function loadClassifiedSchoolStudents(
  schoolId: string,
  options?: {
    includeHistorical?: boolean;
    academicYear?: string | null;
    termNumber?: string | null;
    classId?: string | null;
  },
): Promise<{ students: BillingDocsStudent[]; classes: BillingDocsClassOption[] }> {
  const db = billingDocsDb();
  const boundary = getSessionBoundary();
  const includeHistorical = Boolean(options?.includeHistorical || options?.classId);
  const selectedClassId = options?.classId?.trim() || null;

  const termLabelMap: Record<string, string> = { '1': 'First Term', '2': 'Second Term', '3': 'Third Term' };
  const targetTermLabel = options?.termNumber ? termLabelMap[String(options.termNumber)] ?? null : null;
  const rawYear = options?.academicYear?.trim() || null;
  const targetPeriod = rawYear
    ? (rawYear.includes('/') ? rawYear : `${rawYear}/${Number(rawYear) + 1}`)
    : null;
  const isHistoricalPeriodRequested = Boolean(
    targetPeriod && (targetPeriod !== boundary.periodLabel || (targetTermLabel && targetTermLabel !== boundary.termLabel)),
  );
  const effectiveIncludeHistorical = includeHistorical || isHistoricalPeriodRequested;

  let stuQuery = db
    .from('portal_users')
    .select('id, full_name, section_class, grade, email, class_id, is_active, created_at, metadata, enrollment_type')
    .eq('role', 'student')
    .eq('school_id', schoolId)
    .order('full_name');
  if (!effectiveIncludeHistorical) {
    stuQuery = stuQuery.eq('is_active', true);
  }

  const [stuRes, classesRes, reportsRes, targetTermRowRes] = await Promise.all([
    allRows(stuQuery),
    db
      .from('classes')
      .select('id, name, status')
      .eq('school_id', schoolId)
      .order('name'),
    effectiveIncludeHistorical && (targetTermLabel || targetPeriod)
      ? (() => {
          let q = db
            .from('student_progress_reports')
            .select('student_id, student_name, student_grade, section_class, report_term, report_period')
            .eq('school_id', schoolId)
            .order('updated_at', { ascending: false })
            .limit(2000);
          if (targetTermLabel) q = q.eq('report_term', targetTermLabel);
          if (targetPeriod) q = q.eq('report_period', targetPeriod);
          return allRows(q);
        })()
      : Promise.resolve({ data: [] as any[], error: null }),
    isHistoricalPeriodRequested && targetPeriod && options?.termNumber
      ? db
          .from('academic_terms')
          .select('id')
          .eq('academic_year', targetPeriod)
          .eq('term_number', Number(options.termNumber))
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null as { id?: string } | null }),
  ]);

  if (stuRes.error) throw new Error(stuRes.error.message);
  const standings = await loadStandings(db, (stuRes.data ?? []) as any[]);
  const targetTermId = (targetTermRowRes.data as { id?: string } | null)?.id ?? null;
  const rawClasses = (classesRes.data ?? []) as Array<{ id: string; name: string; status: string | null }>;
  const classIds = rawClasses.map((c) => c.id);
  const classNameById = new Map(rawClasses.map((c) => [c.id, c.name]));
  const classByStudent = new Map(((stuRes.data ?? []) as any[]).map((s) => [s.id, s.class_id]));

  const rosterByStudent = new Map<string, { class_id?: string | null; status?: string | null; term_id?: string | null; started_at?: string | null; ended_at?: string | null; reinstated_at?: string | null }>();
  const studentIdsInClass = new Map<string, Set<string>>();
  /** Who was on the register of the term asked for, and in which class. */
  const inAskedTerm = new Map<string, string | null>();
  for (const s of (stuRes.data ?? []) as any[]) {
    if (s.class_id) {
      if (!studentIdsInClass.has(s.class_id)) studentIdsInClass.set(s.class_id, new Set());
      studentIdsInClass.get(s.class_id)!.add(s.id);
    }
  }

  if (classIds.length > 0) {
    const { data: rosterRows } = await fetchAllSupabaseRows<any>((from, to) =>
      (db as any)
        .from('class_term_rosters')
        .select('student_id, class_id, status, term_id, started_at, ended_at, reinstated_at')
        .in('class_id', classIds)
        .range(from, to),
    );
    for (const r of (rosterRows ?? []) as any[]) {
      if (!r?.student_id) continue;
      if (targetTermId && r.term_id === targetTermId && r.status !== 'withdrawn') inAskedTerm.set(r.student_id, r.class_id ?? null);
      if (r.class_id) {
        if (!studentIdsInClass.has(r.class_id)) studentIdsInClass.set(r.class_id, new Set());
        studentIdsInClass.get(r.class_id)!.add(r.student_id);
      }
      const existing = rosterByStudent.get(r.student_id);
      const liveCid = classByStudent.get(r.student_id);
      if (shouldReplaceRosterRow(existing, r, liveCid)) {
        rosterByStudent.set(r.student_id, r);
      }
    }
  }

  // Map historical term report grade/section so old-term statements reflect the class the student was in then
  const reportByStudentId = new Map<string, { student_name?: string | null; student_grade?: string | null; section_class?: string | null }>();
  for (const rep of (reportsRes.data ?? []) as any[]) {
    if (rep.student_id && !reportByStudentId.has(rep.student_id)) {
      reportByStudentId.set(rep.student_id, {
        student_name: rep.student_name ?? null,
        student_grade: rep.student_grade ?? null,
        section_class: rep.section_class ?? null,
      });
    }
  }

  const byId = new Map<string, BillingDocsStudent>();
  for (const s of (stuRes.data ?? []) as any[]) {
    const ar = rosterByStudent.get(s.id) ?? null;
    const rep = reportByStudentId.get(s.id);
    const effectiveClassId = selectedClassId && studentIdsInClass.get(selectedClassId)?.has(s.id)
      ? selectedClassId
      : (s.class_id ?? ar?.class_id ?? null);
    byId.set(s.id, {
      id: s.id,
      full_name: s.full_name,
      section_class: rep?.section_class || s.section_class || (effectiveClassId ? classNameById.get(effectiveClassId) ?? null : null),
      grade: rep?.student_grade || s.grade,
      email: s.email,
      class_id: effectiveClassId,
      is_active: s.is_active !== false,
      session_status: standings.get(s.id),
    });
  }

  // Pull any historical students who have a term report for this school/term but left or transferred out of portal_users
  if (effectiveIncludeHistorical) {
    for (const [sid, rep] of reportByStudentId.entries()) {
      if (byId.has(sid)) continue;
      const name = String(rep.student_name || '').trim();
      if (!name) continue;
      byId.set(sid, {
        id: sid,
        full_name: name,
        section_class: rep.section_class ?? null,
        grade: rep.student_grade ?? null,
        email: null,
        class_id: null,
        is_active: false,
        session_status: 'confirmed_current',
      });
    }
  }

  // When reversing to a historical term, mark students who had reports or roster rows in that term as confirmed
  if (isHistoricalPeriodRequested) {
    for (const [sid, stu] of byId.entries()) {
      const hadReport = reportByStudentId.has(sid);
      const hadRosterInTerm = inAskedTerm.has(sid);
      if (hadReport || hadRosterInTerm) {
        stu.session_status = 'confirmed_current';
        const then = inAskedTerm.get(sid);
        if (then && !selectedClassId) stu.class_id = then;
      }
    }
  }

  let students = Array.from(byId.values());
  // Each term has its own learners. Everybody else shows only when a person asks for them, or opens one class.
  if (!includeHistorical) {
    students = isHistoricalPeriodRequested
      ? students.filter((s) => reportByStudentId.has(s.id) || inAskedTerm.has(s.id))
      : students.filter((s) => s.session_status !== 'withdrawn');
  }
  if (selectedClassId) {
    const allowedIds = studentIdsInClass.get(selectedClassId) ?? new Set<string>();
    const targetClassName = (classNameById.get(selectedClassId) ?? '').trim().toLowerCase();
    students = students.filter(
      (s) =>
        allowedIds.has(s.id) ||
        s.class_id === selectedClassId ||
        (targetClassName && (s.section_class || '').trim().toLowerCase() === targetClassName),
    );
  }
  students.sort((a, b) => a.full_name.localeCompare(b.full_name));

  const classes: BillingDocsClassOption[] = rawClasses.map((c) => ({
    id: c.id,
    name: c.name,
    status: c.status ?? null,
    student_count: studentIdsInClass.get(c.id)?.size ?? 0,
  }));

  return { students, classes };
}

/** Payment-register payload: students (active or historical) + school classes + per-student invoices/receipts. */
export async function loadPaymentRegisterData(
  schoolId: string,
  options?: {
    includeHistorical?: boolean;
    academicYear?: string | null;
    termNumber?: string | null;
    classId?: string | null;
  },
) {
  const db = billingDocsDb();
  const [{ students, classes }, invRes, recRes] = await Promise.all([
    loadClassifiedSchoolStudents(schoolId, options),
    db
      .from('invoices')
      .select('portal_user_id, amount, currency, status, due_date, metadata, created_at')
      .eq('school_id', schoolId)
      .not('portal_user_id', 'is', null),
    db
      .from('receipts')
      .select('id, receipt_number, amount, issued_at, student_id, metadata')
      .eq('school_id', schoolId),
  ]);

  if (invRes.error) throw new Error(invRes.error.message);
  if (recRes.error) throw new Error(recRes.error.message);
  // A bill or receipt from another term must never mark a learner as paid in this one.
  const asked = options?.academicYear && options.termNumber ? `${String(options.academicYear).slice(0, 4)}-${options.termNumber}` : null;

  return {
    students,
    classes,
    invoices: ((invRes.data ?? []) as any[]).filter((i) => !asked || billTerm(i) === asked).map(({ metadata: _, created_at: __, ...i }) => ({
      ...i,
      currency: i.currency ?? 'NGN',
      amount: Number(i.amount) || 0,
    })) as BillingDocsInvoice[],
    receipts: ((recRes.data ?? []) as any[]).filter((r) => !asked || dateTerm(r.issued_at) === asked).map((r) => ({
      id: r.id,
      receipt_number: r.receipt_number,
      amount: Number(r.amount) || 0,
      issued_at: r.issued_at,
      student_id: r.student_id ?? null,
      portal_user_id: r.student_id ?? null,
      metadata: r.metadata ?? null,
    })) as BillingDocsReceipt[],
  };
}

/** Attendance roster payload scoped to one school + date window. */
export async function loadAttendanceRosterData(schoolId: string, dateFrom: string, dateTo: string) {
  const db = billingDocsDb();
  // attendance.student_id → students(id); attendance.user_id → portal_users(id).
  // Live data is keyed on user_id (portal). Hint the FK or PostgREST cannot resolve the join.
  const { data, error } = await allRows(db
    .from('attendance')
    .select(`
      user_id, status,
      class_sessions!attendance_session_id_fkey(session_date, classes!class_sessions_class_id_fkey(name, school_id)),
      portal_users!attendance_user_id_fkey(full_name, section_class, grade, school_id)
    `)
    .eq('status', 'present')
    .not('user_id', 'is', null)
    .eq('class_sessions.classes.school_id', schoolId)
    .gte('class_sessions.session_date', dateFrom)
    .lte('class_sessions.session_date', dateTo));

  if (error) throw new Error(error.message);

  const byStudent: Record<string, BillingDocsAttendanceStudent> = {};
  for (const row of (data ?? []) as any[]) {
    const uid = row.user_id as string | null;
    if (!uid || !row.portal_users || !row.class_sessions) continue;
    if (row.portal_users.school_id && row.portal_users.school_id !== schoolId) continue;
    if (!byStudent[uid]) {
      byStudent[uid] = {
        student_id: uid,
        full_name: row.portal_users.full_name ?? '—',
        section_class: row.portal_users.section_class ?? '—',
        grade: row.portal_users.grade ?? '—',
        sessions: [],
      };
    }
    const d = row.class_sessions?.session_date;
    if (d && !byStudent[uid].sessions.includes(d)) byStudent[uid].sessions.push(d);
  }

  return Object.values(byStudent).sort((a, b) => a.full_name.localeCompare(b.full_name));
}

export async function loadLinkedSchoolInvoice(schoolId: string, academicYear: string, termNumber: string) {
  const {
    invoiceMatchesAcademicPeriod,
    isActiveInvoice,
    isSchoolStreamInvoice,
    reportPeriodFromFinanceKeys,
  } = await import('@/lib/school-reports/invoice-match');
  const db = billingDocsDb();
  const period = reportPeriodFromFinanceKeys(academicYear, termNumber);
  const { data, error } = await db
    .from('invoices')
    .select(
      'id, invoice_number, amount, currency, status, due_date, payment_link, items, metadata, stream, portal_user_id, school_id, billing_cycles!invoices_billing_cycle_id_fkey(term_label,term_start_date)',
    )
    .eq('school_id', schoolId)
    .not('status', 'eq', 'cancelled')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  const match = (data ?? [])
    .filter(isSchoolStreamInvoice)
    .filter(isActiveInvoice)
    .find((row) => invoiceMatchesAcademicPeriod(row, period));
  return (match as LinkedSchoolInvoice | null) ?? null;
}

export async function loadBillingDocsBootstrap() {
  const db = billingDocsDb();
  const [schoolsRes, banksRes, overdueRes] = await Promise.all([
    db
      .from('schools')
      .select('id, name, rillcod_quota_percent, commission_rate')
      .order('name'),
    db
      .from('payment_accounts')
      .select('*')
      .eq('is_active', true)
      .is('school_id', null)
      .order('created_at', { ascending: false }),
    db
      .from('invoices')
      .select('id, invoice_number, amount, currency, due_date, school_id, schools(name)')
      .eq('stream', 'school')
      .eq('status', 'sent')
      .lt('due_date', new Date().toISOString().slice(0, 10))
      .order('due_date')
      .limit(8),
  ]);

  if (schoolsRes.error) throw new Error(schoolsRes.error.message);
  if (banksRes.error) throw new Error(banksRes.error.message);
  // overdue is best-effort
  const overdue = ((overdueRes.data ?? []) as any[]).map((inv) => ({
    id: inv.school_id as string,
    name: inv.schools?.name ?? 'Unknown School',
    invoice_number: inv.invoice_number as string,
    amount: Number(inv.amount) || 0,
    currency: (inv.currency as string) ?? 'NGN',
    due_date: inv.due_date as string,
    daysOverdue: Math.floor((Date.now() - new Date(inv.due_date).getTime()) / 86400000),
  }));

  return {
    schools: (schoolsRes.data ?? []) as BillingDocsSchool[],
    bankAccounts: banksRes.data ?? [],
    overdueSchools: overdue,
  };
}

/** Active confirmed current-session student headcount for a partner school. */
export async function loadSchoolStudentCount(schoolId: string): Promise<number> {
  const { students } = await loadClassifiedSchoolStudents(schoolId);
  return students.filter((s) => s.session_status === 'confirmed_current').length;
}

/**
 * Builder context: student count + session breakdown + linked term invoice + derived pricing.
 * academicYear / termNumber optional — when omitted, only count is returned.
 */
export async function loadSchoolInvoiceContext(
  schoolId: string,
  academicYear?: string | null,
  termNumber?: string | null,
) {
  const { students: classified } = await loadClassifiedSchoolStudents(schoolId);
  const confirmedStudentCount = classified.filter((s) => s.session_status === 'confirmed_current').length;
  const unconfirmedStudentCount = classified.filter((s) => s.session_status === 'carryover_unconfirmed').length;
  const totalActiveStudentCount = classified.length;
  const studentCount = confirmedStudentCount;
  let linkedInvoice: LinkedSchoolInvoice | null = null;
  if (academicYear && termNumber) {
    linkedInvoice = await loadLinkedSchoolInvoice(schoolId, academicYear, termNumber);
  }
  return {
    studentCount,
    confirmedStudentCount,
    unconfirmedStudentCount,
    totalActiveStudentCount,
    linkedInvoice,
    pricing: deriveSchoolPricingFromInvoice(linkedInvoice),
    billingRate: await loadResolvedBillingRate(schoolId),
  };
}

export type ResolvedRateForBuilder = {
  rate: number;
  source: 'agreed_terms' | 'legacy_school_rate' | 'legacy_default';
  provisional: boolean;
  /** One sentence naming where the number came from, for the builder to show. */
  note: string;
};

/**
 * Rillcod's share for this school, resolved the one way every billing surface
 * resolves it.
 *
 * The invoice builder used to prefill from
 * `rillcod_quota_percent ?? commission_rate ?? DEFAULT`. Every school row holds
 * `rillcod_quota_percent = 0`, and `??` treats 0 as a value rather than a gap —
 * so the builder prefilled Rillcod's share as 0% and handed the school the whole
 * invoice. Reading through `resolveBillingRate` removes the guess: agreed terms
 * win, a flat rate is correctly 100 rather than 0, and a legacy fallback is
 * labelled as provisional instead of passing for a decision.
 */
export async function loadResolvedBillingRate(schoolId: string): Promise<ResolvedRateForBuilder | null> {
  try {
    const db = billingDocsDb();
    const { data: school } = await db
      .from('schools')
      .select('id, name, commission_rate')
      .eq('id', schoolId)
      .maybeSingle();
    if (!school) return null;

    const { resolveBillingRate } = await import('@/lib/partnerships/billing-rate');
    const resolved = await resolveBillingRate(db as any, school as any);

    const note =
      resolved.source === 'agreed_terms'
        ? resolved.terms?.rillcod_share_percent == null
          ? 'From agreed terms: a flat rate, so the whole amount is Rillcod’s.'
          : 'From the agreed partnership terms for this school.'
        : resolved.source === 'legacy_school_rate'
          ? 'Provisional — this school has no agreed terms, so its legacy rate is being used.'
          : 'Provisional — no agreed terms and no school rate, so the old default is being used.';

    return { rate: resolved.rate, source: resolved.source, provisional: resolved.provisional, note };
  } catch (err) {
    // A prefill is a convenience. If the rate cannot be resolved the builder
    // still opens, with the field empty for a person to fill in deliberately.
    console.warn('[billing-docs] could not resolve the billing rate:', err);
    return null;
  }
}

export interface CollectionDirectoryStudent {
  id: string;
  portal_user_id: string | null;
  full_name: string;
  grade: string | null;
  section_class: string | null;
  historical_grade: string | null;
  historical_section: string | null;
  source: 'active_portal' | 'old_session_report' | 'inactive_alumni' | 'registration_only';
  is_active: boolean;
  has_term_report: boolean;
  existing_receipt_no: string | null;
  existing_amount: number | null;
  existing_paid_on?: string | null;
}

/**
 * Intelligent school collection directory — spans active students, inactive/left-school
 * alumni, historical progress-report learners for the chosen term/session, and
 * registration-only records, plus any existing receipts & agreed Rillcod % rate.
 */
export async function loadCollectionDirectoryData(
  schoolId: string,
  academicYear?: string | null,
  termNumber?: string | null,
) {
  const db = billingDocsDb();
  const termMap: Record<string, string> = {
    '1': 'First Term',
    '2': 'Second Term',
    '3': 'Third Term',
  };
  const targetTermLabel = termNumber ? (termMap[String(termNumber)] || '') : '';
  const targetPeriod = academicYear
    ? (String(academicYear).includes('/') ? String(academicYear) : `${academicYear}/${Number(academicYear) + 1}`)
    : '';

  const [schoolRes, portalRes, regStudentsRes, receiptsRes, reportsRes, billingRate] = await Promise.all([
    db.from('schools').select('id, name').eq('id', schoolId).maybeSingle(),
    allRows(db
      .from('portal_users')
      .select('id, full_name, grade, section_class, is_active')
      .eq('role', 'student')
      .eq('school_id', schoolId)
      .order('full_name')
      .limit(2000)),
    allRows(db
      .from('students')
      .select('id, user_id, full_name, grade_level, status')
      .eq('school_id', schoolId)
      .order('full_name')
      .limit(2000)),
    db
      .from('receipts')
      .select('id, receipt_number, amount, student_id, issued_at')
      .eq('school_id', schoolId)
      .order('issued_at', { ascending: false })
      .limit(2000),
    targetTermLabel || targetPeriod
      ? (() => {
          let q = db
            .from('student_progress_reports')
            .select('student_id, student_name, student_grade, section_class, report_term, report_period')
            .eq('school_id', schoolId)
            .order('updated_at', { ascending: false })
            .limit(2000);
          if (targetTermLabel) q = q.eq('report_term', targetTermLabel);
          if (targetPeriod) q = q.eq('report_period', targetPeriod);
          return allRows(q);
        })()
      : Promise.resolve({ data: [] as any[], error: null }),
    loadResolvedBillingRate(schoolId),
  ]);

  // A receipt from another term must never fill this term's list.
  const wantedYear = academicYear ? String(academicYear).slice(0, 4) : null;
  const receiptByPortalId = new Map<string, { receipt_number: string; amount: number; paid_on: string | null }>();
  for (const r of (receiptsRes.data ?? []) as any[]) {
    const sid = r.student_id;
    const paidOn = r.issued_at ? String(r.issued_at).slice(0, 10) : null;
    if (wantedYear && termNumber) {
      const place = paidOn ? termOfDate(paidOn) : null;
      if (!place || place.year !== wantedYear || place.term !== String(termNumber)) continue;
    }
    if (sid && !receiptByPortalId.has(sid)) {
      receiptByPortalId.set(sid, {
        receipt_number: String(r.receipt_number || ''),
        amount: Number(r.amount) || 0,
        paid_on: paidOn,
      });
    }
  }

  const reportByPortalId = new Map<string, { student_name?: string | null; student_grade?: string | null; section_class?: string | null }>();
  const orphanReportRows: any[] = [];
  for (const rep of (reportsRes.data ?? []) as any[]) {
    if (rep.student_id) {
      if (!reportByPortalId.has(rep.student_id)) {
        reportByPortalId.set(rep.student_id, {
          student_name: rep.student_name ?? null,
          student_grade: rep.student_grade ?? null,
          section_class: rep.section_class ?? null,
        });
      }
    } else if (rep.student_name) {
      orphanReportRows.push(rep);
    }
  }

  const byKey = new Map<string, CollectionDirectoryStudent>();
  const seenNames = new Set<string>();

  // 1. All portal_users (active AND inactive/left-school alumni!)
  for (const p of (portalRes.data ?? []) as any[]) {
    const fullName = String(p.full_name || '').trim();
    if (!fullName) continue;
    const isActive = p.is_active !== false;
    const rep = reportByPortalId.get(p.id);
    const rec = receiptByPortalId.get(p.id);
    const entry: CollectionDirectoryStudent = {
      id: p.id,
      portal_user_id: p.id,
      full_name: fullName,
      grade: p.grade ?? null,
      section_class: p.section_class ?? null,
      historical_grade: rep?.student_grade ?? null,
      historical_section: rep?.section_class ?? null,
      source: rep ? (isActive ? 'old_session_report' : 'inactive_alumni') : (isActive ? 'active_portal' : 'inactive_alumni'),
      is_active: isActive,
      has_term_report: Boolean(rep),
      existing_receipt_no: rec?.receipt_number || null,
      existing_amount: rec?.amount || null,
      existing_paid_on: rec?.paid_on ?? null,
    };
    byKey.set(p.id, entry);
    seenNames.add(fullName.toLowerCase());
  }

  // 2. Any students who had a progress report in this school & term but aren't in portal_users for this school anymore (e.g. transferred / left!)
  for (const [sid, rep] of reportByPortalId.entries()) {
    if (byKey.has(sid)) continue;
    const fullName = String(rep.student_name || '').trim();
    if (!fullName) continue;
    const rec = receiptByPortalId.get(sid);
    byKey.set(sid, {
      id: sid,
      portal_user_id: sid,
      full_name: fullName,
      grade: rep.student_grade ?? null,
      section_class: rep.section_class ?? null,
      historical_grade: rep.student_grade ?? null,
      historical_section: rep.section_class ?? null,
      source: 'old_session_report',
      is_active: false,
      has_term_report: true,
      existing_receipt_no: rec?.receipt_number || null,
      existing_amount: rec?.amount || null,
      existing_paid_on: rec?.paid_on ?? null,
    });
    seenNames.add(fullName.toLowerCase());
  }

  for (const rep of orphanReportRows) {
    const fullName = String(rep.student_name || '').trim();
    if (!fullName || seenNames.has(fullName.toLowerCase())) continue;
    const syntheticId = `rep-${fullName.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    byKey.set(syntheticId, {
      id: syntheticId,
      portal_user_id: null,
      full_name: fullName,
      grade: rep.student_grade ?? null,
      section_class: rep.section_class ?? null,
      historical_grade: rep.student_grade ?? null,
      historical_section: rep.section_class ?? null,
      source: 'old_session_report',
      is_active: false,
      has_term_report: true,
      existing_receipt_no: null,
      existing_amount: null,
    });
    seenNames.add(fullName.toLowerCase());
  }

  // 3. Registration-only students (never activated a portal login yet)
  for (const s of (regStudentsRes.data ?? []) as any[]) {
    const fullName = String(s.full_name || '').trim();
    if (!fullName) continue;
    if (s.user_id && byKey.has(s.user_id)) continue;
    if (seenNames.has(fullName.toLowerCase())) continue;
    byKey.set(`reg-${s.id}`, {
      id: `reg-${s.id}`,
      portal_user_id: s.user_id ?? null,
      full_name: fullName,
      grade: s.grade_level ?? null,
      section_class: s.section_class ?? null,
      historical_grade: null,
      historical_section: null,
      source: 'registration_only',
      is_active: s.status === 'approved' || s.status === 'paid',
      has_term_report: false,
      existing_receipt_no: null,
      existing_amount: null,
    });
    seenNames.add(fullName.toLowerCase());
  }

  const students = Array.from(byKey.values()).sort((a, b) => {
    if (a.has_term_report !== b.has_term_report) return a.has_term_report ? -1 : 1;
    return a.full_name.localeCompare(b.full_name);
  });

  return {
    schoolName: schoolRes.data?.name ?? null,
    termLabel: [targetTermLabel, targetPeriod].filter(Boolean).join(' · '),
    students,
    termReportCount: students.filter((s) => s.has_term_report).length,
    inactiveCount: students.filter((s) => !s.is_active).length,
    billingRate,
  };
}
