import { describe, expect, it } from "vitest";
import { weekDraft } from "./week-edit";
import { readWeekAnswer, weekPrompt, withAnswer, withReview } from "./week-ai";

const content = {
  metadata: { grade_level: "Basic 4" },
  terms: [
    { term: 1, weeks: [{ week: 1, topic: "Making a sprite move" }, { week: 2, topic: "Loops" }, { week: 3, topic: "First Test", type: "assessment" }] },
    { term: 2, weeks: [{ week: 2, topic: "Sensors and light" }] },
  ],
};
const place = { year: 1, term: 1, week: 2 };
const draft = weekDraft(content.terms[0].weeks[1]);
const answer = (extra: object = {}) =>
  JSON.stringify({ topic: "Repeating patterns", points: ["1. Repeat", "- Stop"], learners: ["Draw a square"], check: "The square closes", minutes: 60, ...extra });

describe("the assistant's help with one week", () => {
  it("tells it the rest of the term and which week this is", () => {
    const text = weekPrompt({ content, course: "Scratch", place, draft, ask: "new" });
    expect(text).toContain("Week 2: Loops  <- this week");
    expect(text).toContain("Sensors and light");
    expect(text).not.toContain("| First Test");
  });

  it("asks for questions when the week is a test", () => {
    const text = weekPrompt({ content, course: "Scratch", place: { ...place, week: 3 }, draft: weekDraft(content.terms[0].weeks[2]), ask: "fill" });
    expect(text).toContain('"questions"');
  });

  it("refuses a repeated topic, an empty answer and broken text", () => {
    const ask = { content, place, draft, ask: "new" as const };
    expect(readWeekAnswer(answer({ topic: "Sensors and light" }), ask)).toBeNull();
    expect(readWeekAnswer(answer({ topic: "Loops" }), ask)).toBeNull();
    expect(readWeekAnswer('{"topic":"Only a name"}', ask)).toBeNull();
    expect(readWeekAnswer("Sorry, I cannot", ask)).toBeNull();
    expect(readWeekAnswer("```json\n" + answer() + "\n```", ask)).toMatchObject({ topic: "Repeating patterns", points: "Repeat\nStop", minutes: "60" });
  });

  it("fills only empty boxes and never changes the topic", () => {
    const typed = { ...draft, points: "What I typed" };
    const got = readWeekAnswer(answer(), { content, place, draft: typed, ask: "fill" })!;
    const next = withAnswer(typed, got, "fill");
    expect(next).toMatchObject({ topic: "Loops", points: "What I typed", learners: "Draw a square" });
  });

  it("a different topic does not keep the old lesson's boxes", () => {
    const next = withAnswer({ ...draft, projectTitle: "Old project", minutes: "40" }, { topic: "New", learners: "Do it" }, "new");
    expect(next).toMatchObject({ topic: "New", projectTitle: "", minutes: "40" });
  });

  it("adds a review once, above what is already there", () => {
    const once = withReview({ ...draft, points: "A" }, ["Loops", "Loops"]);
    expect(once.points).toBe("Quick review: Loops\nA");
    expect(withReview(once, ["loops"]).points).toBe(once.points);
  });
});
