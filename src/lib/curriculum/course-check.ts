import { weekKind } from "@/lib/academic/term-scheme";
import { crammedWeeks } from "./pace";
import { hasLesson, yearOf, type WeekPlace } from "./week-edit";

/** One thing worth looking at before schools get the course, and the week to open for it. */
export type CourseCheck = { place: WeekPlace; words: string };

type Holder = { terms?: any[] | null } | null | undefined;

const plain = (topic: unknown) =>
  String(topic ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Slips a person would want to know about while writing: a week with no topic or lesson, the
 * same topic twice, and a week number that is missing or used twice. Tests and projects may
 * share a name, and a test needs no lesson, so neither is reported. It also says when big ideas
 * come too fast for a class to learn them.
 */
export function checkCourse(content: Holder, name: (place: WeekPlace) => string, course = ""): CourseCheck[] {
  const found: CourseCheck[] = [];
  const first = new Map<string, WeekPlace>();
  for (const term of content?.terms ?? []) {
    const weeks = [...(term?.weeks ?? [])].sort((a, b) => Number(a.week) - Number(b.week));
    let before = 0;
    const fast = crammedWeeks(weeks, course);
    if (fast) {
      const place = { year: yearOf(term), term: Number(term.term), week: fast.weeks[1] };
      found.push({ place, words: `${name(place)}: ${fast.words.charAt(0).toLowerCase()}${fast.words.slice(1)}` });
    }
    for (const week of weeks) {
      const place = { year: yearOf(term), term: Number(term.term), week: Number(week.week) };
      const here = name(place);
      const topic = String(week.topic ?? "").trim();
      const teaching = weekKind(week, topic) === "lesson";

      if (place.week === before) found.push({ place, words: `${here} is there twice` });
      else if (place.week > before + 1)
        found.push({ place, words: `${name({ ...place, week: before + 1 })} is missing` });
      before = place.week;

      if (!topic) {
        found.push({ place, words: `${here} has no topic` });
        continue;
      }
      if (!teaching) continue;
      if (!hasLesson(week)) found.push({ place, words: `${here}, ${topic}, has no lesson` });
      const twin = first.get(plain(topic));
      if (twin) found.push({ place, words: `${topic} is in ${name(twin)} and again in ${here}` });
      else first.set(plain(topic), place);
    }
  }
  return found;
}
