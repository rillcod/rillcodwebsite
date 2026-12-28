import { withTimeout } from '@/lib/async-timeout';
import { loadAcademicTermBounds, type AcademicTermBounds } from '@/lib/cbt/session';
import { requiredReportRead } from '@/lib/reports/required-report-read';

/** Every report of one learner, newest first. One read answers "this term", "last time" and "earlier reports". */
export async function readLearnerReports<T>(db: any, learner: { id: string; full_name?: string | null }): Promise<T[]> {
  const all = db.from('student_progress_reports').select('*');
  // A learner from before the portal has no account, so the name is all there is.
  const mine = learner.id.startsWith('students-') ? all.eq('student_name', learner.full_name ?? '') : all.eq('student_id', learner.id);
  const { data } = await requiredReportRead<T[] | null>(mine.order('updated_at', { ascending: false }).limit(60));
  return data ?? [];
}

type Filed = { report_term?: string | null; report_period?: string | null; course_id?: string | null; course_name?: string | null };

/**
 * The report this term's work belongs to. A term may hold several courses for
 * one learner, so the newest is never opened merely because it was saved last.
 */
export function pickTermReport<T extends Filed>(newestFirst: T[], want: { term?: string | null; period?: string | null; courseId?: string | null; courseName?: string | null }) {
  const inTerm = newestFirst.filter((r) => (!want.term || r.report_term === want.term) && (!want.period || r.report_period === want.period));
  const name = String(want.courseName ?? '').trim().toLowerCase();
  const report = (want.courseId && inTerm.find((r) => r.course_id === want.courseId))
    || (name && inTerm.find((r) => String(r.course_name ?? '').toLowerCase() === name))
    || (!want.courseId && !name && inTerm[0])
    || null;
  return { report, inTerm };
}

export type WorkScope = { studentId: string; classId: string | null; termId: string | null; courseId: string | null; schoolId: string | null; needPapers: boolean };
type Rows = { data: any };
export type MarkedWork = { attendance: Rows; submissions: Rows; assignments: Rows; cbt: Rows; labs: Rows; portfolio: Rows; exams: Rows; written: Rows; termBounds: AcademicTermBounds | null; evidence: any };

/** Everything recorded for one learner this term, asked for in one go. Nothing here is saved or changed. */
export async function gatherMarkedWork(db: any, { studentId, classId, termId, courseId, schoolId, needPapers }: WorkScope): Promise<MarkedWork> {
  const none: Rows = { data: [] };
  // The term decides which lessons count; the lesson list is only needed without one.
  const register = async () => {
    const marks = () => db.from('attendance').select('status').eq('user_id', studentId);
    if (termId) return marks().eq('term_id', termId);
    if (!classId) return none;
    const { data } = await withTimeout(db.from('class_sessions').select('id').eq('class_id', classId).eq('is_active', true), none, 'class lessons');
    const ids = (data ?? []).map((row: any) => row.id).slice(0, 150);
    return ids.length ? marks().in('session_id', ids) : none;
  };
  const submissions = db.from('assignment_submissions')
    .select(courseId ? 'id, grade, status, assignments!inner(assignment_type, course_id, max_points, term_id)' : 'id, grade, status, assignments(assignment_type, max_points, term_id)')
    .eq('portal_user_id', studentId).in('status', ['submitted', 'late', 'resubmitted', 'graded', 'moderated', 'published']);
  const assignments = courseId ? db.from('assignments').select('id, term_id, class_id').eq('course_id', courseId).eq('is_active', true) : null;
  const exams = classId || courseId ? db.from('cbt_exams').select('id, title, metadata, class_id, course_id, program_id, term_id, created_at') : null;
  // The server can read papers this browser may not. Its marks only fill papers the report does not hold yet.
  const evidence = async () => {
    if (!needPapers || /^(manual|students)-/.test(studentId)) return null;
    try {
      const res = await fetch('/api/reports/sync-evidence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentIds: [studentId], classId: classId || undefined, courseId: courseId || undefined, schoolId: schoolId || undefined, termId: termId || undefined }),
      });
      return res.ok ? (await res.json().catch(() => ({})))?.data?.[studentId] ?? null : null;
    } catch { return null; }
  };
  const [rows, termBounds, pulled] = await Promise.all([
    withTimeout(Promise.all([
      register(),
      courseId ? submissions.eq('assignments.course_id', courseId) : submissions,
      assignments ? (termId ? assignments.or(`term_id.eq.${termId},term_id.is.null`) : assignments) : none,
      db.from('cbt_sessions').select('id, score, status, needs_grading, end_time, cbt_exams(id, title, class_id, course_id, program_id, metadata, term_id)').eq('user_id', studentId).order('score', { ascending: false }),
      db.from('lab_projects').select('id').eq('user_id', studentId),
      db.from('portfolio_projects').select('id').eq('user_id', studentId),
      exams ? (classId && courseId ? exams.or(`class_id.eq.${classId},course_id.eq.${courseId}`) : classId ? exams.eq('class_id', classId) : exams.eq('course_id', courseId)) : none,
      db.from('exam_attempts').select('percentage, score, total_points, status, created_at, exams(id, title, course_id, class_id)').eq('portal_user_id', studentId).eq('status', 'graded'),
    ]), Array(8).fill(none), 'marked work'),
    loadAcademicTermBounds(db, termId),
    evidence(),
  ]);
  const [attendance, submitted, set, cbt, labs, portfolio, papers, written] = rows as Rows[];
  return { attendance, submissions: submitted, assignments: set, cbt, labs, portfolio, exams: papers, written, termBounds, evidence: pulled };
}

/** Holds work fetched early for the next learner. Used once, and never when it is old. */
export function createShelf(maxAgeMs = 180_000, now = () => Date.now()) {
  const held = new Map<string, { at: number; work: Promise<any> }>();
  const fresh = (key: string) => { const item = held.get(key); return item && now() - item.at < maxAgeMs ? item : null; };
  return {
    keep<T>(key: string, read: () => Promise<T>): Promise<T> {
      const ready = fresh(key);
      if (ready) return ready.work;
      const work = read();
      held.set(key, { at: now(), work });
      work.catch(() => held.delete(key));
      return work;
    },
    take<T>(key: string, read: () => Promise<T>): Promise<T> {
      const ready = fresh(key);
      held.delete(key);
      return ready ? ready.work.catch(read) : read();
    },
    clear: () => held.clear(),
  };
}
