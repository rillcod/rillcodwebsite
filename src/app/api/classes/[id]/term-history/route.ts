import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { requireClassStaff } from '@/lib/server/class-staff';
import { isSpecializedProgramRecord } from '@/lib/students/reinstate-to-class';
import { leftBeforeTermEnd, takenOffRegister } from '@/lib/reports/term-students';
import { logAudit } from '@/lib/audit/log';
import { stillInside } from '@/lib/classes/still-inside';

export const dynamic = 'force-dynamic';

type TermSummary = {
  id: string;
  term_label: string;
  academic_year: string;
  is_current: boolean;
  student_count: number;
  /** The class has no list for that term, but this many of its learners were in other classes then. */
  elsewhere_count?: number;
};

/**
 * GET /api/classes/[id]/term-history?term_id=<uuid>
 *
 * Without term_id: returns the list of recorded terms for this class (from class_term_rosters).
 * With term_id: returns the locked per-term student snapshot (active + withdrawn + published reports)
 * so teachers and admins can inspect who was in a class during any term without mutating history.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const supabase = await createServerClient();
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const admin = createAdminClient() as any;
    const { data: caller } = await admin
      .from('portal_users')
      .select('id, role, school_id')
      .eq('id', user.id)
      .maybeSingle();

    if (!caller || !['admin', 'teacher', 'school'].includes(caller.role)) {
      return NextResponse.json({ error: 'Staff access required' }, { status: 403 });
    }

    const { id: classId } = await context.params;
    const { data: cls } = await admin
      .from('classes')
      .select('id, name, school_id, teacher_id, term_id')
      .eq('id', classId)
      .maybeSingle();

    if (!cls) {
      return NextResponse.json({ error: 'Class not found' }, { status: 404 });
    }

    if (caller.role === 'school' && caller.school_id !== cls.school_id) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }
    if (caller.role === 'teacher' && cls.teacher_id !== caller.id) {
      const allowedSchools = await getTeacherSchoolIds(caller.id, caller.school_id, admin);
      if (!cls.school_id || !allowedSchools.includes(cls.school_id)) {
        return NextResponse.json({ error: 'Access denied' }, { status: 403 });
      }
    }

    const requestedTermId = new URL(request.url).searchParams.get('term_id')?.trim() || null;

    // Fetch all roster rows for this class so we know every term that has history
    const { data: rosterRows, error: rosterErr } = await allRows(admin
      .from('class_term_rosters')
      .select('student_id, class_id, class_name, school_id, term_id, status, started_at, ended_at, reinstated_at, updated_at')
      .eq('class_id', classId));

    if (rosterErr) {
      return NextResponse.json({ error: rosterErr.message }, { status: 500 });
    }

    const termRows = (rosterRows ?? []) as Array<{
      student_id: string;
      class_id: string | null;
      class_name: string | null;
      school_id: string | null;
      term_id: string | null;
      status: string | null;
      started_at: string | null;
      ended_at: string | null;
      reinstated_at: string | null;
      updated_at: string | null;
    }>;

    const termCounts = new Map<string, Set<string>>();
    for (const r of termRows) {
      if (!r.term_id || !r.student_id || takenOffRegister(r)) continue;
      if (!termCounts.has(r.term_id)) termCounts.set(r.term_id, new Set());
      termCounts.get(r.term_id)!.add(r.student_id);
    }

    let terms: TermSummary[] = [];
    const termEnds = new Map<string, string>();
    {
      // Recent terms are offered even when empty, so a missing list can be filled in.
      const twoYearsAgo = new Date(Date.now() - 730 * 86_400_000).toISOString().slice(0, 10);
      const { data: termRows, error: termsError } = await admin
        .from('academic_terms')
        .select('id, term_label, academic_year, term_number, is_current, end_date')
        .lte('start_date', new Date().toISOString().slice(0, 10))
        .gte('start_date', twoYearsAgo)
        .order('academic_year', { ascending: false })
        .order('term_number', { ascending: false });

      if (termsError) return NextResponse.json({ error: 'The terms could not be loaded. Please try again.' }, { status: 500 });

      for (const t of (termRows ?? []) as Array<any>) termEnds.set(String(t.id), String(t.end_date ?? ''));
      terms = ((termRows ?? []) as Array<any>).map((t) => ({
        id: String(t.id),
        term_label: String(t.term_label || 'Term'),
        academic_year: String(t.academic_year || ''),
        is_current: Boolean(t.is_current),
        student_count: termCounts.get(String(t.id))?.size ?? 0,
      }));
    }

    // A newer class has no list of its own for an earlier term. Its learners were in other classes
    // then, and those registers still say so. They are shown, never copied.
    const empty = terms.filter((t) => !t.is_current && t.student_count === 0 && (!requestedTermId || t.id === requestedTermId));
    const elsewhere = new Map<string, typeof termRows>();
    if (empty.length > 0) {
      const { data: members, error: membersError } = await allRows(admin.from('portal_users').select('id')
        .eq('role', 'student').eq('class_id', classId).neq('is_deleted', true));
      if (membersError) return NextResponse.json({ error: 'The earlier lists could not be loaded. Please try again.' }, { status: 500 });
      const { data: placed, error: placedError } = await fetchRowsByIds<any>(((members ?? []) as any[]).map((m) => m.id), (ids) => allRows(admin.from('class_term_rosters')
        .select('student_id, class_id, class_name, school_id, term_id, status, started_at, ended_at, reinstated_at, updated_at')
        .in('student_id', ids).in('term_id', empty.map((t) => t.id))));
      if (placedError) return NextResponse.json({ error: 'The earlier lists could not be loaded. Please try again.' }, { status: 500 });
      for (const row of placed) {
        if (takenOffRegister(row) || isSpecializedProgramRecord(null, row.class_name)) continue;
        elsewhere.set(row.term_id, [...(elsewhere.get(row.term_id) ?? []), row]);
      }
      for (const t of empty) t.elsewhere_count = new Set((elsewhere.get(t.id) ?? []).map((r) => r.student_id)).size;
    }

    // Where this class's learners are today: the class that most likely replaced it.
    if (new URL(request.url).searchParams.get('next') === '1') {
      const ids = [...new Set(termRows.map((r) => r.student_id))];
      const { data: now, error: nowError } = await fetchRowsByIds<any>(ids, (batch) => admin.from('portal_users').select('id, class_id').in('id', batch));
      if (nowError) return NextResponse.json({ error: 'The learners could not be checked. Please try again.' }, { status: 500 });
      const counts = new Map<string, number>();
      for (const p of now) if (p.class_id && p.class_id !== classId) counts.set(p.class_id, (counts.get(p.class_id) ?? 0) + 1);
      const { data: inNow, error: inNowError } = await allRows(admin.from('portal_users').select('id, full_name')
        .eq('role', 'student').eq('class_id', classId).eq('is_active', true).neq('is_deleted', true));
      if (inNowError) return NextResponse.json({ error: 'The learners could not be checked. Please try again.' }, { status: 500 });
      const { inside, notBack } = stillInside(classId, ((inNow ?? []) as any[]).map((p) => p.id), termRows);
      return NextResponse.json({
        moved_on: [...counts].map(([class_id, n]) => ({ class_id, count: n })).sort((a, b) => b.count - a.count),
        learners: inside,
        not_back: notBack.length,
      }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (!requestedTermId) {
      return NextResponse.json({ terms });
    }

    // Who could be added: anyone in the class's school, with the class they had that term.
    const find = new URL(request.url).searchParams.get('find')?.trim() ?? '';
    if (find) {
      let people = admin.from('portal_users').select('id, full_name, grade, section_class')
        .eq('role', 'student').neq('is_deleted', true).eq('school_id', cls.school_id);
      for (const word of find.split(/\s+/).slice(0, 5)) people = people.ilike('full_name', `%${word.replace(/[%_\\]/g, '')}%`);
      const { data: found, error: findError } = await people.order('full_name').limit(20);
      if (findError) return NextResponse.json({ error: 'The search did not work. Please try again.' }, { status: 500 });
      const ids = ((found ?? []) as any[]).map((p) => p.id);
      const { data: placed } = ids.length
        ? await admin.from('class_term_rosters').select('student_id, class_id, class_name, term_id, school_id, status, started_at, ended_at')
          .eq('term_id', requestedTermId).in('student_id', ids)
        : { data: [] };
      const inClass = new Map<string, string>();
      for (const r of (placed ?? []) as any[]) if (!takenOffRegister(r)) inClass.set(r.student_id, r.class_name ?? 'another class');
      return NextResponse.json({
        people: ((found ?? []) as any[]).map((p) => ({ id: p.id, full_name: p.full_name, grade: p.grade, class_then: inClass.get(p.id) ?? null })),
      }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const selectedTerm = terms.find((t) => t.id === requestedTermId) ?? null;
    if (!selectedTerm) {
      return NextResponse.json({ error: 'No roster snapshot found for that term' }, { status: 404 });
    }

    // Deduplicate latest row per student for this term
    const latestByStudent = new Map<string, typeof termRows[number]>();
    const fromElsewhere = elsewhere.get(requestedTermId) ?? [];
    for (const r of fromElsewhere.length > 0 ? fromElsewhere : termRows) {
      if (r.term_id !== requestedTermId || !r.student_id || takenOffRegister(r)) continue;
      const prev = latestByStudent.get(r.student_id);
      const rMs = Date.parse(r.updated_at || r.reinstated_at || r.started_at || '') || 0;
      const pMs = Date.parse(prev?.updated_at || prev?.reinstated_at || prev?.started_at || '') || 0;
      if (!prev || rMs >= pMs) latestByStudent.set(r.student_id, r);
    }

    const studentIds = Array.from(latestByStudent.keys());
    const [profiles, reports, contacts] = await Promise.all([
      fetchRowsByIds<any>(studentIds, (ids) => admin.from('portal_users')
        .select('id, full_name, email, section_class, grade, gender, date_of_birth, metadata').in('id', ids)),
      fetchRowsByIds<any>(studentIds, (ids) => admin.from('student_progress_reports')
        .select('id, student_id, overall_score, overall_grade, is_published, report_term, report_period, student_grade')
        .in('student_id', ids).ilike('report_term', `%${selectedTerm.term_label}%`)),
      fetchRowsByIds<any>(studentIds, (ids) => admin.from('students')
        .select('user_id, parent_name, parent_phone, parent_email').in('user_id', ids)),
    ]);
    if (profiles.error || reports.error || contacts.error) {
      return NextResponse.json({ error: 'The class list could not be loaded. Please try again.' }, { status: 500 });
    }
    const studentProfiles = profiles.data;
    const reportRows = reports.data;
    const contactOf = new Map<string, any>(contacts.data.map((row) => [row.user_id, row]));

    const profileMap = new Map<string, any>();
    for (const p of (studentProfiles ?? []) as any[]) {
      if (p?.id) profileMap.set(p.id, p);
    }

    const reportByStudent = new Map<string, any>();
    for (const rep of (reportRows ?? []) as any[]) {
      if (!rep?.student_id) continue;
      const matchesYear =
        !selectedTerm.academic_year ||
        !rep.report_period ||
        String(rep.report_period).includes(selectedTerm.academic_year);
      if (!matchesYear) continue;
      const prev = reportByStudent.get(rep.student_id);
      if (!prev || (rep.is_published && !prev.is_published)) {
        reportByStudent.set(rep.student_id, rep);
      }
    }

    const students = studentIds
      .map((sid) => {
        const row = latestByStudent.get(sid)!;
        const prof = profileMap.get(sid);
        const rep = reportByStudent.get(sid);
        const onFile = contactOf.get(sid);
        const said = (key: string) => String(onFile?.[key] || prof?.metadata?.[key] || '').trim() || null;
        const statusNorm = String(row.status || 'active').toLowerCase();
        // Moving someone after the term ended does not mean they left during it.
        const isWithdrawn = selectedTerm.is_current
          ? ['withdrawn', 'removed', 'ended', 'paused'].includes(statusNorm)
          : leftBeforeTermEnd(row, termEnds.get(requestedTermId));
        return {
          id: sid,
          class_then: fromElsewhere.length > 0 ? row.class_name ?? 'Another class' : null,
          class_then_id: fromElsewhere.length > 0 ? row.class_id : null,
          full_name: prof?.full_name || 'Student',
          email: prof?.email || null,
          // The grade on that term's report is the grade they were in then.
          grade: rep?.student_grade || prof?.grade || prof?.section_class || null,
          gender: prof?.gender || null,
          date_of_birth: prof?.date_of_birth || null,
          parent_name: said('parent_name'),
          parent_phone: said('parent_phone'),
          parent_email: said('parent_email'),
          status: isWithdrawn ? 'withdrawn' : statusNorm === 'completed' ? 'completed' : 'active',
          started_at: row.started_at,
          ended_at: row.ended_at,
          has_report: Boolean(rep),
          report_published: Boolean(rep?.is_published),
          report_id: rep?.id ?? null,
          overall_score: typeof rep?.overall_score === 'number' ? rep.overall_score : null,
          overall_grade: rep?.overall_grade ?? null,
        };
      })
      .sort((a, b) => a.full_name.localeCompare(b.full_name));

    const activeCount = students.filter((s) => s.status === 'active' || s.status === 'completed').length;
    const withdrawnCount = students.filter((s) => s.status === 'withdrawn').length;
    const withReportsCount = students.filter((s) => s.has_report).length;

    return NextResponse.json({
      terms,
      term: selectedTerm,
      locked: !selectedTerm.is_current,
      elsewhere: fromElsewhere.length > 0,
      counts: {
        total: students.length,
        active: activeCount,
        withdrawn: withdrawnCount,
        withReports: withReportsCount,
      },
      students,
    });
  } catch (err: any) {
    console.error('[classes/term-history] error:', err);
    return NextResponse.json({ error: err?.message || 'Could not load term snapshot' }, { status: 500 });
  }
}

/**
 * POST { term_id, action: 'add' | 'remove', student_ids, move? }
 *
 * Puts a finished term's class list right. The database refuses this for a term
 * that is still open: that list is changed with the normal add and remove tools.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id: classId } = await context.params;
  const auth = await requireClassStaff(classId);
  if (auth.error) return auth.error;
  const { admin, caller, cls } = auth;
  if (!['admin', 'teacher'].includes(caller.role)) {
    return NextResponse.json({ error: 'Only an administrator or teacher can correct a past list.' }, { status: 403 });
  }
  const body = await request.json().catch(() => ({}));
  const termId = String(body?.term_id ?? '');
  const action = body?.action === 'remove' ? 'remove' : body?.action === 'add' ? 'add' : null;
  const studentIds = [...new Set((Array.isArray(body?.student_ids) ? body.student_ids : []).map(String))].slice(0, 200) as string[];
  if (!termId || !action || studentIds.length === 0) {
    return NextResponse.json({ error: 'Choose a term and at least one student.' }, { status: 400 });
  }

  const [{ data: students, error: studentsError }, { data: rows, error: rowsError }] = await Promise.all([
    admin.from('portal_users').select('id, full_name, school_id').in('id', studentIds).eq('role', 'student').neq('is_deleted', true),
    admin.from('class_term_rosters').select('id, student_id, class_id, class_name, school_id, term_id, status, started_at, ended_at')
      .eq('term_id', termId).in('student_id', studentIds),
  ]);
  if (studentsError || rowsError) return NextResponse.json({ error: 'The list could not be checked. Nothing was changed.' }, { status: 500 });
  const sameSchool = (s: any) => s.school_id === cls.school_id || (rows ?? []).some((r: any) => r.student_id === s.id && r.school_id === cls.school_id);
  if ((students ?? []).length !== studentIds.length || !(students ?? []).every(sameSchool)) {
    return NextResponse.json({ error: 'Only students of this school can be put on this list.' }, { status: 400 });
  }

  // A holiday or special programme can be taken beside a normal class, so it is left alone.
  const elsewhere = action === 'add'
    ? (rows ?? []).filter((r: any) => r.class_id !== classId && !takenOffRegister(r) && !isSpecializedProgramRecord(null, r.class_name))
    : [];
  if (elsewhere.length > 0 && !isSpecializedProgramRecord(null, cls.name) && body?.move !== true) {
    const name = new Map((students ?? []).map((s: any) => [s.id, s.full_name]));
    return NextResponse.json({
      error: 'Already on another class list for that term.',
      code: 'ON_ANOTHER_LIST',
      elsewhere: elsewhere.map((r: any) => ({ id: r.student_id, full_name: name.get(r.student_id), class_name: r.class_name })),
    }, { status: 409 });
  }

  const { data: changed, error } = await admin.rpc('correct_term_register', {
    p_actor_id: caller.id, p_class_id: classId, p_term_id: termId, p_student_ids: studentIds, p_action: action,
    p_move_from: body?.move === true ? elsewhere.map((r: any) => r.id) : [],
  });
  if (error) {
    if (/TERM_STILL_OPEN/.test(error.message)) {
      return NextResponse.json({ error: 'This term is still open. Use the normal add and remove tools for it.' }, { status: 409 });
    }
    console.error('[classes/term-history] correction failed', error);
    return NextResponse.json({ error: 'The list could not be changed. Please try again.' }, { status: 500 });
  }
  await logAudit(admin, {
    action: action === 'add' ? 'term_register_added' : 'term_register_removed',
    actorId: caller.id, resourceType: 'class', resourceId: classId, tableName: 'class_term_rosters',
    newValues: {
      class_name: cls.name, term_id: termId, students: (students ?? []).map((s: any) => ({ id: s.id, full_name: s.full_name })),
      moved_from: elsewhere.map((r: any) => ({ student_id: r.student_id, class_name: r.class_name })),
    },
    request,
  });
  return NextResponse.json({ ok: true, changed: Number(changed ?? 0) });
}
