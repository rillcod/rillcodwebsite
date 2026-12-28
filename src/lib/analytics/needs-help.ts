import { onlyHere } from '@/lib/academic/standing';
import type { SupabaseClient } from '@supabase/supabase-js';
import { measuredAttendancePercentage } from '@/lib/attendance/policy';
import { allRows } from '@/lib/supabase/fetch-all-rows';

/** What we know about one learner this term. An empty list means nothing was recorded, which is never held against them. */
export interface Evidence {
  /** The register, newest first. */
  register: Array<{ status: string | null; needs_help?: boolean | null }>;
  /** Marks as percentages. */
  marks: number[];
  /** Pieces of work past their date that at least half of the class handed in and this learner did not. */
  missingWork: number;
}
export interface NeedsHelp { id: string; name: string; classId: string | null; className: string; reasons: string[] }

const times = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Why this learner needs a person to look in, in plain words with the numbers. Empty when there is no reason. */
export function reasonsToHelp({ register, marks, missingWork }: Evidence): string[] {
  const lately = register.slice(0, 6);
  const asked = lately.filter((row) => row.needs_help).length;
  const missed = lately.filter((row) => row.status === 'absent').length;
  const rate = measuredAttendancePercentage(lately.map((row) => row.status ?? ''));
  const average = marks.length ? Math.round(marks.reduce((sum, mark) => sum + mark, 0) / marks.length) : null;
  return [
    asked > 0 && `The teacher marked "needs help" in ${times(asked, 'lesson', 'lessons')}`,
    missed >= 2 && rate != null && rate <= 60 && `Missed ${missed} of the last ${times(lately.length, 'lesson', 'lessons')}`,
    average !== null && average < 50 && `Average mark ${average}% from ${times(marks.length, 'test or task', 'tests and tasks')}`,
    missingWork > 0 && `${times(missingWork, 'piece of work', 'pieces of work')} not handed in, though most of the class did`,
  ].filter((reason): reason is string => !!reason);
}

export interface HelpScope { schoolIds?: string[]; classIds?: string[] }
const DAYS = 100;

function groupBy(rows: any[], key: (row: any) => string | null | undefined) {
  const groups = new Map<string, any[]>();
  for (const row of rows) {
    const id = key(row);
    if (!id) continue;
    const group = groups.get(id);
    if (group) group.push(row); else groups.set(id, [row]);
  }
  return groups;
}

/**
 * Learners who need help now, most reasons first. `known` is how many learners have any record at all,
 * so a page can tell "nobody needs help" from "nothing has been recorded yet".
 * The caller must already have checked who is asking. An empty list in the scope means nobody.
 */
export async function loadNeedsHelp(db: SupabaseClient<any>, scope: HelpScope = {}): Promise<{ learners: NeedsHelp[]; known: number; total: number }> {
  if (scope.schoolIds?.length === 0 || scope.classIds?.length === 0) return { learners: [], known: 0, total: 0 };
  const now = Date.now();
  const since = new Date(now - DAYS * 86_400_000).toISOString();
  let people = db.from('portal_users').select('id, full_name, class_id').eq('role', 'student').eq('is_active', true).not('class_id', 'is', null);
  if (scope.schoolIds) people = people.in('school_id', scope.schoolIds);
  if (scope.classIds) people = people.in('class_id', scope.classIds);
  const reads = await Promise.all([
    allRows(people),
    allRows(db.from('classes').select('id, name, status')),
    allRows(db.from('attendance').select('id, user_id, student_id, status, needs_help, created_at').gte('created_at', since)),
    allRows(db.from('cbt_sessions').select('id, user_id, score').in('status', ['passed', 'failed']).gte('start_time', since)),
    allRows(db.from('assignment_submissions').select('id, portal_user_id, assignment_id, grade, assignments(max_points)').gte('submitted_at', since)),
    allRows(db.from('assignments').select('id, class_id, due_date').eq('is_active', true).gte('due_date', since).lt('due_date', new Date(now).toISOString())),
  ]);
  // A list built on half the records would name the wrong children.
  const broken = reads.find((read) => read.error);
  if (broken) throw new Error(broken.error!.message);
  const [learners, classes, register, tests, handedIn, work] = reads.map((read) => (read.data ?? []) as any[]);

  const classById = new Map(classes.map((one) => [one.id, one]));
  const active = (await onlyHere(db, learners)).filter((one) => !['completed', 'archived', 'inactive'].includes(classById.get(one.class_id)?.status));
  const registerBy = groupBy(register, (row) => row.user_id ?? row.student_id);
  const testsBy = groupBy(tests, (row) => row.user_id);
  const workBy = groupBy(handedIn, (row) => row.portal_user_id);
  const membersOf = groupBy(active, (one) => one.class_id);
  const classOf = new Map(active.map((one) => [one.id, one.class_id]));
  const senders = groupBy(handedIn, (row) => row.assignment_id);
  // Work counts only when at least half of the class managed it. Otherwise the work, or the date, was the problem.
  const fairWork = groupBy(work.filter((task) => {
    const members = membersOf.get(task.class_id)?.length ?? 0;
    const sent = new Set((senders.get(task.id) ?? []).map((row) => row.portal_user_id).filter((id) => classOf.get(id) === task.class_id)).size;
    return members > 0 && sent * 2 >= members;
  }), (task) => task.class_id);

  let known = 0;
  const found: NeedsHelp[] = [];
  for (const one of active) {
    const own = workBy.get(one.id) ?? [];
    const evidence: Evidence = {
      register: (registerBy.get(one.id) ?? []).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))),
      marks: [
        ...(testsBy.get(one.id) ?? []).filter((row) => row.score != null).map((row) => Number(row.score)),
        ...own.filter((row) => row.grade != null).map((row) => (Number(row.grade) / (Number(row.assignments?.max_points) || 100)) * 100),
      ].filter(Number.isFinite),
      missingWork: (fairWork.get(one.class_id) ?? []).filter((task) => !own.some((row) => row.assignment_id === task.id)).length,
    };
    if (evidence.register.length || evidence.marks.length || own.length) known++;
    const reasons = reasonsToHelp(evidence);
    if (reasons.length) found.push({ id: one.id, name: one.full_name ?? 'Learner', classId: one.class_id, className: classById.get(one.class_id)?.name ?? '', reasons });
  }
  found.sort((a, b) => b.reasons.length - a.reasons.length || a.className.localeCompare(b.className) || a.name.localeCompare(b.name));
  return { learners: found, known, total: active.length };
}
