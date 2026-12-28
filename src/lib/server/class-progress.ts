import { onlyHere } from '@/lib/academic/standing';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import type { ClassFacts, ClassProgressRow } from '@/lib/academic/class-progress';
import { waitsForMarking } from '@/lib/cbt/final-score';
import { schemeOverview } from '@/lib/server/scheme-overview';

/** Every open class with its topics taught, registers, marks and results for this term. */
export async function classProgress(admin: any, schoolIds: readonly string[] | null) {
  // The class list is quick to read, so topics and records are then loaded side by side.
  const [now, classes] = await Promise.all([
    admin.from('academic_terms').select('id, start_date, end_date').eq('is_current', true).limit(1).maybeSingle(),
    allRows<any>(schoolIds ? admin.from('classes').select('id').in('school_id', schoolIds) : admin.from('classes').select('id')),
  ]);
  if (now.error ?? classes.error) throw now.error ?? classes.error;
  if (!now.data || !classes.data?.length) return { termLabel: '', termOver: false, rows: [] as ClassProgressRow[] };
  const term = { id: now.data.id as string, start: now.data.start_date as string, end: now.data.end_date as string | null };
  const [overview, facts] = await Promise.all([
    schemeOverview(admin, schoolIds, { nextTerm: false }),
    classFacts(admin, classes.data.map((row: any) => row.id), term.id, term.start),
  ]);
  const termOver = Boolean(term.end) && new Date().toISOString().slice(0, 10) > String(term.end).slice(0, 10);
  return { termLabel: overview.termLabel, termOver, rows: overview.rows.map((row): ClassProgressRow => ({ ...row, facts: facts.get(row.classId)! })) };
}

async function classFacts(admin: any, ids: string[], termId: string, termStart: string): Promise<Map<string, ClassFacts>> {
  const inBatches = <T,>(list: string[], query: (batch: string[]) => any, size?: number) =>
    fetchRowsByIds<T>(list, (batch) => allRows<any>(query(batch)), size);

  const [learners, sessions, assignments, exams, reports] = await Promise.all([
    inBatches<any>(ids, (batch) => admin.from('portal_users').select('id, class_id').eq('role', 'student').eq('is_active', true).not('is_deleted', 'is', true).in('class_id', batch)),
    inBatches<any>(ids, (batch) => admin.from('class_sessions').select('id, class_id, attendance(count)').in('class_id', batch).gte('session_date', termStart.slice(0, 10))),
    inBatches<any>(ids, (batch) => admin.from('assignments').select('id, class_id').eq('term_id', termId).in('class_id', batch)),
    inBatches<any>(ids, (batch) => admin.from('cbt_exams').select('id, class_id').eq('term_id', termId).in('class_id', batch)),
    inBatches<any>(ids, (batch) => admin.from('student_progress_reports').select('id, class_id, student_id, is_published').eq('term_id', termId).in('class_id', batch)),
  ]);
  const [work, papers] = await Promise.all([
    inBatches<any>(assignments.data.map((row) => row.id), (batch) => admin.from('assignment_submissions').select('id, assignment_id, grade, status, submitted_at').in('assignment_id', batch)),
    inBatches<any>(exams.data.map((row) => row.id), (batch) => admin.from('cbt_sessions').select('id, exam_id, score, status, needs_grading').in('exam_id', batch)),
  ]);
  // A failed read must not look like a class that did nothing.
  const failed = [learners, sessions, assignments, exams, reports, work, papers].find((read) => read.error);
  if (failed) throw failed.error;

  const facts = new Map<string, ClassFacts>(ids.map((id) => [id, { learners: 0, registers: 0, marked: 0, waiting: 0, published: 0, drafts: 0 }]));
  const members = new Map<string, string>();
  for (const row of await onlyHere(admin, learners.data)) { facts.get(row.class_id)!.learners += 1; members.set(row.id, row.class_id); }
  for (const row of sessions.data) if (Number(row.attendance?.[0]?.count) > 0) facts.get(row.class_id)!.registers += 1;
  const classOf = new Map<string, string>([...assignments.data, ...exams.data].map((row) => [row.id, row.class_id]));
  for (const row of work.data) {
    const fact = facts.get(classOf.get(row.assignment_id)!)!;
    if (row.grade != null) fact.marked += 1;
    else if (row.submitted_at) fact.waiting += 1;
  }
  for (const row of papers.data) {
    const fact = facts.get(classOf.get(row.exam_id)!)!;
    if (waitsForMarking(row)) fact.waiting += 1;
    else if (row.score != null) fact.marked += 1;
  }
  // One learner counts once, and only in the class they are in now.
  const out = new Set<string>();
  const started = new Set<string>();
  for (const row of reports.data) if (members.get(row.student_id) === row.class_id) (row.is_published ? out : started).add(row.student_id);
  for (const id of out) facts.get(members.get(id)!)!.published += 1;
  for (const id of started) if (!out.has(id)) facts.get(members.get(id)!)!.drafts += 1;

  return facts;
}
