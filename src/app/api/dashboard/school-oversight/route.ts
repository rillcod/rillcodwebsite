import { allRows } from '@/lib/supabase/fetch-all-rows';
import { NextRequest, NextResponse } from 'next/server';
import { fairChange, schoolHeadline, termHistory, type PublishedResult } from '@/lib/school/picture';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getSessionBoundary } from '@/lib/academic/session-scope';
import { coverageSessionOrFilter } from '@/lib/reports/academic-period';
import { measuredAttendancePercentage } from '@/lib/attendance/policy';
import { resolveAssignmentTermId, filterByAssignmentSession } from '@/lib/assignments/session';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const admin = createAdminClient();
    const { data: caller } = await admin
      .from('portal_users')
      .select('id, role, school_id, school_name')
      .eq('id', user.id)
      .maybeSingle();

    if (!caller || !['school', 'admin'].includes(caller.role || '')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const reqSchoolId = request.nextUrl.searchParams.get('school_id')?.trim() || '';
    const schoolId = caller.role === 'school' ? (caller.school_id || '') : (reqSchoolId || caller.school_id || '');
    const fallbackSchoolName = caller.role === 'school' ? (caller.school_name || '') : '';

    if (!schoolId && !fallbackSchoolName) {
      return NextResponse.json({ error: 'No school linked to this account.' }, { status: 400 });
    }

    const sessionBoundary = getSessionBoundary();

    // Resolve school name + students + classes in parallel
    const [schoolRes, studentsRes, classesRes, liveTermId] = await Promise.all([
      schoolId
        ? admin.from('schools').select('id, name').eq('id', schoolId).maybeSingle()
        : Promise.resolve({ data: null as { id: string; name: string } | null }),
      (() => {
        let q = admin
          .from('portal_users')
          .select('id, full_name, email, class_id, section_class, grade')
          .eq('role', 'student')
          .eq('is_active', true)
          .or('is_deleted.is.null,is_deleted.eq.false')
          .limit(1500);
        if (schoolId) q = q.eq('school_id', schoolId);
        else if (fallbackSchoolName) q = q.eq('school_name', fallbackSchoolName);
        return allRows(q);
      })(),
      schoolId
        ? admin.from('classes').select('id, name, status').eq('school_id', schoolId).limit(300)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string; status: string | null }> }),
      resolveAssignmentTermId(admin as any, {}),
    ]);

    const schoolName = schoolRes.data?.name || fallbackSchoolName || 'Partner School';
    const students = (studentsRes.data ?? []) as Array<{
      id: string;
      full_name: string | null;
      email: string | null;
      class_id: string | null;
      section_class: string | null;
      grade: string | null;
    }>;
    const classes = ((classesRes.data ?? []) as Array<{ id: string; name: string | null; status?: string | null }>)
      .filter((c) => !c.status || c.status === 'active');
    const classNameById = new Map<string, string>(classes.map((c) => [c.id, c.name || 'Unnamed Class']));

    if (students.length === 0) {
      return NextResponse.json({
        data: {
          schoolId,
          schoolName,
          termLabel: sessionBoundary.termLabel,
          periodLabel: sessionBoundary.periodLabel,
          kpis: {
            totalStudents: 0,
            totalClasses: classes.length,
            avgScore: null,
            scoredStudents: 0,
            examsDone: 0,
            distinctExamsCount: 0,
            studentsTested: 0,
            avgExamScore: null,
            workSubmitted: 0,
            workGraded: 0,
            reportsPublished: 0,
            reportsDraft: 0,
            attendanceRate: null,
            measuredAttendanceCount: 0,
          },
          classes: [],
          recentExams: [],
          topPerformers: [],
          needsAttention: [],
        },
      });
    }

    const studentIds = students.map((s) => s.id);
    const sessionOr = coverageSessionOrFilter({
      termId: liveTermId,
      termLabel: sessionBoundary.termLabel,
      periodLabel: sessionBoundary.periodLabel,
    });

    const allReports: any[] = [];
    const allSubs: any[] = [];
    const allAtt: any[] = [];
    const allCbt: any[] = [];

    for (let i = 0; i < studentIds.length; i += 150) {
      const chunk = studentIds.slice(i, i + 150);
      const chunkList = chunk.join(',');

      let repQ = admin
        .from('student_progress_reports')
        .select('student_id, overall_score, participation_score, is_published, report_term, term_id')
        .in('student_id', chunk)
        .limit(2000);
      if (schoolId) repQ = repQ.eq('school_id', schoolId);
      if (sessionOr) repQ = repQ.or(sessionOr) as typeof repQ;

      let attQ = admin
        .from('attendance')
        .select('user_id, status, term_id, created_at')
        .in('user_id', chunk)
        .limit(5000);
      if (liveTermId) attQ = attQ.or(`term_id.eq.${liveTermId},term_id.is.null`) as typeof attQ;

      const [repRes, subRes, attRes, cbtRes] = await Promise.all([
        allRows(repQ),
        admin
          .from('assignment_submissions')
          .select('portal_user_id, user_id, grade, status, assignments(term_id)')
          .or(`portal_user_id.in.(${chunkList}),user_id.in.(${chunkList})`)
          .limit(5000),
        allRows(attQ),
        admin
          .from('cbt_sessions')
          .select('id, user_id, exam_id, status, score, end_time, cbt_exams(id, title, term_id)')
          .in('user_id', chunk)
          .eq('status', 'completed')
          .limit(4000),
      ]);

      if (repRes.data?.length) allReports.push(...repRes.data);
      if (subRes.data?.length) allSubs.push(...subRes.data);
      if (attRes.data?.length) allAtt.push(...attRes.data);
      if (cbtRes.data?.length) allCbt.push(...cbtRes.data);
    }

    const sessionSubs = filterByAssignmentSession(allSubs, liveTermId);
    const sessionStartMs = sessionBoundary.sessionStartMs;
    const sessionAtt = allAtt.filter((row) => {
      if (liveTermId && row.term_id === liveTermId) return true;
      if (liveTermId && row.term_id && row.term_id !== liveTermId) return false;
      const ms = row.created_at ? Date.parse(row.created_at) : NaN;
      return Number.isFinite(ms) ? ms >= sessionStartMs : true;
    });
    const sessionCbt = allCbt.filter((row) => {
      const exTerm = (row.cbt_exams as any)?.term_id;
      if (liveTermId && exTerm === liveTermId) return true;
      if (liveTermId && exTerm && exTerm !== liveTermId) return false;
      const ms = row.end_time ? Date.parse(row.end_time) : NaN;
      return Number.isFinite(ms) ? ms >= sessionStartMs : true;
    });

    // Aggregate per student
    const repByStu = new Map<string, { published: number; draft: number; scores: number[]; participation: number[] }>();
    for (const r of allReports) {
      const sid = r.student_id as string;
      if (!sid) continue;
      const cur = repByStu.get(sid) ?? { published: 0, draft: 0, scores: [], participation: [] };
      if (r.is_published) {
        cur.published += 1;
        if (r.overall_score != null && Number.isFinite(Number(r.overall_score))) cur.scores.push(Number(r.overall_score));
        if (r.participation_score != null && Number.isFinite(Number(r.participation_score))) cur.participation.push(Number(r.participation_score));
      } else {
        cur.draft += 1;
      }
      repByStu.set(sid, cur);
    }

    const subByStu = new Map<string, { total: number; graded: number[]; }>();
    for (const s of sessionSubs) {
      const sid = (s.portal_user_id || s.user_id) as string;
      if (!sid) continue;
      const cur = subByStu.get(sid) ?? { total: 0, graded: [] };
      cur.total += 1;
      if (s.grade != null && Number.isFinite(Number(s.grade))) cur.graded.push(Number(s.grade));
      subByStu.set(sid, cur);
    }

    const attByStu = new Map<string, string[]>();
    for (const a of sessionAtt) {
      const sid = a.user_id as string;
      if (!sid || !a.status) continue;
      const list = attByStu.get(sid) ?? [];
      list.push(String(a.status));
      attByStu.set(sid, list);
    }

    const cbtByStu = new Map<string, { count: number; scores: number[] }>();
    const examAgg = new Map<string, { examId: string; title: string; count: number; scores: number[]; latestAt: string }>();
    for (const c of sessionCbt) {
      const sid = c.user_id as string;
      if (sid) {
        const cur = cbtByStu.get(sid) ?? { count: 0, scores: [] };
        cur.count += 1;
        if (c.score != null && Number.isFinite(Number(c.score))) cur.scores.push(Number(c.score));
        cbtByStu.set(sid, cur);
      }
      const exId = String(c.exam_id || (c.cbt_exams as any)?.id || '');
      if (exId) {
        const title = String((c.cbt_exams as any)?.title || 'CBT Assessment');
        const ex = examAgg.get(exId) ?? { examId: exId, title, count: 0, scores: [] as number[], latestAt: String(c.end_time || '') };
        ex.count += 1;
        if (c.score != null && Number.isFinite(Number(c.score))) ex.scores.push(Number(c.score));
        if (c.end_time && c.end_time > ex.latestAt) ex.latestAt = c.end_time;
        examAgg.set(exId, ex);
      }
    }

    // Build per-student & per-class rollups
    type StuSummary = {
      id: string;
      name: string;
      classId: string | null;
      className: string;
      avgScore: number | null;
      examsDone: number;
      workSubmitted: number;
      reportsPublished: number;
      attendance: number | null;
    };

    const stuSummaries: StuSummary[] = students.map((s) => {
      const rep = repByStu.get(s.id);
      const sub = subByStu.get(s.id);
      const cbt = cbtByStu.get(s.id);
      const attStatuses = attByStu.get(s.id) ?? [];

      let avgScore: number | null = null;
      if (rep && rep.scores.length > 0) {
        avgScore = rep.scores.reduce((a, b) => a + b, 0) / rep.scores.length;
      } else if (cbt && cbt.scores.length > 0) {
        avgScore = cbt.scores.reduce((a, b) => a + b, 0) / cbt.scores.length;
      } else if (sub && sub.graded.length > 0) {
        avgScore = sub.graded.reduce((a, b) => a + b, 0) / sub.graded.length;
      }

      const measuredAtt = measuredAttendancePercentage(attStatuses);
      let attendance: number | null = measuredAtt == null ? null : Math.round(measuredAtt);
      if (attendance == null && rep && rep.participation.length > 0) {
        attendance = Math.round(rep.participation.reduce((a, b) => a + b, 0) / rep.participation.length);
      }

      const clsName = (s.class_id && classNameById.get(s.class_id)) || s.section_class || s.grade || 'Unassigned';

      return {
        id: s.id,
        name: s.full_name || 'Student',
        classId: s.class_id || null,
        className: clsName,
        avgScore: avgScore != null ? Math.round(avgScore) : null,
        examsDone: cbt?.count ?? 0,
        workSubmitted: sub?.total ?? 0,
        reportsPublished: rep?.published ?? 0,
        attendance,
      };
    });

    const classRollupMap = new Map<string, {
      id: string | null;
      name: string;
      studentCount: number;
      examsDone: number;
      workSubmitted: number;
      reportsPublished: number;
      scores: number[];
      attValues: number[];
    }>();

    for (const st of stuSummaries) {
      const key = st.classId || st.className;
      const cur = classRollupMap.get(key) ?? {
        id: st.classId,
        name: st.className,
        studentCount: 0,
        examsDone: 0,
        workSubmitted: 0,
        reportsPublished: 0,
        scores: [],
        attValues: [],
      };
      cur.studentCount += 1;
      cur.examsDone += st.examsDone;
      cur.workSubmitted += st.workSubmitted;
      if (st.reportsPublished > 0) cur.reportsPublished += 1;
      if (st.avgScore != null) cur.scores.push(st.avgScore);
      if (st.attendance != null) cur.attValues.push(st.attendance);
      classRollupMap.set(key, cur);
    }

    const classSummaries = Array.from(classRollupMap.values())
      .map((c) => ({
        id: c.id,
        name: c.name,
        studentCount: c.studentCount,
        examsDone: c.examsDone,
        workSubmitted: c.workSubmitted,
        reportsPublished: c.reportsPublished,
        avgScore: c.scores.length > 0 ? Math.round(c.scores.reduce((a, b) => a + b, 0) / c.scores.length) : null,
        attendanceRate: c.attValues.length > 0 ? Math.round(c.attValues.reduce((a, b) => a + b, 0) / c.attValues.length) : null,
      }))
      .sort((a, b) => b.studentCount - a.studentCount);

    const past = schoolId
      ? await allRows(admin.from('student_progress_reports').select('id, student_id, report_term, report_period, overall_score').eq('school_id', schoolId).eq('is_published', true))
      : { data: [] };
    const published = (past.data ?? []) as PublishedResult[];
    const history = termHistory(published);
    const change = fairChange(published);

    const scored = stuSummaries.filter((s) => s.avgScore != null);
    const measuredAttList = stuSummaries.filter((s) => s.attendance != null);
    const allCbtScores = sessionCbt
      .map((c) => (c.score != null && Number.isFinite(Number(c.score)) ? Number(c.score) : null))
      .filter((v): v is number => v != null);

    const recentExams = Array.from(examAgg.values())
      .sort((a, b) => (b.latestAt || '').localeCompare(a.latestAt || ''))
      .slice(0, 6)
      .map((e) => ({
        examId: e.examId,
        title: e.title,
        completedCount: e.count,
        avgScore: e.scores.length > 0 ? Math.round(e.scores.reduce((a, b) => a + b, 0) / e.scores.length) : null,
        latestAt: e.latestAt,
      }));

    const topPerformers = [...scored]
      .sort((a, b) => (b.avgScore ?? 0) - (a.avgScore ?? 0))
      .slice(0, 5);

    const needsAttention = stuSummaries
      .filter((s) => (s.avgScore != null && s.avgScore < 50) || (s.reportsPublished === 0 && s.examsDone === 0 && s.workSubmitted === 0))
      .sort((a, b) => (a.avgScore ?? -1) - (b.avgScore ?? -1))
      .slice(0, 5);

    return NextResponse.json({
      data: {
        schoolId,
        schoolName,
        termLabel: sessionBoundary.termLabel,
        periodLabel: sessionBoundary.periodLabel,
        kpis: {
          totalStudents: stuSummaries.length,
          totalClasses: classSummaries.length,
          avgScore: scored.length > 0 ? Math.round(scored.reduce((a, s) => a + (s.avgScore ?? 0), 0) / scored.length) : null,
          scoredStudents: scored.length,
          examsDone: sessionCbt.length,
          distinctExamsCount: examAgg.size,
          studentsTested: cbtByStu.size,
          avgExamScore: allCbtScores.length > 0 ? Math.round(allCbtScores.reduce((a, b) => a + b, 0) / allCbtScores.length) : null,
          workSubmitted: sessionSubs.length,
          workGraded: sessionSubs.filter((s) => s.grade != null).length,
          reportsPublished: stuSummaries.filter((s) => s.reportsPublished > 0).length,
          reportsDraft: Array.from(repByStu.values()).filter((r) => r.published === 0 && r.draft > 0).length,
          attendanceRate: measuredAttList.length > 0 ? Math.round(measuredAttList.reduce((a, s) => a + (s.attendance ?? 0), 0) / measuredAttList.length) : null,
          measuredAttendanceCount: measuredAttList.length,
        },
        history,
        headline: schoolHeadline({ learners: stuSummaries.length, classes: classSummaries.length, history, change }),
        classes: classSummaries,
        recentExams,
        topPerformers,
        needsAttention,
      },
    });
  } catch (err: any) {
    console.error('[school-oversight] error:', err);
    return NextResponse.json({ error: err?.message || 'Could not load school oversight.' }, { status: 500 });
  }
}
