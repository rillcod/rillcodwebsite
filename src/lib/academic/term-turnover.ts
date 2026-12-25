/**
 * What happens to a class when a new term begins.
 *
 * A class only moved to the new term when somebody opened its page, and its delivery
 * period never moved at all. The database allows one plan per class, course and period, so
 * the new term's plan would have been refused as a copy of the last one.
 */
import { openTerm, type TurnoverTerm } from '@/lib/academic/school-terms';
import { isClosedClass } from '@/lib/classes/naming';
import { planDataForTerm, termNumberFrom, type ReleaseContent } from '@/lib/academic/plan-from-release';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';

type DbClient = { from: (table: string) => any; rpc: (name: any, args?: any) => any };

export type TurnoverClass = { id: string; status?: string | null; term_id: string | null; enrollmentType: string | null };

const one = <T>(value: T | T[] | null | undefined): T | null => (Array.isArray(value) ? value[0] ?? null : value ?? null);

/**
 * Classes still on an earlier term of the same school year. A new school year is left alone:
 * learners are promoted then, and that is a person's decision.
 */
export function classesToMove(classes: readonly TurnoverClass[], terms: readonly TurnoverTerm[], today: string): { term: TurnoverTerm | null; ids: string[] } {
  const term = openTerm(terms, today);
  if (!term) return { term: null, ids: [] };
  const earlier = new Set(terms.filter((row) => row.academic_year === term.academic_year && row.term_number < term.term_number).map((row) => row.id));
  return {
    term,
    ids: classes.filter((row) => row.term_id && earlier.has(row.term_id) && !isClosedClass(row)
      && (!row.enrollmentType || row.enrollmentType === 'school' || row.enrollmentType === 'online')).map((row) => row.id),
  };
}

export async function moveClassesToOpenTerm(db: DbClient, today = schoolCalendarDate(new Date())): Promise<{ termLabel: string | null; moved: number }> {
  const { error: syncError } = await db.rpc('sync_academic_terms_is_current');
  if (syncError) throw new Error(`The current term could not be set: ${syncError.message}`);
  const [{ data: terms, error: termError }, { data: classes, error: classError }] = await Promise.all([
    db.from('academic_terms').select('id, academic_year, term_label, term_number, start_date, end_date'),
    allRows<any>(db.from('classes').select('id, status, term_id, academic_offerings(enrollment_type)').not('term_id', 'is', null)),
  ]);
  if (termError ?? classError) throw new Error(`Classes could not be moved to the new term: ${(termError ?? classError)!.message}`);
  const { term, ids } = classesToMove(
    (classes ?? []).map((row: any) => ({ ...row, enrollmentType: one<any>(row.academic_offerings)?.enrollment_type ?? null })), terms ?? [], today);
  for (let i = 0; term && i < ids.length; i += 50) {
    const { error } = await db.from('classes').update({ term_id: term.id, updated_at: new Date().toISOString() }).in('id', ids.slice(i, i + 50));
    if (error) throw new Error(`Classes could not be moved to ${term.term_label}: ${error.message}`);
  }
  return { termLabel: term?.term_label ?? null, moved: ids.length };
}

/** Before a new term's plan is made, the class's delivery period must be that term's, not the last one's. */
export async function matchPeriodToTerm(
  db: DbClient,
  input: { classId: string; enrollmentType: string | null; periodStart: string | null; termStart: string | null; actorId: string | null },
): Promise<void> {
  if (!input.termStart || !input.periodStart || input.periodStart === input.termStart) return;
  const { error } = await db.rpc('ensure_class_academic_pathway', {
    p_class_id: input.classId, p_enrollment_type: input.enrollmentType || 'school', p_preferred_offering_id: null, p_actor_id: input.actorId,
  });
  if (error) throw new Error(error.message);
}

/** Whether the released curriculum has topics of its own for this term. */
export function releaseCoversTerm(content: unknown, termLabel: string, programmeYear?: number | null): boolean {
  const wanted = termNumberFrom(termLabel);
  const found = planDataForTerm(content as ReleaseContent, termLabel, programmeYear);
  return !!found && (wanted === null || found.source_term === undefined || found.source_term === wanted);
}

/**
 * True when the release has nothing for this term and the class has already been through an
 * earlier one, so filling the gap would teach the same topics twice. A class that is only now
 * starting still begins at the beginning.
 */
export async function wouldRepeatTopics(
  db: DbClient,
  input: { classId: string; courseId: string; termId: string | null; termLabel: string; content: unknown; programmeYear?: number | null },
): Promise<boolean> {
  if (!input.termId || releaseCoversTerm(input.content, input.termLabel, input.programmeYear)) return false;
  const { data, error } = await db.from('lesson_plans').select('id').eq('class_id', input.classId).eq('course_id', input.courseId)
    .not('term_id', 'is', null).neq('term_id', input.termId).limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

/** Only this term's topics, or the first ones when the class is just starting. */
export function contentForTerm<T extends Record<string, unknown>>(content: T, termNumber: number | null | undefined): T {
  const terms = Array.isArray(content?.terms) ? (content.terms as any[]) : [];
  const filled = terms.filter((term) => Array.isArray(term?.weeks) && term.weeks.length > 0);
  if (!termNumber || filled.length < 2) return content;
  const own = filled.filter((term) => Number(term.term) === Number(termNumber));
  return { ...content, terms: own.length ? own : filled.slice(0, 1) };
}

/**
 * The one check before any new term plan is made, by the daily job or by a person.
 * Returns why it cannot be made, or null when the class is ready for it.
 */
export async function readyForTermPlan(db: DbClient, input: {
  classId: string; courseId: string; termId: string | null; termLabel: string; termStart: string | null;
  periodStart: string | null; enrollmentType: string | null; actorId: string | null; content: unknown;
}): Promise<string | null> {
  if (!input.termId) return null;
  if (await wouldRepeatTopics(db, input)) return noTopicsYet(input.termLabel);
  await matchPeriodToTerm(db, input);
  return null;
}

export const noTopicsYet = (termLabel: string) =>
  `The released curriculum has no ${termLabel} topics yet. Release them in the curriculum builder and this class is set up by itself.`;
