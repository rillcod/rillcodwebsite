import { schemeWeeks, type SchemeWeek } from '@/lib/academic/term-scheme';

/** One term of the course a class follows for the session, and where its topics came from. */
export type SessionTerm = {
  number: 1 | 2 | 3; label: string;
  /** `class`: the class's own plan. `released`: the course, ready to teach. `draft`: written, not released. */
  source: 'class' | 'released' | 'draft' | 'none';
  weeks: SchemeWeek[];
  /** Most lessons were already taught in an earlier term. */
  repeats: boolean;
};
const NAMES = { 1: 'First Term', 2: 'Second Term', 3: 'Third Term' } as const;
type Terms = { terms?: unknown } | null | undefined;

/** Exactly this term of this year. A missing term is missing: another term's topics never stand in for it. */
function weeksOf(content: Terms, term: number, year: number): unknown[] {
  const rows = (Array.isArray(content?.terms) ? content.terms : []) as Array<{ term?: unknown; year?: unknown; weeks?: unknown }>;
  const found = rows.find((row) => Number(row?.term) === term && (Number(row?.year ?? 1) || 1) === year);
  return Array.isArray(found?.weeks) ? found.weeks : [];
}

const plain = (topic: string) => topic.toLowerCase().replace(/^[^:]*:\s*(?=.{8})/, '').replace(/&/g, 'and').replace(/\(.*?\)/g, '').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
const topics = (weeks: readonly SchemeWeek[]) => weeks.filter((week) => week.kind === 'lesson' && !week.carried).map((week) => plain(week.topic)).filter((topic) => topic.length > 3);
/** True when half or more of these lessons are lessons the learners have already had. */
function repeated(weeks: readonly SchemeWeek[], before: readonly string[]): boolean {
  const now = topics(weeks);
  return now.length > 1 && now.filter((topic) => before.some((old) => old.includes(topic) || topic.includes(old))).length * 2 >= now.length;
}

/** First to Third Term of one course: the class's own plan first, then the released course, then the draft. */
export function sessionTerms(input: {
  year: number; starts: Partial<Record<number, string | null>>;
  own: ReadonlyArray<{ term: number; planData: unknown }>;
  released: readonly Terms[];
  /** Only an administrator is given this. */
  draft?: Terms;
}): SessionTerm[] {
  const before: string[] = [];
  return ([1, 2, 3] as const).map((number) => {
    const make = (source: SessionTerm['source'], planData: unknown) => ({ number, label: NAMES[number], source, weeks: schemeWeeks(planData, input.starts[number] ?? null) });
    const settle = (item: ReturnType<typeof make>): SessionTerm => { const repeats = repeated(item.weeks, before); before.push(...topics(item.weeks)); return { ...item, repeats }; };
    const own = input.own.find((row) => row.term === number);
    const choices = [
      own && make('class', own.planData),
      ...input.released.map((content) => make('released', { weeks: weeksOf(content, number, input.year) })),
      make('draft', { weeks: weeksOf(input.draft, number, input.year) }),
    ];
    const written = choices.filter((item): item is ReturnType<typeof make> => !!item && item.weeks.length > 0);
    // The class's own plan is what is taught. After that, a version that repeats old lessons loses to one that does not.
    const best = written.find((item) => item.source === 'class') ?? written.find((item) => !repeated(item.weeks, before)) ?? written[0];
    return best ? settle(best) : { number, label: NAMES[number], source: 'none' as const, weeks: [], repeats: false };
  });
}
