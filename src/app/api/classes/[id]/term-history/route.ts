import { allRows } from '@/lib/supabase/fetch-all-rows';
import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeacherSchoolIds } from '@/lib/auth-utils';

export const dynamic = 'force-dynamic';

type TermSummary = {
  id: string;
  term_label: string;
  academic_year: string;
  is_current: boolean;
  student_count: number;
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
      .select('student_id, term_id, status, started_at, ended_at, reinstated_at, updated_at')
      .eq('class_id', classId));

    if (rosterErr) {
      return NextResponse.json({ error: rosterErr.message }, { status: 500 });
    }

    const termRows = (rosterRows ?? []) as Array<{
      student_id: string;
      term_id: string | null;
      status: string | null;
      started_at: string | null;
      ended_at: string | null;
      reinstated_at: string | null;
      updated_at: string | null;
    }>;

    const termCounts = new Map<string, Set<string>>();
    for (const r of termRows) {
      if (!r.term_id || !r.student_id) continue;
      if (!termCounts.has(r.term_id)) termCounts.set(r.term_id, new Set());
      termCounts.get(r.term_id)!.add(r.student_id);
    }

    const termIds = Array.from(termCounts.keys());
    let terms: TermSummary[] = [];
    if (termIds.length > 0) {
      const { data: termRows } = await admin
        .from('academic_terms')
        .select('id, term_label, academic_year, term_number, is_current')
        .in('id', termIds)
        .order('academic_year', { ascending: false })
        .order('term_number', { ascending: false });

      terms = ((termRows ?? []) as Array<any>).map((t) => ({
        id: String(t.id),
        term_label: String(t.term_label || 'Term'),
        academic_year: String(t.academic_year || ''),
        is_current: Boolean(t.is_current),
        student_count: termCounts.get(String(t.id))?.size ?? 0,
      }));
    }

    if (!requestedTermId) {
      return NextResponse.json({ terms });
    }

    const selectedTerm = terms.find((t) => t.id === requestedTermId) ?? null;
    if (!selectedTerm) {
      return NextResponse.json({ error: 'No roster snapshot found for that term' }, { status: 404 });
    }

    // Deduplicate latest row per student for this term
    const latestByStudent = new Map<string, typeof termRows[number]>();
    for (const r of termRows) {
      if (r.term_id !== requestedTermId || !r.student_id) continue;
      const prev = latestByStudent.get(r.student_id);
      const rMs = Date.parse(r.updated_at || r.reinstated_at || r.started_at || '') || 0;
      const pMs = Date.parse(prev?.updated_at || prev?.reinstated_at || prev?.started_at || '') || 0;
      if (!prev || rMs >= pMs) latestByStudent.set(r.student_id, r);
    }

    const studentIds = Array.from(latestByStudent.keys());
    const [{ data: studentProfiles }, { data: reportRows }] = await Promise.all([
      studentIds.length > 0
        ? admin
            .from('portal_users')
            .select('id, full_name, email, section_class, grade')
            .in('id', studentIds)
        : Promise.resolve({ data: [] }),
      studentIds.length > 0
        ? admin
            .from('student_progress_reports')
            .select('id, student_id, overall_score, overall_grade, is_published, report_term, report_period')
            .in('student_id', studentIds)
            .ilike('report_term', `%${selectedTerm.term_label}%`)
        : Promise.resolve({ data: [] }),
    ]);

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
        const statusNorm = String(row.status || 'active').toLowerCase();
        const isWithdrawn = ['withdrawn', 'removed', 'ended', 'paused'].includes(statusNorm);
        return {
          id: sid,
          full_name: prof?.full_name || 'Student',
          email: prof?.email || null,
          grade: prof?.grade || prof?.section_class || null,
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
