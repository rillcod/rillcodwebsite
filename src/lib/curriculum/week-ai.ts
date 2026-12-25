import { findTerm, weekDraft, yearOf, type WeekDraft, type WeekPlace } from "./week-edit";
import { STEPS_RULE } from "@/lib/practice/steps";
import { isCheckWeek, levelGuide, sameTopic } from "./written-term";

/**
 * Asking the assistant for one week. The answer only fills the boxes on screen: a person
 * reads it and presses Save, so nothing it says reaches a class by itself.
 *
 * "fill" keeps the topic and what is typed. "new" is a different topic with its own lesson.
 */
export type WeekAsk = "fill" | "new";

type Loose = Record<string, any>;
const TERM = ["", "First Term", "Second Term", "Third Term"];
const LIST_KEYS = ["points", "goals", "teacher", "learners", "materials", "covers", "questions", "prepare"] as const;
const TEXT_KEYS = ["classWork", "check", "homework"] as const;

const topicOf = (week: Loose) => String(week.topic || week.title || "").trim();

/** Every other lesson topic in the course. Tests may share a name, so they are left out. */
function otherTopics(content: Loose, place: WeekPlace): string[] {
  return ((content.terms ?? []) as Loose[]).flatMap((term) =>
    ((term.weeks ?? []) as Loose[])
      .filter((week) => !(yearOf(term) === place.year && Number(term.term) === place.term && Number(week.week) === place.week))
      .filter((week) => topicOf(week) && !isCheckWeek(week))
      .map(topicOf)
  );
}

export function weekPrompt(input: { content: Loose; course: string; place: WeekPlace; draft: WeekDraft; ask: WeekAsk }): string {
  const { content, place, draft, ask } = input;
  const term = findTerm(content, place.year, place.term);
  const grade = String(content.metadata?.grade_level ?? "");
  const test = isCheckWeek({ topic: draft.topic, type: term?.weeks?.find((w: Loose) => Number(w.week) === place.week)?.type });
  const others = otherTopics(content, place);
  const typed = ask === "fill" ? Object.entries(draft).filter(([key, value]) => key !== "topic" && value.trim()) : [];
  return [
    `Course: ${input.course}. Learners: ${grade || "not said"}. ${levelGuide(grade)}`,
    `This is Year ${place.year}, ${TERM[place.term] ?? `part ${place.term}`}, week ${place.week}. The weeks of this term:`,
    ...((term?.weeks ?? []) as Loose[]).map((week) => `  Week ${week.week}: ${topicOf(week)}${Number(week.week) === place.week ? "  <- this week" : ""}`),
    ask === "new"
      ? `Choose a DIFFERENT topic for this week instead of "${draft.topic}". It must follow from the week before and lead to the week after. Do not use any of these topics again: ${others.join(" | ") || "none"}.`
      : `Keep the topic "${draft.topic}". Write what is missing from this week.`,
    ...(typed.length ? ["Already typed by the office. Agree with it:", ...typed.map(([key, value]) => `  ${key}: ${value.replace(/\n/g, "; ").slice(0, 600)}`)] : []),
    ...(content.materials_required?.length ? [`Things the course has: ${content.materials_required.slice(0, 20).join(", ")}. Do not ask for anything costly beyond these.`] : []),
    "Rules: plain English. A short, plain topic name that says what is learned, with no story in it. Steps a teacher can follow in one lesson. Learners may share computers.",
    `${STEPS_RULE} In the class task, Level 1 is that task with help and Level 2 is a harder version of the same task to do alone. Name both.`,
    test
      ? 'Return only JSON: {"topic":"","covers":["3 to 6 things tested"],"questions":["5 to 8 questions or tasks"],"check":"how to mark it","prepare":["2 to 3 things"],"minutes":60}'
      : 'Return only JSON: {"topic":"","points":["3 to 5"],"goals":["2 to 3, each starting with a verb"],"teacher":["3 to 5 steps"],"learners":["3 to 5 steps"],"classWork":"the task done in class","materials":["things needed"],"check":"what shows they have learned it","homework":"one small thing at home","minutes":60}',
  ].join("\n");
}

/** Reads the answer into boxes. Null when it is not usable, so half an answer is never shown. */
export function readWeekAnswer(raw: string, input: { content: Loose; place: WeekPlace; draft: WeekDraft; ask: WeekAsk }): Partial<WeekDraft> | null {
  let answer: Loose;
  try {
    answer = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
  if (!answer || typeof answer !== "object") return null;
  const result: Partial<WeekDraft> = {};
  const lines = (value: unknown) =>
    (Array.isArray(value) ? value : typeof value === "string" ? value.split("\n") : [])
      .filter((item) => typeof item === "string")
      .map((item) => item.trim().replace(/^(\d+[.)]|[-•*])\s+/, ""))
      .filter(Boolean)
      .join("\n");
  for (const key of LIST_KEYS) if (lines(answer[key])) result[key] = lines(answer[key]);
  for (const key of TEXT_KEYS) {
    const value = Array.isArray(answer[key]) ? lines(answer[key]) : typeof answer[key] === "string" ? answer[key].trim() : "";
    if (value) result[key] = value;
  }
  if (Number(answer.minutes) >= 20 && Number(answer.minutes) <= 240) result.minutes = String(Math.round(Number(answer.minutes)));
  if (!result.check && !result.learners && !result.questions) return null;
  if (input.ask === "new") {
    const topic = typeof answer.topic === "string" ? answer.topic.trim().replace(/^week\s*\d+\s*[:.\-–—]\s*/i, "") : "";
    if (!topic || topic.length > 100) return null;
    if ([input.draft.topic, ...otherTopics(input.content, input.place)].some((other) => sameTopic(other, topic))) return null;
    result.topic = topic;
  }
  return result;
}

/** Puts the answer in the boxes. Filling never touches a box that already has something in it. */
export function withAnswer(draft: WeekDraft, answer: Partial<WeekDraft>, ask: WeekAsk): WeekDraft {
  if (ask === "new") return { ...weekDraft({}), minutes: draft.minutes, ...answer };
  const next = { ...draft };
  for (const key of Object.keys(answer) as (keyof WeekDraft)[]) if (!next[key].trim()) next[key] = answer[key] ?? "";
  return next;
}

/** A week with "Quick review" points added, for topics learners found hard or missed. */
export function withReview(draft: WeekDraft, topics: readonly string[]): WeekDraft {
  const has = draft.points.toLowerCase();
  const added = [...new Set(topics.map((topic) => topic.trim()).filter(Boolean))]
    .map((topic) => `Quick review: ${topic}`)
    .filter((line) => !has.includes(line.toLowerCase()));
  return { ...draft, points: [...added, draft.points].filter(Boolean).join("\n") };
}
