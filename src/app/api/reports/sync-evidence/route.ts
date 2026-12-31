import { projectMark } from '@/lib/projects/project-mark';
import { teamFacts } from '@/lib/teams/term-teams';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { logAudit } from '@/lib/audit/log';
import { isFinalCbtScore, isInTerm, waitsForMarking } from '@/lib/cbt/final-score';
import { loadAcademicTermBounds } from '@/lib/cbt/session';
import { attendanceRate } from '@/lib/attendance/policy';
import { fetchAllReportRows } from '@/lib/school-reports/paginated-query';
import {
  hostAssessmentKindFromExam,
  hostMaxFromExam,
  markFromEarned,
  markFromPercent,
  parsePaperMarkAnswers,
  SUGGESTED_HOST_PAPER_MAX,
  type HostAssessmentKind,
} from '@/lib/academic/host-marks';

export const dynamic = 'force-dynamic';

export interface PulledPaperMark {
  earned: number;
  max: number;
  percent: number;
  source: 'cbt' | 'exam';
  title: string;
  sessionId?: string;
}

export interface PulledStudentEvidence {
  first_test: PulledPaperMark | null;
  second_test: PulledPaperMark | null;
  examination: PulledPaperMark | null;
  assignments: number | null;
  attendance: number | null;
  projects: number | null;
  /** Where the project mark came from, in words. */
  projectsFrom: string | null;
  cbtCount: number;
  examCount: number;
  assignmentCount: number;
  /** Lessons where this learner was marked, leaving out excused ones. */
  attendanceCount: number;
  /** Of those, the lessons attended (present or late). */
  attendanceAttended: number;
  sourcesSummary: string;
  /** Exam papers handed in but not marked yet. Their score is not finished, so it is not used. */
  waitingToMark: number;
}

function examScopeRank(
  exam: { class_id?: string | null; course_id?: string | null; school_id?: string | null },
  classId: string | null,
  courseId: string | null,
  schoolId: string | null,
): number {
  if (classId && courseId && exam.class_id === classId && exam.course_id === courseId) return 5;
  if (classId && exam.class_id === classId) return 4;
  if (courseId && exam.course_id === courseId) return 3;
  if (schoolId && exam.school_id === schoolId) return 2;
  return 1;
}

/**
 * POST /api/reports/sync-evidence
 * Authoritative server-side pull of CBT sessions, written exam attempts,
 * graded assignments, attendance, and projects for a list of students.
 * Bypasses browser RLS blindspots while enforcing staff school/class scope.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await createClient();
    const { data: { user } } = await auth.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const db: any = createAdminClient();
    const { data: profile } = await db
      .from('portal_users')
      .select('id, role, school_id')
      .eq('id', user.id)
      .maybeSingle();

    if (!profile || !['admin', 'teacher', 'school'].includes(profile.role)) {
      return NextResponse.json({ error: 'Staff access required' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const rawIds = Array.isArray(body?.studentIds) ? body.studentIds : [];
    const studentIds: string[] = Array.from(
      new Set<string>(
        rawIds
          .map((id: unknown) => String(id ?? '').trim())
          .filter((id: string) => id.length > 0 && !id.startsWith('manual-') && !id.startsWith('students-')),
      ),
    ).slice(0, 150);

    if (studentIds.length === 0) {
      return NextResponse.json({ data: {}, meta: { studentsChecked: 0, studentsWithEvidence: 0 } });
    }

    const classId = typeof body?.classId === 'string' && body.classId.trim() ? body.classId.trim() : null;
    const courseId = typeof body?.courseId === 'string' && body.courseId.trim() ? body.courseId.trim() : null;
    const schoolId = typeof body?.schoolId === 'string' && body.schoolId.trim() ? body.schoolId.trim() : null;
    // Attendance belongs to one term. Without this, last term's register leaked into this term.
    const termId = typeof body?.termId === 'string' && body.termId.trim() ? body.termId.trim() : null;
    const maxByKind: Record<HostAssessmentKind, number> = {
      first_test: Math.max(1, Math.min(100, Math.round(Number(body?.maxByKind?.first_test) || SUGGESTED_HOST_PAPER_MAX.first_test))),
      second_test: Math.max(1, Math.min(100, Math.round(Number(body?.maxByKind?.second_test) || SUGGESTED_HOST_PAPER_MAX.second_test))),
      examination: Math.max(1, Math.min(100, Math.round(Number(body?.maxByKind?.examination) || SUGGESTED_HOST_PAPER_MAX.examination))),
    };

    // Enforce school scope for non-admins so teachers/schools only sync their own learners
    let allowedStudentIds = studentIds;
    if (profile.role !== 'admin') {
      const allowedSchools = profile.role === 'teacher'
        ? await getTeacherSchoolIds(profile.id, profile.school_id, db)
        : profile.school_id ? [profile.school_id] : [];
      const { data: studentRows } = await db
        .from('portal_users')
        .select('id, school_id, class_id')
        .in('id', studentIds);
      const schoolSet = new Set(allowedSchools);
      allowedStudentIds = ((studentRows ?? []) as Array<{ id: string; school_id?: string | null; class_id?: string | null }>)
        .filter((s) => (s.school_id && schoolSet.has(s.school_id)) || (classId && s.class_id === classId))
        .map((s) => s.id);
    }

    if (allowedStudentIds.length === 0) {
      return NextResponse.json({ data: {}, meta: { studentsChecked: 0, studentsWithEvidence: 0 } });
    }

    const term = await loadAcademicTermBounds(db, termId);

    // Was homework set for this class this term? Null when it cannot be known.
    const homework = async (): Promise<boolean | null> => {
      if (!termId || !classId) return null;
      const set = () => db.from('assignments').select('assignment_type, metadata').eq('term_id', termId).eq('is_active', true).limit(100);
      const answers = await Promise.all([
        set().eq('class_id', classId),
        ...(courseId && schoolId ? [set().is('class_id', null).eq('course_id', courseId).eq('school_id', schoolId)] : []),
      ]);
      if (answers.some((answer) => answer.error)) return null;
      return answers.flatMap((answer) => answer.data ?? []).some((work: any) => work.assignment_type !== 'project' && work.metadata?.result_eligible !== false);
    };
    const [cbtRes, examAttRes, subRes, attRes, teamOf, practiceRes, homeworkSet] = await Promise.all([
      db
        .from('cbt_sessions')
        .select('id, user_id, score, status, needs_grading, answers, end_time, cbt_exams(id, title, class_id, course_id, program_id, school_id, metadata, term_id)')
        .in('user_id', allowedStudentIds),
      db
        .from('exam_attempts')
        .select('id, portal_user_id, percentage, score, total_points, status, created_at, exams(id, title, course_id, class_id, term_id, metadata)')
        .in('portal_user_id', allowedStudentIds)
        .eq('status', 'graded'),
      db
        .from('assignment_submissions')
        .select('portal_user_id, grade, status, submitted_at, assignments!assignment_id(assignment_type, max_points, class_id, course_id, term_id, metadata)')
        .in('portal_user_id', allowedStudentIds)
        .eq('status', 'graded'),
      // A full class for a term is well over 1,000 rows, so read every page.
      fetchAllReportRows<any>((from, to) => {
        let query = db.from('attendance').select('user_id, status').in('user_id', allowedStudentIds);
        if (termId) query = query.eq('term_id', termId);
        return query.order('id', { ascending: true }).range(from, to);
      }),
      // How far each learner's team has come. Without it, marked projects still count.
      teamFacts(db, allowedStudentIds, termId).catch((error) => {
        console.error('[sync-evidence] teams', error);
        return new Map<string, { done: string[]; due: string[] }>();
      }),
      fetchAllReportRows<any>((from, to) => db
        .from('practice_results')
        .select('student_id, stars, lesson_plans!inner(term_id)')
        .in('student_id', allowedStudentIds)
        .order('id', { ascending: true })
        .range(from, to)),
      homework(),
    ]);

    type RankedPaper = { mark: PulledPaperMark; rank: number; at: number };
    const paperMap = new Map<string, Partial<Record<HostAssessmentKind, RankedPaper>>>();
    const fallbackExamMap = new Map<string, RankedPaper>();
    const cbtCountMap = new Map<string, number>();
    const examCountMap = new Map<string, number>();
    const waitingMap = new Map<string, number>();
    const waitingExams = new Map<string, { examId: string; title: string; count: number }>();

    const considerPaper = (
      uid: string,
      kind: HostAssessmentKind,
      candidate: RankedPaper,
    ) => {
      const bucket = paperMap.get(uid) ?? {};
      const prev = bucket[kind];
      if (
        !prev ||
        candidate.rank > prev.rank ||
        (candidate.rank === prev.rank && (
          candidate.mark.percent > prev.mark.percent ||
          (candidate.mark.percent === prev.mark.percent && candidate.at > prev.at)
        ))
      ) {
        bucket[kind] = candidate;
        paperMap.set(uid, bucket);
      }
    };

    // 1. Process CBT sessions
    for (const row of (cbtRes.data ?? []) as any[]) {
      const uid = row.user_id as string | undefined;
      if (!uid) continue;
      const waiting = waitsForMarking(row);
      if (!waiting && !isFinalCbtScore(row)) continue;

      const rawScore = Number(row.score);
      const fromPaper = parsePaperMarkAnswers(row.answers);
      if (!fromPaper && !Number.isFinite(rawScore)) continue;

      const exam = Array.isArray(row.cbt_exams) ? row.cbt_exams[0] : row.cbt_exams;
      const title = String(exam?.title ?? 'CBT Assessment');
      const kind = hostAssessmentKindFromExam(exam ?? {});
      const rank = examScopeRank(exam ?? {}, classId, courseId, schoolId);
      const at = new Date(String(row.end_time ?? 0)).getTime() || 0;

      // If this exam explicitly belongs to another class AND doesn't match our course, skip it
      if (classId && exam?.class_id && exam.class_id !== classId && (!courseId || exam.course_id !== courseId)) {
        continue;
      }

      // Last term's exam is not this term's mark.
      if (!isInTerm(exam, row.end_time, term)) continue;
      if (exam?.metadata?.result_eligible === false) continue;

      if (waiting) {
        waitingMap.set(uid, (waitingMap.get(uid) ?? 0) + 1);
        const pile = waitingExams.get(exam?.id) ?? { examId: String(exam?.id ?? ''), title, count: 0 };
        pile.count += 1;
        waitingExams.set(exam?.id, pile);
        continue;
      }

      cbtCountMap.set(uid, (cbtCountMap.get(uid) ?? 0) + 1);

      const targetKind: HostAssessmentKind = kind ?? 'examination';
      const targetMax = maxByKind[targetKind];
      const examTaggedMax = hostMaxFromExam({ metadata: exam?.metadata });

      let computedMark = fromPaper
        ? (fromPaper.max === targetMax ? fromPaper : markFromPercent(fromPaper.percent, targetMax))
        : (examTaggedMax && examTaggedMax === targetMax
          ? markFromPercent(rawScore, examTaggedMax)
          : markFromPercent(rawScore, targetMax));

      if (!computedMark && Number.isFinite(rawScore)) {
        computedMark = markFromEarned(Math.round((Math.max(0, Math.min(100, rawScore)) * targetMax) / 100), targetMax);
      }
      if (!computedMark) continue;

      const candidate: RankedPaper = {
        mark: {
          earned: computedMark.earned,
          max: computedMark.max,
          percent: computedMark.percent,
          source: 'cbt',
          title,
          sessionId: row.id ? String(row.id) : undefined,
        },
        rank,
        at,
      };

      if (kind) {
        considerPaper(uid, kind, candidate);
      } else {
        // Untagged CBT exam acts as fallback for Examination (only used if no explicitly tagged examination exists)
        const prevFallback = fallbackExamMap.get(uid);
        if (!prevFallback || candidate.rank > prevFallback.rank || (candidate.rank === prevFallback.rank && candidate.mark.percent >= prevFallback.mark.percent)) {
          fallbackExamMap.set(uid, candidate);
        }
      }
    }

    // 2. Process graded written exam attempts (/dashboard/exams)
    for (const row of (examAttRes.data ?? []) as any[]) {
      const uid = row.portal_user_id as string | undefined;
      if (!uid) continue;
      const exam = Array.isArray(row.exams) ? row.exams[0] : row.exams;
      if (classId && exam?.class_id && exam.class_id !== classId && (!courseId || exam.course_id !== courseId)) {
        continue;
      }
      if (!isInTerm(exam, row.created_at, term)) continue;
      const pct = Number.isFinite(Number(row.percentage))
        ? Number(row.percentage)
        : (Number(row.total_points) > 0 ? Math.round((Number(row.score) / Number(row.total_points)) * 100) : NaN);
      if (!Number.isFinite(pct)) continue;

      examCountMap.set(uid, (examCountMap.get(uid) ?? 0) + 1);
      const kind = hostAssessmentKindFromExam({ title: exam?.title }) ?? 'examination';
      const targetMax = maxByKind[kind];
      const mark = markFromPercent(pct, targetMax);
      if (!mark) continue;

      considerPaper(uid, kind, {
        mark: {
          earned: mark.earned,
          max: mark.max,
          percent: mark.percent,
          source: 'exam',
          title: String(exam?.title ?? 'Written Exam'),
          sessionId: row.id ? String(row.id) : undefined,
        },
        rank: examScopeRank(exam ?? {}, classId, courseId, schoolId),
        at: new Date(String(row.created_at ?? 0)).getTime() || 0,
      });
    }

    // 3. Process assignments
    const subMap = new Map<string, number[]>();
    const projectMarks = new Map<string, number[]>();
    for (const row of (subRes.data ?? []) as any[]) {
      const uid = row.portal_user_id as string | undefined;
      const work = Array.isArray(row.assignments) ? row.assignments[0] : row.assignments;
      if (!uid || row.grade == null || !isInTerm(work, row.submitted_at, term)) continue;
      if (work?.metadata?.result_eligible === false) continue;
      if (classId && work?.class_id && work.class_id !== classId && (!courseId || work.course_id !== courseId)) continue;
      // 8 out of 10 is 80%, not 8%.
      const outOf = Number(work?.max_points) > 0 ? Number(work.max_points) : 100;
      const g = (Number(row.grade) / outOf) * 100;
      if (!Number.isFinite(g)) continue;
      // A project is marked as a project, not as homework.
      const pile = work?.assignment_type === 'project' ? projectMarks : subMap;
      pile.set(uid, [...(pile.get(uid) ?? []), Math.max(0, Math.min(100, Math.round(g)))]);
    }

    // Home practice counts as homework. Only practice that was done is on record, so a home
    // with no phone loses nothing. Doing it earns 60 and each star adds 8, so trying never costs a child marks.
    if (practiceRes.error) console.error('[sync-evidence] home practice', practiceRes.error);
    for (const row of (practiceRes.data ?? []) as any[]) {
      if (termId && row.lesson_plans?.term_id !== termId) continue;
      subMap.set(row.student_id, [...(subMap.get(row.student_id) ?? []), 60 + Math.max(0, Math.min(5, Number(row.stars) || 0)) * 8]);
    }

    // 4. Process attendance
    if (attRes.error) throw attRes.error;
    const attMap = new Map<string, string[]>();
    for (const row of (attRes.data ?? []) as any[]) {
      const uid = row.user_id as string | undefined;
      if (!uid) continue;
      attMap.set(uid, [...(attMap.get(uid) ?? []), String(row.status ?? '')]);
    }

    const result: Record<string, PulledStudentEvidence> = {};
    let studentsWithEvidence = 0;

    for (const uid of allowedStudentIds) {
      const papers = paperMap.get(uid) ?? {};
      const first_test = papers.first_test?.mark ?? null;
      const second_test = papers.second_test?.mark ?? null;
      const examination = papers.examination?.mark ?? fallbackExamMap.get(uid)?.mark ?? null;
      const subs = subMap.get(uid) ?? [];
      const assignments = subs.length > 0 ? Math.round(subs.reduce((a, b) => a + b, 0) / subs.length) : null;
      const att = attendanceRate(attMap.get(uid) ?? []);
      const attendance = att.counted > 0 ? Math.round(att.percentage) : null;
      const project = projectMark({ marked: projectMarks.get(uid) ?? [], team: teamOf.get(uid) ?? null });

      const cbtCount = cbtCountMap.get(uid) ?? 0;
      const examCount = examCountMap.get(uid) ?? 0;

      const summaryParts: string[] = [];
      if (first_test) summaryParts.push(`1st ${first_test.earned}/${first_test.max}`);
      if (second_test) summaryParts.push(`2nd ${second_test.earned}/${second_test.max}`);
      if (examination) summaryParts.push(`Exam ${examination.earned}/${examination.max}`);
      if (assignments != null) summaryParts.push(`Assign ${assignments}%`);
      if (project) summaryParts.push(`Projects ${project.mark}%`);
      if (attendance != null) summaryParts.push(`Att ${attendance}%`);

      if (summaryParts.length > 0) studentsWithEvidence += 1;

      result[uid] = {
        first_test,
        second_test,
        examination,
        assignments,
        attendance,
        projects: project?.mark ?? null,
        projectsFrom: project?.words ?? null,
        cbtCount,
        examCount,
        assignmentCount: subs.length,
        attendanceCount: att.counted,
        attendanceAttended: att.attended,
        sourcesSummary: summaryParts.join(' · '),
        waitingToMark: waitingMap.get(uid) ?? 0,
      };
    }

    await logAudit(db, {
      action: 'reports_evidence_synced',
      actorId: profile.id,
      resourceType: classId ? 'class' : 'progress_report',
      resourceId: classId ?? allowedStudentIds[0] ?? null,
      tableName: 'student_progress_reports',
      newValue: `Synced evidence for ${studentsWithEvidence}/${allowedStudentIds.length} students`,
      newValues: {
        summary: `Synced CBT & classwork evidence for ${studentsWithEvidence} of ${allowedStudentIds.length} students`,
        students_checked: allowedStudentIds.length,
        students_with_evidence: studentsWithEvidence,
      },
      request: req,
    });

    return NextResponse.json({
      data: result,
      meta: {
        studentsChecked: allowedStudentIds.length,
        studentsWithEvidence,
        homeworkSet,
        waiting: [...waitingExams.values()].sort((a, b) => b.count - a.count),
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Could not sync student evidence' }, { status: 500 });
  }
}
