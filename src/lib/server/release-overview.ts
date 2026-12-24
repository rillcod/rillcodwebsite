import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { isClosedClass } from '@/lib/classes/naming';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';
import type { TurnoverTerm } from '@/lib/academic/school-terms';
import { editionInUse, releaseNote, releaseStep, releaseTermRows, termToRelease, TERM_NAMES, type ReleaseStep, type ReleaseTermRow } from '@/lib/curriculum/release-plan';

const one = <T>(value: T | T[] | null | undefined): T | null => (Array.isArray(value) ? value[0] ?? null : value ?? null);
const regular = (row: any) => { const type = one<any>(row.academic_offerings)?.enrollment_type; return !type || type === 'school'; };
type Named = { id: string; name: string; school: string };

export interface ReleaseOverview {
  curriculumId: string;
  courseTitle: string;
  session: string;
  term: number;
  termLabel: string;
  starts: string | null;
  /** The term being released for has already begun. */
  running: boolean;
  step: ReleaseStep;
  note: string;
  rows: ReleaseTermRow[];
  /** The copy schools use now for that term. */
  inUse: { id: string; title: string; publishedAt: string | null } | null;
  schools: { total: number; without: string[]; waiting: string[] };
  /** Classes that will take their topics from this release, and those that already have a plan. */
  classes: { total: number; willGet: number; keep: number; own: number; noCourse: Named[] };
}

/**
 * Everything the office needs before releasing a curriculum, from the records classes are
 * really set up from. It only reads. Session and term are worked out when they are not given.
 */
export async function releaseOverview(db: any, input: { curriculumId: string; session?: string | null; term?: number | null; today?: string }): Promise<{ overview: ReleaseOverview; content: unknown } | null> {
  const today = input.today ?? schoolCalendarDate(new Date());
  const { data: main, error: mainError } = await db.from('course_curricula')
    .select('id, course_id, school_id, content, courses(title, program_id)').eq('id', input.curriculumId).maybeSingle();
  if (mainError) throw new Error(mainError.message);
  if (!main || main.school_id) return null;
  const course = one<any>(main.courses);

  const [termRes, adoptionRes, schoolRes, classRes] = await Promise.all([
    db.from('academic_terms').select('id, academic_year, term_label, term_number, start_date, end_date'),
    allRows<any>(db.from('academic_curriculum_adoptions').select('id, school_id, release_id, academic_session, effective_term_number, auto_update')
      .eq('course_id', main.course_id).eq('status', 'active')),
    allRows<any>(db.from('schools').select('id, name').eq('status', 'approved')),
    allRows<any>(db.from('classes').select('id, name, status, school_id, current_course_id, program_id, schools(name), academic_offerings(enrollment_type)')
      .or(`current_course_id.eq.${main.course_id}${course?.program_id ? `,and(current_course_id.is.null,program_id.eq.${course.program_id})` : ''}`)),
  ]);
  const failed = termRes.error ?? adoptionRes.error ?? schoolRes.error ?? classRes.error;
  if (failed) throw new Error(failed.message);

  const terms: TurnoverTerm[] = termRes.data ?? [];
  const adoptions: any[] = adoptionRes.data ?? [];
  const editions = await fetchRowsByIds<any>(adoptions.map((row) => row.release_id), (ids) => db.from('academic_curriculum_releases')
    .select('id, title, status, published_at, content').in('id', ids).neq('status', 'retired'), 10);
  if (editions.error) throw new Error(editions.error.message);
  const edition = new Map<string, any>(editions.data.map((row) => [row.id, row]));
  const live = adoptions.filter((row) => edition.has(row.release_id));
  const usedFor = (session: string, term: number) => editionInUse(live.filter((row) => row.academic_session === session), term);
  const contentFor = (session: string, term: number) => edition.get(usedFor(session, term).releaseId ?? '')?.content ?? null;

  const planned = termToRelease(terms, today, (term) => releaseTermRows(null, () => contentFor(term.academic_year, term.term_number), term.term_number)
    .some((row) => row.year === 1 && row.term === term.term_number && row.released > 0));
  const session = input.session || planned?.academic_year || '';
  const term = Number(input.term) || (session === planned?.academic_year ? planned.term_number : 1);
  const calendar = terms.find((row) => row.academic_year === session && row.term_number === term) ?? null;

  const rows = releaseTermRows(main.content, (number) => contentFor(session, number), term);
  const now = usedFor(session, term);
  const optedOut = new Set(live.filter((row) => row.academic_session === session && row.auto_update === false).map((row) => row.school_id));
  const schools: any[] = schoolRes.data ?? [];
  const without = schools.filter((row) => now.bySchool.get(row.id) !== now.releaseId && !optedOut.has(row.id)).map((row) => row.name as string).sort();
  const waiting = schools.filter((row) => optedOut.has(row.id)).map((row) => row.name as string).sort();

  const open = (classRes.data ?? []).filter((row: any) => !isClosedClass(row));
  const teaching = open.filter((row: any) => row.current_course_id === main.course_id);
  const follow = teaching.filter(regular);
  const plans = calendar ? await fetchRowsByIds<any>(follow.map((row: any) => row.id), (ids) => db.from('lesson_plans')
    .select('id, class_id').in('class_id', ids).eq('course_id', main.course_id).eq('term_id', calendar.id).neq('status', 'archived')) : { data: [], error: null };
  if (plans.error) throw new Error(plans.error.message);
  const keep = new Set(plans.data.map((row) => row.class_id)).size;
  const current = edition.get(now.releaseId ?? '');
  return {
    content: main.content,
    overview: {
      curriculumId: main.id, courseTitle: course?.title ?? 'This course', session, term,
      termLabel: TERM_NAMES[term], starts: calendar?.start_date ?? null, running: !!calendar?.start_date && calendar.start_date <= today,
      step: releaseStep(rows, term, without.length), note: releaseNote(rows), rows,
      inUse: current ? { id: current.id, title: current.title, publishedAt: current.published_at ?? null } : null,
      schools: { total: schools.length, without, waiting },
      classes: {
        total: follow.length, keep, willGet: follow.length - keep, own: teaching.length - follow.length,
        noCourse: open.filter((row: any) => !row.current_course_id && regular(row)).map((row: any) => ({ id: row.id, name: row.name, school: one<any>(row.schools)?.name ?? '' })),
      },
    },
  };
}
