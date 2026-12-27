import { NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/types/supabase';
import { isTeacherIsolationOn } from '@/lib/server/teacher-scope';
import { getTeacherClassScope } from '@/lib/server/teacher-class-scope';
import { programLabel } from '@/lib/consent/onboard-lead-children';
import { RESULT_INTAKE_FORM_TYPE } from '@/lib/parent-claim/intake-form';
import { roleHasCapability } from '@/lib/auth/capabilities';
import { allRows, fetchAllSupabaseRows } from '@/lib/supabase/fetch-all-rows';
import { accessCardCodeForStudent } from '@/lib/access-card-code';
import { normalizeEnrollmentType } from '@/lib/registration/enrollment-types';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { classifyStudentSessionStatus, getSessionBoundary, shouldReplaceRosterRow } from '@/lib/academic/session-scope';

export const dynamic = 'force-dynamic';

function admin() {
  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

async function fetchAll(q: any) {
  const result = await fetchAllSupabaseRows<any>((from, to) => q.range(from, to));
  if (result.error) throw new Error(`Record source unavailable: ${result.error.message}`);
  return result.data;
}

const norm = (e?: string | null) => (e || '').trim().toLowerCase();

function formatProgram(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  return programLabel(s) || s;
}

function isQrClaimLead(rd: Record<string, any>, formType?: string | null, matchNotes?: string | null): boolean {
  if (formType === RESULT_INTAKE_FORM_TYPE) return true;
  const src = String(rd.source || rd.intake_channel || '').toLowerCase();
  if (src.includes('result_checker') || src.includes('parent_qr') || src.includes('result_scan')) return true;
  const notes = String(matchNotes || '').toLowerCase();
  return notes.includes('result') && (notes.includes('scan') || notes.includes('id-card') || notes.includes('qr'));
}

// GET /api/records — unified, source-tagged, school-scoped record sheet.
export async function GET() {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: profile } = await supabase
    .from('portal_users').select('id, role, school_id, school_name').eq('id', user.id).single();
  if (!profile || !roleHasCapability(profile.role, 'view_records')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const sb = admin();

  // School scope: admin = all; school = own; teacher = assigned schools + own.
  let scopeSchoolIds: string[] | null = null;
  if (profile.role !== 'admin') {
    const ids = new Set<string>();
    if (profile.school_id) ids.add(profile.school_id);
    if (profile.role === 'teacher') {
      const { data: ts, error: teacherSchoolError } = await sb.from('teacher_schools').select('school_id').eq('teacher_id', user.id);
      if (teacherSchoolError) return NextResponse.json({ error: teacherSchoolError.message }, { status: 500 });
      for (const r of ts ?? []) if ((r as any).school_id) ids.add((r as any).school_id);
    }
    scopeSchoolIds = [...ids];
  }
  const inScope = (schoolId?: string | null) => !scopeSchoolIds || (schoolId != null && scopeSchoolIds.includes(schoolId));
  let visibleStudentIds: Set<string> | null = null;
  if (profile.role === 'teacher' && await isTeacherIsolationOn(sb)) {
    const classScope = await getTeacherClassScope(sb, user.id, profile.school_id);
    visibleStudentIds = new Set<string>();
    if (classScope.classIds.length > 0) {
      const { data: classStudents, error: classStudentError } = await allRows(sb.from('portal_users').select('id').eq('role', 'student').in('class_id', classScope.classIds));
      if (classStudentError) return NextResponse.json({ error: classStudentError.message }, { status: 500 });
      for (const row of classStudents ?? []) visibleStudentIds.add(row.id);
    }
    if (classScope.classNames.length > 0) {
      const { data: sectionStudents, error: sectionStudentError } = await allRows(sb.from('portal_users').select('id').eq('role', 'student').is('class_id', null)
        .in('school_id', classScope.assignedSchoolIds).in('section_class', classScope.classNames));
      if (sectionStudentError) return NextResponse.json({ error: sectionStudentError.message }, { status: 500 });
      for (const row of sectionStudents ?? []) visibleStudentIds.add(row.id);
    }
    const { data: authored, error: authoredError } = await allRows(sb.from('student_progress_reports').select('student_id').eq('teacher_id', user.id));
    if (authoredError) return NextResponse.json({ error: authoredError.message }, { status: 500 });
    for (const row of authored ?? []) if (row.student_id) visibleStudentIds.add(row.student_id);
  }
  if (scopeSchoolIds && scopeSchoolIds.length === 0) {
    return NextResponse.json({ records: [], count: 0, scope: profile.role });
  }

  // ── Pull the source tables ──
  let usersQuery = sb
    .from('portal_users')
    .select('id, email, phone, full_name, role, school_id, school_name, class_id, section_class, grade, enrollment_type, is_active, created_at, metadata')
    .neq('is_deleted', true);
  let leadsQuery = sb
    .from('form_leads')
    .select('id, email, response_data, child_current_school, school_id, status, match_status, match_notes, matched_student_id, matched_parent_id, matched_school_id, form_id, submitted_at');
  let prospectsQuery = sb
    .from('prospective_students')
    .select('id, full_name, email, parent_email, school_id, school_name, grade, course_interest, status, created_at')
    .eq('is_deleted', false);

  if (scopeSchoolIds) {
    usersQuery = usersQuery.in('school_id', scopeSchoolIds);
    leadsQuery = leadsQuery.in('school_id', scopeSchoolIds);
    prospectsQuery = prospectsQuery.in('school_id', scopeSchoolIds);
  }

  const boundary = getSessionBoundary();
  const [users, leads, prospects, allRegResults, regBatches, waitingStudents, childLinks, forms, studentRows, enrollments, parentStudentLinks, classTermRosters, canonicalTermRes] = await Promise.all([
    fetchAll(usersQuery),
    fetchAll(leadsQuery),
    fetchAll(prospectsQuery),
    fetchAll(sb.from('registration_results').select('id, email, status, batch_id, created_at').order('created_at', { ascending: false }).order('id')),
    fetchAll(sb.from('registration_batches').select('id, class_name, created_at')),
    // Approved learners whose login has not been made yet.
    fetchAll(sb.from('students').select('id, full_name, student_email, parent_name, parent_email, parent_phone, grade_level, school_id, school_name, status, enrollment_type, course_interest, created_at')
      .is('user_id', null).in('status', ['approved', 'paid', 'partially_paid']).not('is_deleted', 'is', true)),
    fetchAll(sb.from('form_lead_child_links').select('lead_id, student_portal_user_id, source, link_status:status')),
    fetchAll(sb.from('consent_forms').select('id, form_type, title, school_id')),
    fetchAll(sb.from('students').select('id, user_id, full_name, course_interest, school_id, school_name, parent_name, parent_email, parent_phone, status, enrollment_type').not('user_id', 'is', null)),
    fetchAll(sb.from('enrollments').select('user_id, program_id, status').eq('status', 'active')),
    fetchAll(sb.from('parent_student_links').select('parent_id, student_id')),
    fetchAll((sb as any).from('class_term_rosters').select('student_id, class_id, status, term_id, started_at, reinstated_at, ended_at')),
    sb.from('academic_terms').select('id').eq('term_label', boundary.termLabel).eq('academic_year', boundary.periodLabel).maybeSingle(),
  ]);

  const regResults = (allRegResults as any[]).filter((r) => ['created', 'updated', 'success', 'registered'].includes(r.status));
  // The newest row says how the login email went; every row says which batch it came from.
  const loginsByEmail = new Map<string, { status: string | null; batches: string[] }>();
  for (const r of allRegResults as any[]) {
    const key = norm(r.email);
    if (!key) continue;
    const seen = loginsByEmail.get(key) ?? { status: (r.status ?? null) as string | null, batches: [] as string[] };
    if (r.batch_id && !seen.batches.includes(r.batch_id)) seen.batches.push(r.batch_id);
    loginsByEmail.set(key, seen);
  }
  const paidWord = (status?: string | null) => (status === 'paid' || status === 'partially_paid' ? status : null);

  const canonicalTermId = (canonicalTermRes?.data as { id?: string } | null)?.id ?? null;
  const rosterByStudentId = new Map<string, any>();
  for (const r of classTermRosters as any[]) {
    if (!r?.student_id) continue;
    const prev = rosterByStudentId.get(r.student_id);
    if (shouldReplaceRosterRow(prev, r)) {
      rosterByStudentId.set(r.student_id, r);
    }
  }

  // Build fast O(1) maps for students and family/parent links
  const studentByUserId = new Map<string, any>();
  const studentByRowId = new Map<string, any>();
  for (const s of studentRows as any[]) {
    if (s.user_id) studentByUserId.set(s.user_id, s);
    if (s.id) studentByRowId.set(s.id, s);
  }

  const parentIdsByStudentRowId = new Map<string, string[]>();
  const studentRowIdsByParentId = new Map<string, string[]>();
  for (const l of parentStudentLinks as any[]) {
    if (!l.parent_id || !l.student_id) continue;
    const pArr = parentIdsByStudentRowId.get(l.student_id) ?? [];
    if (!pArr.includes(l.parent_id)) pArr.push(l.parent_id);
    parentIdsByStudentRowId.set(l.student_id, pArr);

    const sArr = studentRowIdsByParentId.get(l.parent_id) ?? [];
    if (!sArr.includes(l.student_id)) sArr.push(l.student_id);
    studentRowIdsByParentId.set(l.parent_id, sArr);
  }

  // Ensure linked parents whose portal_users.school_id differs from scope are still resolvable for family display
  const userById = new Map<string, any>((users as any[]).map((u) => [u.id, u]));
  const missingParentIds = [...new Set(
    [...studentRowIdsByParentId.keys()].filter((pid) => !userById.has(pid)),
  )];
  if (missingParentIds.length > 0) {
    for (let i = 0; i < missingParentIds.length; i += 100) {
      const { data: extraParents } = await sb
        .from('portal_users')
        .select('id, email, phone, full_name, role, school_id, school_name, section_class, grade, enrollment_type, is_active, created_at')
        .in('id', missingParentIds.slice(i, i + 100))
        .neq('is_deleted', true);
      for (const ep of extraParents ?? []) {
        userById.set(ep.id, ep);
        // Include parent in `users` if at least one of their linked children is in scope
        const childSchools = (studentRowIdsByParentId.get(ep.id) ?? [])
          .map((sid) => studentByRowId.get(sid)?.school_id)
          .filter(Boolean);
        if (childSchools.some((csid) => inScope(csid))) {
          (users as any[]).push(ep);
        }
      }
    }
  }

  const formById = new Map((forms as any[]).map((f) => [f.id, f]));
  const schoolIdsNeeded = new Set<string>();
  for (const l of leads as any[]) {
    if (l.school_id) schoolIdsNeeded.add(l.school_id);
    if (l.matched_school_id) schoolIdsNeeded.add(l.matched_school_id);
  }
  for (const u of users as any[]) if (u.school_id) schoolIdsNeeded.add(u.school_id);
  const schoolNameById = new Map<string, string>();
  if (schoolIdsNeeded.size) {
    const ids = [...schoolIdsNeeded];
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await sb.from('schools').select('id, name').in('id', ids.slice(i, i + 100));
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      for (const s of data ?? []) schoolNameById.set(s.id, s.name);
    }
  }

  const programIds = [...new Set((enrollments as any[]).map((e) => e.program_id).filter(Boolean))];
  const programNameById = new Map<string, string>();
  if (programIds.length) {
    for (let i = 0; i < programIds.length; i += 100) {
      const { data, error } = await sb.from('programs').select('id, name').in('id', programIds.slice(i, i + 100));
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      for (const p of data ?? []) programNameById.set(p.id, p.name);
    }
  }

  const programByUserId = new Map<string, string>();
  for (const e of enrollments as any[]) {
    if (!e.user_id || !e.program_id) continue;
    const name = programNameById.get(e.program_id);
    if (!name) continue;
    const prev = programByUserId.get(e.user_id);
    programByUserId.set(e.user_id, prev ? `${prev}; ${name}` : name);
  }
  for (const s of studentRows as any[]) {
    if (!s.user_id || !s.course_interest) continue;
    if (!programByUserId.has(s.user_id)) {
      programByUserId.set(s.user_id, formatProgram(s.course_interest));
    }
  }

  type LeadMeta = {
    source: 'QR Claim' | 'Consent form';
    program: string;
    school: string;
    schoolId: string | null;
    parentId: string | null;
  };
  const metaByStudentId = new Map<string, LeadMeta>();
  const metaByParentId = new Map<string, LeadMeta>();
  const leadEmails = new Set((leads as any[]).map((l) => norm(l.email)).filter(Boolean));
  const bulkEmails = new Set((regResults as any[]).map((r) => norm(r.email)).filter(Boolean));
  const accountEmails = new Set((users as any[]).map((u) => norm(u.email)).filter(Boolean));

  const remember = (studentId: string | null | undefined, meta: LeadMeta) => {
    if (!studentId) return;
    const prior = metaByStudentId.get(studentId);
    // QR Claim wins over Consent form when both exist.
    if (prior?.source === 'QR Claim' && meta.source === 'Consent form') return;
    metaByStudentId.set(studentId, {
      source: meta.source,
      program: meta.program || prior?.program || '',
      school: meta.school || prior?.school || '',
      schoolId: meta.schoolId || prior?.schoolId || null,
      parentId: meta.parentId || prior?.parentId || null,
    });
  };

  for (const l of leads as any[]) {
    const rd = (l.response_data ?? {}) as Record<string, any>;
    const form = formById.get(l.form_id);
    const qr = isQrClaimLead(rd, form?.form_type, l.match_notes);
    const schoolId = l.matched_school_id || l.school_id || form?.school_id || null;
    const school =
      String(rd.school_name || rd.child_current_school || l.child_current_school || '').trim()
      || (schoolId ? schoolNameById.get(schoolId) || '' : '')
      || '';
    const program = formatProgram(rd.program_category || rd.course_interest || '');
    const meta: LeadMeta = {
      source: qr ? 'QR Claim' : 'Consent form',
      program,
      school,
      schoolId,
      parentId: l.matched_parent_id || null,
    };
    remember(l.matched_student_id, meta);
    if (l.matched_parent_id) {
      const prior = metaByParentId.get(l.matched_parent_id);
      if (!prior || (meta.source === 'QR Claim' && prior.source !== 'QR Claim')) {
        metaByParentId.set(l.matched_parent_id, meta);
      }
    }
  }

  for (const link of childLinks as any[]) {
    const lead = (leads as any[]).find((l) => l.id === link.lead_id);
    if (!lead || !link.student_portal_user_id) continue;
    const rd = (lead.response_data ?? {}) as Record<string, any>;
    const form = formById.get(lead.form_id);
    const qr = isQrClaimLead(rd, form?.form_type, lead.match_notes)
      || String(link.source || '').toLowerCase().includes('result_scan');
    const schoolId = lead.matched_school_id || lead.school_id || form?.school_id || null;
    const school =
      String(rd.school_name || rd.child_current_school || lead.child_current_school || '').trim()
      || (schoolId ? schoolNameById.get(schoolId) || '' : '')
      || '';
    remember(link.student_portal_user_id, {
      source: qr ? 'QR Claim' : 'Consent form',
      program: formatProgram(rd.program_category || rd.course_interest || ''),
      school,
      schoolId,
      parentId: lead.matched_parent_id || null,
    });
  }

  const sourceFor = (u: any): string => {
    const fromLead = metaByStudentId.get(u.id);
    if (fromLead?.source) return fromLead.source;
    if (u.role === 'parent') {
      const fromParent = metaByParentId.get(u.id);
      if (fromParent?.source) return fromParent.source;
    }
    if (bulkEmails.has(norm(u.email))) return 'Bulk register';
    // Legacy email match (parent email on lead vs student login is uncommon)
    if (leadEmails.has(norm(u.email))) return 'Consent form';
    const et = String(u.enrollment_type || '').toLowerCase();
    if (et.includes('summer')) return 'Summer';
    if (et.includes('online')) return 'Online';
    if (et) return 'School';
    return 'Direct';
  };

  const records: any[] = [];

  // 1. Portal accounts (live source of truth).
  for (const u of users as any[]) {
    if (visibleStudentIds && u.role === 'student' && !visibleStudentIds.has(u.id)) continue;

    if (u.role === 'parent') {
      const parentMeta = metaByParentId.get(u.id);
      const linkedChildSchoolIds = (studentRowIdsByParentId.get(u.id) ?? [])
        .map((sid) => studentByRowId.get(sid)?.school_id)
        .filter(Boolean);
      const parentInScope =
        !scopeSchoolIds
        || inScope(u.school_id)
        || (parentMeta?.schoolId != null && inScope(parentMeta.schoolId))
        || linkedChildSchoolIds.some((csid) => inScope(csid));
      if (!parentInScope) continue;
    } else if (!inScope(u.school_id)) {
      continue;
    }

    const role = u.role ?? 'student';
    const leadMeta = role === 'student' ? metaByStudentId.get(u.id) : metaByParentId.get(u.id);
    const studentRow = studentByUserId.get(u.id);
    const school =
      leadMeta?.school
      || u.school_name
      || studentRow?.school_name
      || (u.school_id ? schoolNameById.get(u.school_id) : '')
      || '';
    const program = role === 'student'
      ? (programByUserId.get(u.id) || leadMeta?.program || '')
      : '';

    const identity = resolveReportClassIdentity({
      studentGrade: u.grade,
      sectionClass: u.section_class,
    });
    const klass = identity.combinedLabel !== '—' ? identity.combinedLabel : (u.grade || u.section_class || '');

    let rcCode: string | null = null;
    let parentLinked = false;
    let parentName: string | null = null;
    let parentEmail: string | null = null;
    let phone = u.phone || '';
    let siblingCount = 0;
    let siblingNames: string[] = [];
    let familyChildren: string[] = [];
    let sessionStatus: 'confirmed_current' | 'carryover_unconfirmed' | 'withdrawn' | null = null;

    if (role === 'student') {
      rcCode = accessCardCodeForStudent(u.id);
      const ar = rosterByStudentId.get(u.id) ?? null;
      sessionStatus = classifyStudentSessionStatus(
        {
          is_active: u.is_active,
          created_at: u.created_at ?? null,
          enrollment_type: u.enrollment_type ?? null,
          metadata: u.metadata ?? null,
        },
        ar
          ? {
              status: ar.status ?? null,
              term_id: ar.term_id ?? null,
              started_at: ar.reinstated_at ?? ar.started_at ?? null,
              reinstated_at: ar.reinstated_at ?? null,
            }
          : null,
        { canonicalTermId, boundary },
      );
      const linkedParentIds = studentRow?.id ? (parentIdsByStudentRowId.get(studentRow.id) ?? []) : [];
      const primaryParentId = linkedParentIds[0] ?? leadMeta?.parentId ?? null;
      const primaryParent = primaryParentId ? userById.get(primaryParentId) : null;
      parentLinked = Boolean(linkedParentIds.length > 0 || leadMeta?.parentId);
      parentName = primaryParent?.full_name || studentRow?.parent_name || null;
      parentEmail = primaryParent?.email || studentRow?.parent_email || null;
      phone = studentRow?.parent_phone || primaryParent?.phone || u.phone || '';

      if (primaryParentId) {
        const familyRowIds = studentRowIdsByParentId.get(primaryParentId) ?? [];
        const sibs = familyRowIds
          .filter((sid) => sid !== studentRow?.id)
          .map((sid) => studentByRowId.get(sid)?.full_name)
          .filter(Boolean) as string[];
        siblingNames = sibs;
        siblingCount = sibs.length;
      }
    } else if (role === 'parent') {
      const childRowIds = studentRowIdsByParentId.get(u.id) ?? [];
      familyChildren = childRowIds
        .map((sid) => studentByRowId.get(sid)?.full_name)
        .filter(Boolean) as string[];
      siblingCount = familyChildren.length;
    }

    records.push({
      id: u.id,
      type: role.charAt(0).toUpperCase() + role.slice(1),
      name: u.full_name || '(no name)',
      email: u.email || '',
      phone,
      rcCode,
      school,
      klass,
      program,
      source: role === 'student' || role === 'parent' ? sourceFor(u) : '—',
      status: u.is_active === false ? 'Inactive' : 'Active',
      login: u.is_active === false ? 'off' : 'on',
      mail: ((status) => (status === 'sent' || status === 'failed' ? status : null))(loginsByEmail.get(norm(u.email))?.status),
      batches: loginsByEmail.get(norm(u.email))?.batches ?? [],
      studentRowId: studentRow?.id ?? null,
      // For a learner `phone` is the parent's, so the account keeps its own.
      accountPhone: u.phone || '',
      enrolment: role === 'student' ? normalizeEnrollmentType(studentRow?.enrollment_type || u.enrollment_type) : null,
      paid: paidWord(studentRow?.status),
      registered: u.created_at || null,
      href: role === 'student' ? `/dashboard/students?focus=${u.id}` : `/dashboard/directory`,
      parentLinked,
      parentName,
      parentEmail,
      siblingCount,
      siblingNames,
      familyChildren,
      sessionStatus,
      startingPoint: role === 'student' ? (u.metadata as { starting_point?: { level: number; tips?: string[] } } | null)?.starting_point ?? null : null,
    });
  }

  // 1b. Approved learners still waiting for a login.
  if (!visibleStudentIds) for (const s of waitingStudents as any[]) {
    if (!inScope(s.school_id)) continue;
    records.push({
      id: s.id, type: 'Student', name: s.full_name || '(no name)', email: s.student_email || '', phone: s.parent_phone || '', rcCode: null,
      school: s.school_name || (s.school_id ? schoolNameById.get(s.school_id) || '' : ''), klass: s.grade_level || '', program: formatProgram(s.course_interest || ''),
      source: 'Registration', status: 'No login yet', login: 'none', mail: null, batches: [], studentRowId: s.id, accountPhone: '',
      enrolment: normalizeEnrollmentType(s.enrollment_type), paid: paidWord(s.status), registered: s.created_at || null, href: '/dashboard/students',
      parentLinked: false, parentName: s.parent_name || null, parentEmail: s.parent_email || null, siblingCount: 0, siblingNames: [], familyChildren: [], sessionStatus: null,
    });
  }

  // 2. Consent-form / QR leads that have NOT become an account yet (pending registrations).
  const crmHref = profile.role === 'admin' ? '/dashboard/office?workspace=crm' : '/dashboard/crm';
  for (const l of leads as any[]) {
    if (norm(l.email) && accountEmails.has(norm(l.email))) continue; // already an account
    if (l.matched_student_id && (users as any[]).some((u) => u.id === l.matched_student_id)) continue;
    if (!inScope(l.school_id) && !inScope(l.matched_school_id)) continue;
    const rd = (l.response_data ?? {}) as Record<string, any>;
    const form = formById.get(l.form_id);
    const qr = isQrClaimLead(rd, form?.form_type, l.match_notes);
    const schoolId = l.matched_school_id || l.school_id || null;
    const school =
      String(rd.school_name || rd.child_current_school || l.child_current_school || '').trim()
      || (schoolId ? schoolNameById.get(schoolId) || '' : '')
      || '';
    const extraChildren = Array.isArray(rd.children) && rd.children.length > 1
      ? rd.children.slice(1).map((c: any) => String(c?.name ?? '').trim()).filter(Boolean)
      : [];
    records.push({
      id: l.id,
      type: 'Lead',
      name: rd.child_name || rd.parent_name || '(unnamed lead)',
      email: l.email || rd.parent_email || '',
      phone: rd.parent_whatsapp || '',
      parentName: rd.parent_name || null,
      siblingCount: extraChildren.length,
      siblingNames: extraChildren,
      school,
      klass: rd.child_class || '',
      program: formatProgram(rd.program_category || rd.course_interest || ''),
      source: qr ? 'QR Claim' : 'Consent form',
      status: l.match_status === 'approved' ? 'Matched' : (l.status || 'New'),
      registered: l.submitted_at || null,
      href: qr ? `/dashboard/parent-claims` : (l.school_id ? `/dashboard/consent-forms` : crmHref),
    });
  }

  // 3. CRM prospects not yet an account and not already represented by a lead.
  for (const p of prospects as any[]) {
    const e = norm(p.email) || norm(p.parent_email);
    if (e && (accountEmails.has(e) || leadEmails.has(e))) continue;
    if (!inScope(p.school_id)) continue;
    records.push({
      id: p.id,
      type: 'Prospect',
      name: p.full_name || '(unnamed)',
      email: p.email || p.parent_email || '',
      school: p.school_name || '',
      klass: p.grade || '',
      program: formatProgram(p.course_interest || ''),
      source: 'Prospect',
      status: p.status || 'Enquiry',
      registered: p.created_at || null,
      href: crmHref,
    });
  }

  // Newest first.
  records.sort((a, b) => String(b.registered || '').localeCompare(String(a.registered || '')));

  const used = new Set(records.flatMap((r) => r.batches ?? []));
  const batches = (regBatches as any[]).filter((b) => used.has(b.id))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
    .map((b) => ({ id: b.id, label: [b.class_name || 'Registration', b.created_at ? new Date(b.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''].filter(Boolean).join(' · ') }));

  return NextResponse.json({ records, batches, count: records.length, scope: profile.role }, { headers: { 'Cache-Control': 'private, no-store' } });
}
