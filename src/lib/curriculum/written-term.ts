/**
 * What the AI is told before it writes a term, and what its answer must have before
 * the term is saved.
 *
 * An answer used to be saved as long as it held any term at all, so a short term, a
 * blank week or a topic learners had already done went straight into the curriculum.
 */
import { crammedWeeks } from "./pace";

type Row = Record<string, any>;

export type WrittenTerm = Row & { term: number; year: number; weeks: Row[] };

export type TermProblem = {
  /** The term cannot be saved like this. */
  blocks: boolean;
  week: number | null;
  /** Plain words: shown to the office, and sent back to the AI to correct. */
  message: string;
};

const TERM_NAMES: Record<number, string> = { 1: "First Term", 2: "Second Term", 3: "Third Term" };
const EMPTY_TOPIC = /^(tbd|tba|todo|topic|lesson|string|n\/?a|untitled|week\s*\d+|topic\s*\d+)\.?$/i;
/** Weeks that check or show learning come back every term, so their names may match. */
const CHECK_WEEK = /\b(assessment|examination|exam|test week|revision|checkpoint|showcase|presentation day|end[- ]of[- ]term|mid[- ]term)\b/i;
const SMALL_WORDS = new Set(
  "a an and the of to in on for with your our my using use introduction intro basics basic getting started more part how what simple".split(" ")
);

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
const row = (value: unknown): Row =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {};

export const isCheckWeek = (week: Row) =>
  week.type === "assessment" || week.type === "examination" || CHECK_WEEK.test(text(week.topic));

const topicWords = (topic: string) =>
  new Set(
    topic
      .toLowerCase()
      .replace(/[^a-z0-9+# ]+/g, " ")
      .split(/\s+/)
      .map((word) => (word.length > 4 ? word.replace(/s$/, "") : word))
      .filter((word) => word && !SMALL_WORDS.has(word))
  );

/** The same topic in the same or nearly the same words. */
export function sameTopic(a: string, b: string): boolean {
  const left = topicWords(a);
  const right = topicWords(b);
  if (!left.size || !right.size) return a.trim().toLowerCase() === b.trim().toLowerCase();
  const shared = [...left].filter((word) => right.has(word)).length;
  return shared / new Set([...left, ...right]).size >= 0.75;
}

export function hasActivity(week: unknown): boolean {
  const plan = row(row(week).lesson_plan);
  const classwork = row(plan.classwork);
  return (
    [plan.activities, plan.student_activities, plan.teacher_activities, row(week).activities].some(
      (items) => list(items).length > 0
    ) ||
    Boolean(text(plan.activity) || text(plan.classwork) || text(classwork.instructions) || text(classwork.title))
  );
}

export function hasCheck(week: unknown): boolean {
  const w = row(week);
  return Object.keys(row(w.assessment_plan)).length > 0 || list(w.assessments).length > 0 || Boolean(text(w.assessment));
}

/** Finds the term that was asked for. A single answer is taken as that term. */
export function pickTerm(answer: unknown, term: number, asked: readonly number[]): Row | null {
  const terms = list(row(answer).terms).map(row).filter((t) => list(t.weeks).length > 0);
  const named = terms.find((t) => Number(t.term) === term);
  if (named) return named;
  return asked.length === 1 && terms.length === 1 ? terms[0] : null;
}

/** Puts small untidy things right: week order and numbers, "Week 3:" in a title, blank points. */
export function tidyTerm(raw: Row, term: number, year: number): WrittenTerm {
  const weeks = list(raw.weeks)
    .map(row)
    .map((week, index) => ({ week, at: Number(week.week ?? week.week_number) || index + 1, index }))
    .sort((a, b) => a.at - b.at || a.index - b.index)
    .map(({ week }, index) => {
      const topic = (text(week.topic) || text(week.title)).replace(/^week\s*\d+\s*[:.\-–—]\s*/i, "");
      const type = ["lesson", "assessment", "examination"].includes(week.type)
        ? week.type
        : CHECK_WEEK.test(topic)
        ? "assessment"
        : "lesson";
      return {
        ...week,
        week: index + 1,
        ...(week.week_number != null ? { week_number: index + 1 } : {}),
        type,
        topic,
        // A test week often lists what it covers in the test itself.
        subtopics: (list(week.subtopics).length
          ? list(week.subtopics)
          : list(row(week.assessment_plan).coverage)
        ).map(text).filter(Boolean),
      };
    });
  return { ...raw, term, year, weeks };
}

export function checkTerm(
  term: WrittenTerm,
  input: { weeks: number; otherTerms?: readonly Row[] | null; course?: string }
): TermProblem[] {
  const problems: TermProblem[] = [];
  const add = (blocks: boolean, week: number | null, message: string) => problems.push({ blocks, week, message });

  if (term.weeks.length < input.weeks) {
    add(true, null, `Only ${term.weeks.length} of the ${input.weeks} weeks were written.`);
  } else if (term.weeks.length > input.weeks) {
    add(false, null, `${term.weeks.length} weeks were written instead of ${input.weeks}.`);
  }

  const others = list(input.otherTerms).flatMap((other) =>
    list(row(other).weeks)
      .filter((week) => !isCheckWeek(row(week)))
      .map((week) => ({ where: termName(row(other)), week: Number(week.week), topic: text(week.topic) }))
      .filter((week) => week.topic)
  );

  term.weeks.forEach((week, index) => {
    const at = week.week as number;
    const topic = text(week.topic);
    if (!topic || EMPTY_TOPIC.test(topic)) {
      add(true, at, `Week ${at} has no topic.`);
      return;
    }
    if (topic.length > 90) add(false, at, `Week ${at} has a very long title.`);
    if (!isCheckWeek(week)) {
      const earlier = term.weeks.slice(0, index).find((w) => !isCheckWeek(w) && text(w.topic) && sameTopic(w.topic, topic));
      const taught = others.find((other) => sameTopic(other.topic, topic));
      if (earlier) add(false, at, `Week ${at} repeats week ${earlier.week}, "${earlier.topic}".`);
      else if (taught) add(false, at, `Week ${at} repeats "${taught.topic}" from ${taught.where}, week ${taught.week}.`);
      if (!hasActivity(week)) add(false, at, `Week ${at} has no activity for learners.`);
    }
    if (!week.subtopics.length) add(false, at, `Week ${at} does not say what to cover.`);
    if (!hasCheck(week)) add(false, at, `Week ${at} has no way to check what learners understood.`);
  });

  const fast = crammedWeeks(term.weeks, input.course);
  if (fast) add(false, fast.weeks[1], `${fast.words}.`);

  if (term.weeks.length && !isCheckWeek(term.weeks[term.weeks.length - 1]) && !/project/i.test(text(term.weeks[term.weeks.length - 1].topic))) {
    add(false, term.weeks.length, "The last week is not an exam or a project.");
  }
  return problems;
}

/** Lower is better. One thing that stops the save outweighs any number of small ones. */
export const problemWeight = (problems: readonly TermProblem[]) =>
  problems.reduce((sum, problem) => sum + (problem.blocks ? 1000 : 1), 0);

/** Sent back to the AI, once, with only what was wrong. */
export function askAgain(problems: readonly TermProblem[], answer: unknown): string {
  return [
    "",
    "YOUR LAST ANSWER HAD THESE PROBLEMS:",
    ...problems.slice(0, 25).map((problem) => `- ${problem.message}`),
    "",
    "Correct every one of them. Keep the weeks that were fine exactly as they were. Return the complete JSON again, not only the changed part.",
    "",
    "YOUR LAST ANSWER:",
    JSON.stringify(answer).slice(0, 45_000),
  ].join("\n");
}

const termName = (term: Row) =>
  `${Number(term.year ?? 1) > 1 ? `Year ${term.year} ` : ""}${TERM_NAMES[Number(term.term)] ?? `Term ${term.term}`}`;

/**
 * What learners do before this term, and what is planned after it.
 *
 * Weeks are listed whether or not they carry a "lesson" label. Older curricula have
 * none, so the AI was never told about them and could teach the same thing twice.
 */
export function aroundThisTerm(
  terms: readonly Row[] | null | undefined,
  input: { term: number; year: number; startTerm: number; writing?: readonly number[] }
): string | undefined {
  const place = (year: number, term: number) => (year - 1) * 3 + ((term - input.startTerm + 3) % 3);
  const here = place(input.year, input.term);
  const writing = new Set(input.writing ?? [input.term]);
  const written = list(terms)
    .map(row)
    .map((term) => ({ term, year: Number(term.year ?? 1) || 1, number: Number(term.term) }))
    .filter(({ term, year, number }) => list(term.weeks).length > 0 && !(year === input.year && writing.has(number)))
    .sort((a, b) => place(a.year, a.number) - place(b.year, b.number));
  const block = (rows: typeof written) =>
    rows
      .map(({ term }) =>
        [
          `${termName(term)}:`,
          ...list(term.weeks)
            .map(row)
            .filter((week) => text(week.topic) && !isCheckWeek(week))
            .map((week) => `  - ${text(week.topic)}`),
        ].join("\n")
      )
      .join("\n");
  const before = written.filter((t) => place(t.year, t.number) < here);
  const after = written.filter((t) => place(t.year, t.number) > here);
  const parts = [
    before.length
      ? `ALREADY TAUGHT BEFORE THIS TERM. Build on it. Do not teach it again; one short refresher in week 1 is enough:\n${block(before)}`
      : "",
    after.length
      ? `ALREADY PLANNED FOR LATER TERMS. Prepare learners for it, but do not teach it now:\n${block(after)}`
      : "",
  ].filter(Boolean);
  return parts.length ? parts.join("\n\n") : undefined;
}

/** How to teach learners of this level. */
export function levelGuide(grade: string): string {
  const level = grade.toLowerCase();
  const number = Number(level.match(/\d+/)?.[0] ?? 0);
  if (/nursery|kg|kinder|creche/.test(level))
    return "Learners are about 3 to 5. Use play, songs, pictures and talking. No reading or typing is needed. One tiny idea each week.";
  if (/basic|primary|grade/.test(level) && number > 0 && number <= 3)
    return "Learners are about 6 to 8. Use drag-and-drop blocks, pictures and unplugged games. Very short instructions. No typed code.";
  if (/basic|primary|grade/.test(level) && number > 0 && number <= 6)
    return "Learners are about 9 to 11. Mostly block-based, with short typed work near the end if the course needs it. Every lesson makes something they can show.";
  if (/jss|junior/.test(level))
    return "Learners are about 11 to 14. Typed code in small steps, two weeks for each big idea, with a project they can finish in class.";
  if (/ss\s*\d|sss|senior/.test(level))
    return "Learners are about 14 to 17. Real tools, clear reasoning, longer projects and work they can keep in a portfolio.";
  return "Explain every new word the first time it is used, and move in small steps.";
}
