/**
 * Where a class is in its course.
 *
 * A course is one path: Part 1, Part 2, Part 3 and on. A school may join in any term, so the
 * calendar cannot say what a class learns. A class does the part after the last one it did, and a
 * class that is only starting begins at Part 1. The office can start one school or class at another
 * part, in its delivery schedule. Released courses still store a year and a term: that is the part.
 */
type DbClient = { from: (table: string) => any };
type Row = Record<string, any>;

const whole = (value: unknown): number | null => {
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 ? number : null;
};

export const partOf = (year: unknown, term: unknown): number => ((whole(year) ?? 1) - 1) * 3 + (whole(term) ?? 1);
export const partPlace = (part: number): { year: number; term: number } => ({ year: Math.floor((part - 1) / 3) + 1, term: ((part - 1) % 3) + 1 });
export const partLabel = (part: number): string => `Part ${part}`;
/** The name of a stored year and term of a course. */
export const partName = (term: unknown, year: unknown = 1): string => partLabel(partOf(year, term));

/** A name somebody gave this part. Older courses were only titled "First Term", which is not a name. */
export const ownTitle = (title: unknown): string => {
  const words = typeof title === 'string' ? title.trim() : '';
  return /^(first|second|third)\s+term$|^(term|part)\s*\d+$/i.test(words) ? '' : words;
};

/** The part a saved plan teaches. Plans made before parts were saved follow their topics, then their calendar term. */
export function partOfPlan(planData: unknown, calendarTerm?: number | null): number {
  const plan = (planData ?? {}) as Row;
  const saved = whole(plan.course_part);
  if (saved) return saved;
  const first = Array.isArray(plan.weeks) ? plan.weeks[0]?.official_position : null;
  if (whole(first?.programme_term)) return partOf(first.programme_year, first.programme_term);
  return partOf(plan.curriculum_year, calendarTerm);
}

export type ClassPart = {
  part: number;
  /** The class has already done part of this course. */
  begun: boolean;
};
type Term = { academic_year?: string | null; term_number?: number | null };
const order = (term: Term) => `${term.academic_year ?? ''}:${term.term_number ?? 0}`;

export function choosePart(input: {
  now: Term;
  earlier: ReadonlyArray<{ planData: unknown; term: Term }>;
  schedule?: Row | null;
}): ClassPart {
  const done = input.earlier
    .filter((plan) => plan.term.academic_year && order(plan.term) < order(input.now) && (plan.planData as Row | null)?.weeks?.length)
    .sort((a, b) => order(a.term).localeCompare(order(b.term)));
  const start = partOf(input.schedule?.curriculum_year_number, input.schedule?.curriculum_term_number);
  // The office set this class on its own path from this term.
  if (input.schedule?.class_id && Number(input.schedule.entry_term_number) === Number(input.now.term_number)
    && (!input.schedule.academic_term_id || !done.length)) return { part: start, begun: done.length > 0 };
  const last = done.at(-1);
  return last ? { part: partOfPlan(last.planData, last.term.term_number) + 1, begun: true } : { part: start, begun: false };
}

/** The part a class does in a term. A plan that already has topics keeps its own part. */
export async function classPart(db: DbClient, input: {
  classId: string; courseId: string; termId: string; term: Term; planData?: unknown; schedule?: Row | null; content: unknown;
}): Promise<ClassPart> {
  if ((input.planData as Row | null)?.weeks?.length) return { part: partOfPlan(input.planData, input.term.term_number), begun: true };
  const { data, error } = await db.from('lesson_plans').select('plan_data, academic_terms(academic_year, term_number)')
    .eq('class_id', input.classId).eq('course_id', input.courseId).not('term_id', 'is', null).neq('term_id', input.termId);
  if (error) throw new Error(error.message);
  const earlier = (data ?? []).map((row: Row) => ({ planData: row.plan_data, term: (Array.isArray(row.academic_terms) ? row.academic_terms[0] : row.academic_terms) ?? {} }));
  return withTopics(choosePart({ now: input.term, earlier, schedule: input.schedule }), input.content);
}

/** A course that does not open with this part starts a new class at the first part it has. */
export function withTopics(place: ClassPart, content: unknown): ClassPart {
  const first = filledTerms(content)[0];
  return place.begun || !first || courseHasPart(content, place.part) ? place : { ...place, part: partOf(first.year, first.term) };
}

const filledTerms = (content: unknown): Row[] => {
  const terms = (content as Row | null)?.terms;
  return Array.isArray(terms) ? terms.filter((term: Row) => Array.isArray(term?.weeks) && term.weeks.length > 0) : [];
};

/** Whether a released course has topics of its own for this part. Weeks with no parts at all count. */
export function courseHasPart(content: unknown, part: number): boolean {
  const terms = filledTerms(content);
  if (terms.length) return terms.some((term) => partOf(term.year, term.term) === part);
  const flat = (content as Row | null)?.weeks;
  return Array.isArray(flat) && flat.length > 0;
}

/** Only this part's topics, or the first ones when the course does not have it. */
export function contentForPart<T extends Record<string, unknown>>(content: T, part: number | null | undefined): T {
  const filled = filledTerms(content);
  if (!part || filled.length < 2) return content;
  const own = filled.filter((term) => partOf(term.year, term.term) === part);
  return { ...content, terms: own.length ? own : filled.slice(0, 1) };
}

export const noPartYet = (part: number) =>
  `The released course has no ${partLabel(part)} yet. Release it in the curriculum builder and this class is set up by itself.`;
