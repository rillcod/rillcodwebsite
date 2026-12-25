/**
 * Our own ready-made topics: 14 tracks, up to three years each, twelve weeks a term.
 *
 * They always start at the first topic of the track. The old tool started each class at a
 * different place in the list, so a new course could open in the middle of Year 2.
 */
export type ReadyRow = {
  program_id?: string | null;
  year_number: number;
  term_number: number;
  week_index: number;
  topic: string;
  subtopics?: unknown;
};

export type ReadyTerm = {
  weeks: { topic: string; subtopics: string[]; type: "lesson" | "assessment" }[];
  /** Topics that do not fit in the weeks chosen. */
  left: string[];
  /** What the topics of this term share. */
  goals: string[];
};

export const READY_TRACKS: { id: number; name: string }[] = [
  { id: 1, name: "Computer basics and ScratchJr" },
  { id: 2, name: "Scratch: first steps" },
  { id: 3, name: "Scratch: games and logic" },
  { id: 4, name: "Python: first steps" },
  { id: 6, name: "Python: data and testing" },
  { id: 8, name: "Python: advanced" },
  { id: 5, name: "Web pages: HTML and CSS" },
  { id: 7, name: "Web pages: JavaScript" },
  { id: 9, name: "Websites: front and back" },
  { id: 10, name: "Web apps: full course" },
  { id: 11, name: "Web apps: React and Next.js" },
  { id: 12, name: "Web apps with AI" },
  { id: 13, name: "Screen design (UI/UX)" },
  { id: 14, name: "Mobile apps" },
];

const CHECK = /\b(assessment|quiz|exam|examination|test)\b/i;
const points = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((item) => String(item ?? "").trim()).filter(Boolean) : [];

/** The track that fits the course name, or null when none does. A guess is only a first choice. */
export function suggestTrack(course: string, grade = ""): number | null {
  const name = course.toLowerCase();
  const year = /(basic|primary|grade)\s*(\d)/i.exec(grade);
  if (/scratch\s*jr/.test(name)) return 1;
  if (/scratch/.test(name)) return year?.[2] === "1" ? 1 : year?.[2] === "3" ? 3 : 2;
  if (/python/.test(name)) return 4;
  if (/mobile|flutter|android/.test(name)) return 14;
  if (/full.?stack|react|next\.?js|web app/.test(name)) return 10;
  if (/html|css|web/.test(name)) return 5;
  if (/\bui\b|\bux\b|figma/.test(name)) return 13;
  if (/computer (basics|awareness|studies|literacy)|digital literacy/.test(name)) return 1;
  return null;
}

/** One term of a track. `position` is 1 for the first term of the course, whichever term that is. */
export function readyTerm(
  rows: readonly ReadyRow[],
  input: { programId?: string | null; year: number; position: number; weeks: number }
): ReadyTerm | null {
  const own = new Map<string, ReadyRow[]>();
  for (const row of rows) {
    if (row.year_number !== input.year || row.term_number !== input.position || !row.topic?.trim()) continue;
    const key = row.program_id ?? "";
    own.set(key, [...(own.get(key) ?? []), row]);
  }
  // Some programmes hold only part of a track. Take the fullest list; this programme's on a tie.
  const best = [...own.entries()].sort(
    (a, b) => b[1].length - a[1].length || Number(b[0] === input.programId) - Number(a[0] === input.programId)
  )[0]?.[1];
  if (!best?.length) return null;
  const all = [...best].sort((a, b) => a.week_index - b.week_index);
  // When there are fewer weeks, the closing test stays and the last topics wait.
  const last = all[all.length - 1];
  const kept =
    all.length <= input.weeks
      ? all
      : CHECK.test(last.topic)
        ? [...all.slice(0, input.weeks - 1), last]
        : all.slice(0, input.weeks);
  // The library repeats the same points for a whole block of weeks, so they describe the block.
  const uses = new Map<string, number>();
  for (const row of kept) for (const point of points(row.subtopics)) uses.set(point, (uses.get(point) ?? 0) + 1);
  return {
    weeks: kept.map((row) => ({
      topic: row.topic.trim(),
      subtopics: points(row.subtopics).filter((point) => uses.get(point) === 1),
      type: CHECK.test(row.topic) ? "assessment" : "lesson",
    })),
    left: all.filter((row) => !kept.includes(row)).map((row) => row.topic.trim()),
    goals: [...uses].filter(([, count]) => count > 1).map(([point]) => point),
  };
}

/** The same term as words for the assistant to follow. */
export function readyTermText(term: ReadyTerm, name: string): string {
  return [
    `Topics for ${name}, one a week, in this order. Keep each topic. Write the full lesson for it.`,
    ...term.weeks.map((week, index) => `Week ${index + 1}: ${week.topic}${week.subtopics.length ? ` (${week.subtopics.join("; ")})` : ""}`),
    ...(term.goals.length ? [`By the end learners can: ${term.goals.join("; ")}`] : []),
  ].join("\n");
}
