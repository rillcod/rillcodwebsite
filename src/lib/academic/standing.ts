import {
  classifyStudentSessionStatus,
  getSessionBoundary,
  shouldReplaceRosterRow,
  type StudentSessionStatus,
} from '@/lib/academic/session-scope';
import { isClosedClass } from '@/lib/classes/naming';
import { inferCanonicalEnrollmentTypeForClass, isTermlySchoolCalendar } from '@/lib/academic/enrollment-type';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';

export type Standing = StudentSessionStatus;
export type StandingLearner = {
  id: string;
  class_id?: string | null;
  is_active?: boolean | null;
  created_at?: string | null;
  enrollment_type?: string | null;
  metadata?: unknown;
};
type ClassKind = { type: string; endsOn: string | null; /** The class was put away. */ closed?: boolean };

/** One learner's standing from their row on the register. A holiday programme that is over is over for its learners too. */
export function standingOf(learner: StandingLearner, row: any | null, kind: ClassKind | null, boundary = getSessionBoundary()): Standing {
  if (kind && !isTermlySchoolCalendar(kind.type) && kind.endsOn && Date.parse(kind.endsOn) < Date.now()) return 'withdrawn';
  const said = classifyStudentSessionStatus(learner as any, row, { boundary, classEnrollmentType: kind?.type ?? null });
  // Last session's names in a class nobody teaches any more wait for no answer. Bringing the class back asks again.
  return said === 'carryover_unconfirmed' && kind?.closed ? 'withdrawn' : said;
}

const must = <T,>(read: { data: unknown; error: { message: string } | null }, what: string): T[] => {
  // Half the register would call children "left" who are here, so nothing is said at all.
  if (read.error) throw new Error(`${what}: ${read.error.message}`);
  return (read.data ?? []) as T[];
};

/**
 * Is each learner with us this school year? The one answer for every page, read from the register.
 * A learner nobody has checked yet is put on this year's register when they come to a lesson, hand in work, sit an exam or pay. A learner a person took off stays off.
 */
export async function loadStandings(db: any, learners: readonly StandingLearner[]): Promise<Map<string, Standing>> {
  const out = new Map<string, Standing>();
  if (!learners.length) return out;
  const boundary = getSessionBoundary();
  const ids = [...new Set(learners.map((one) => one.id))];
  const register = () => db.from('class_term_rosters').select('id, student_id, class_id, status, term_id, started_at, ended_at, reinstated_at');
  const [rows, classes] = await Promise.all([
    // A few learners are asked for by name. For a whole school list, reading the table once is quicker.
    ids.length <= 450 ? fetchRowsByIds<any>(ids, (some) => allRows<any>(register().in('student_id', some))) : allRows<any>(register()),
    fetchRowsByIds<any>([...new Set(learners.map((one) => one.class_id).filter(Boolean) as string[])],
      (some) => db.from('classes').select('id, name, status, school_id, academic_offerings(enrollment_type, ends_on)').in('id', some)),
  ]);
  const home = new Map(learners.map((one) => [one.id, one.class_id ?? null]));
  const latest = new Map<string, any>();
  // Joining any class this year, such as a holiday programme beside school, means the learner is here.
  const joined = new Set<string>();
  for (const row of must<any>(rows, 'register')) {
    if (!home.has(row.student_id)) continue;
    if (row.status === 'active' && Date.parse(row.reinstated_at || row.started_at || '') >= boundary.sessionStartMs) joined.add(row.student_id);
    if (shouldReplaceRosterRow(latest.get(row.student_id), row, home.get(row.student_id))) latest.set(row.student_id, row);
  }
  const kinds = new Map(must<any>(classes, 'classes').map((one): [string, ClassKind] => [one.id, {
    type: inferCanonicalEnrollmentTypeForClass({ academicOfferings: one.academic_offerings, className: one.name, schoolId: one.school_id }),
    endsOn: [one.academic_offerings].flat()[0]?.ends_on ?? null,
    closed: isClosedClass(one),
  }]));
  for (const one of learners) {
    const said = standingOf(one, latest.get(one.id) ?? null, kinds.get(one.class_id ?? '') ?? null, boundary);
    out.set(one.id, said === 'carryover_unconfirmed' && joined.has(one.id) ? 'confirmed_current' : said);
  }
  return out;
}

/** The same answer when only ids are at hand. */
export async function standingsById(db: any, ids: readonly string[]): Promise<Map<string, Standing>> {
  const people = await fetchRowsByIds<StandingLearner>(ids, (some) => db.from('portal_users').select('id, class_id, is_active, created_at, enrollment_type, metadata').in('id', some));
  return loadStandings(db, must<StandingLearner>(people, 'learners'));
}

/** Only learners who are here this year. Lessons, teams and notices are for them, never for last year's list. */
export async function onlyHere<T extends { id: string }>(db: any, rows: readonly T[]): Promise<T[]> {
  const standings = await standingsById(db, rows.map((one) => one.id));
  return rows.filter((one) => standings.get(one.id) === 'confirmed_current');
}

/** Everyone who has not left: those here this year, and those nobody has checked yet. */
export async function stillWithUs<T extends { id: string }>(db: any, rows: readonly T[]): Promise<T[]> {
  const standings = await standingsById(db, rows.map((one) => one.id));
  return rows.filter((one) => standings.get(one.id) !== 'withdrawn');
}

export type Headcount = { here: number; check: number; left: number };
/** Here, still to check, and left. The three always add up to everyone counted. */
export function headcount(standings: Iterable<Standing | null | undefined>): Headcount {
  const sum: Headcount = { here: 0, check: 0, left: 0 };
  for (const one of standings) sum[one === 'confirmed_current' ? 'here' : one === 'withdrawn' ? 'left' : 'check'] += 1;
  return sum;
}
