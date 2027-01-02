import { measuredAttendancePercentage } from '@/lib/attendance/policy';
import { learnerClassIds } from '@/lib/programmes/places';
import { allRows } from '@/lib/supabase/fetch-all-rows';

/**
 * One child's month, from what teachers and the child really recorded. Anything that was not recorded is left
 * out of the note: an empty register is a gap in our records, never "your child did not come".
 */
export type MonthFacts = {
  name: string;
  /** Lessons the teacher ticked as taught, in order. */
  taught: string[];
  /** The next lesson on the class plan. */
  next: string | null;
  /** Of the lessons the register was marked for. */
  attendance: number | null;
  onlineClasses: number;
  homework: number;
  tests: number;
  newResult: boolean;
  lessonsOpened: number;
  points: number;
};

const read = async <T = any>(what: string, query: any): Promise<T[]> => {
  const { data, error } = await allRows<any>(query);
  // A failed read must never become "0" in an email a parent takes as fact.
  if (error) throw new Error(`${what}: ${error.message}`);
  return data ?? [];
};

type Tick = { lesson_plan_id: string | null; week_number: number; completed_at: string };
type Plan = { id: string; plan_data: any };
const weeksOf = (plan: Plan): Array<{ week: number; topic: string }> => (Array.isArray(plan.plan_data?.weeks) ? plan.plan_data.weeks : [])
  .map((w: any) => ({ week: Number(w?.week), topic: String(w?.topic ?? '').trim() })).filter((w: any) => w.week > 0 && w.topic).sort((a: any, b: any) => a.week - b.week);

/** `ticks` are every taught week of the child's plans; only those since `since` are this month's. */
export function taughtAndNext(ticks: readonly Tick[], plans: readonly Plan[], since: string): { taught: string[]; next: string | null } {
  const taught: string[] = [];
  let next: string | null = null, latest = '';
  for (const plan of plans) {
    const mine = ticks.filter((t) => t.lesson_plan_id === plan.id);
    const lately = mine.filter((t) => t.completed_at >= since);
    if (!lately.length) continue;
    const weeks = weeksOf(plan), done = new Set(mine.map((t) => t.week_number)), now = new Set(lately.map((t) => t.week_number));
    for (const w of weeks) if (now.has(w.week) && !taught.includes(w.topic)) taught.push(w.topic);
    const last = lately.reduce((a, t) => (t.completed_at > a ? t.completed_at : a), '');
    const far = Math.max(...done);
    const coming = weeks.find((w) => w.week > far && !done.has(w.week));
    // With two courses, the one taught last says what comes next.
    if (coming && last > latest) { next = coming.topic; latest = last; }
  }
  return { taught, next };
}

export async function monthFacts(db: any, child: { studentId: string; userId: string; classId: string | null; name: string }, since: string): Promise<MonthFacts> {
  const classes = await learnerClassIds(db, { id: child.userId, class_id: child.classId });
  const [ticks, register, online, homework, tests, results, opened, points] = await Promise.all([
    classes.length ? read<Tick>('weeks taught', db.from('curriculum_week_tracking').select('id, lesson_plan_id, week_number, completed_at').in('class_id', classes).eq('status', 'completed').not('completed_at', 'is', null).order('id')) : [],
    // The register names a learner by account. Very old lines used the student record instead.
    read('register', db.from('attendance').select('id, status').or(`user_id.eq.${child.userId},student_id.eq.${child.studentId}`).gte('created_at', since).order('id')),
    read('online classes', db.from('live_session_attendance').select('id, session_id').eq('portal_user_id', child.userId).gte('joined_at', since).order('id')),
    read('homework', db.from('assignment_submissions').select('id').eq('portal_user_id', child.userId).gte('submitted_at', since).order('id')),
    read('tests', db.from('cbt_sessions').select('id, exam_id').eq('user_id', child.userId).gte('end_time', since).order('id')),
    read('results', db.from('student_progress_reports').select('id').eq('student_id', child.userId).eq('is_published', true).gte('published_at', since).order('id')),
    read('lessons opened', db.from('lesson_progress').select('id').eq('portal_user_id', child.userId).gte('last_accessed_at', since).order('id')),
    read('points', db.from('point_transactions').select('id, points').eq('portal_user_id', child.userId).gte('created_at', since).order('id')),
  ]);
  const planIds = [...new Set(ticks.filter((t) => t.completed_at >= since).map((t) => t.lesson_plan_id).filter(Boolean))] as string[];
  const plans = planIds.length ? await read<Plan>('class plans', db.from('lesson_plans').select('id, plan_data').in('id', planIds).order('id')) : [];
  const rate = measuredAttendancePercentage(register.map((r: any) => r.status));
  return {
    name: child.name, ...taughtAndNext(ticks, plans, since),
    attendance: rate == null ? null : Math.round(rate),
    onlineClasses: new Set(online.map((r: any) => r.session_id)).size,
    homework: homework.length, tests: new Set(tests.map((r: any) => r.exam_id)).size, newResult: results.length > 0, lessonsOpened: opened.length,
    points: points.reduce((sum: number, p: any) => sum + (Number(p.points) || 0), 0),
  };
}

export const hasNews = (f: MonthFacts) => f.taught.length > 0 || f.attendance !== null || f.onlineClasses > 0 || f.homework > 0 || f.tests > 0 || f.newResult || f.lessonsOpened > 0 || f.points > 0;

const MOST_TOPICS = 6;
/** The rows a parent reads for one child. Only what happened. */
export function sayMonth(f: MonthFacts): Array<[label: string, value: string]> {
  const more = f.taught.length - MOST_TOPICS;
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return ([
    f.taught.length > 0 && ['What the class learnt', `${f.taught.slice(0, MOST_TOPICS).join('; ')}${more > 0 ? `; and ${more} more` : ''}`],
    f.attendance !== null && ['Came to class', `${f.attendance}% of the lessons marked`],
    f.onlineClasses > 0 && ['Online classes joined', String(f.onlineClasses)],
    f.lessonsOpened > 0 && ['Lessons opened at home', String(f.lessonsOpened)],
    f.homework > 0 && ['Home practice handed in', String(f.homework)],
    f.tests > 0 && ['Tests', count(f.tests, 'test written', 'tests written')],
    f.newResult && ['Result', 'A new report card is ready to read'],
    f.points > 0 && ['Points earned', String(f.points)],
    !!f.next && ['What comes next', f.next],
  ] as Array<[string, string] | false>).filter((row): row is [string, string] => !!row);
}
