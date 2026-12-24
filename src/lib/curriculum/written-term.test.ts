import { describe, expect, it } from "vitest";
import {
  aroundThisTerm, askAgain, checkTerm, levelGuide, pickTerm, problemWeight, sameTopic, tidyTerm,
} from "./written-term";

const week = (n: number, topic: string, more: Record<string, unknown> = {}) => ({
  week: n, type: "lesson", topic, subtopics: ["One", "Two"],
  lesson_plan: { student_activities: ["Build it"] },
  assessment_plan: { title: "Show it" }, ...more,
});
const good = [week(1, "Variables"), week(2, "Lists and Scores"), week(3, "End-of-Term Project: Quiz Game")];

describe("checking a written term", () => {
  it("accepts a complete term", () => {
    expect(checkTerm(tidyTerm({ weeks: good }, 2, 1), { weeks: 3 })).toEqual([]);
  });

  it("will not save a short term or a week without a topic", () => {
    const short = checkTerm(tidyTerm({ weeks: good.slice(0, 2) }, 2, 1), { weeks: 3 });
    expect(short[0]).toMatchObject({ blocks: true, message: "Only 2 of the 3 weeks were written." });
    const blank = checkTerm(tidyTerm({ weeks: [week(1, "Week 1"), ...good.slice(1)] }, 2, 1), { weeks: 3 });
    expect(blank[0]).toMatchObject({ blocks: true, week: 1 });
    expect(problemWeight(blank)).toBeGreaterThan(problemWeight([{ blocks: false, week: 1, message: "" }]));
  });

  it("finds a topic taught in another term or earlier in this one", () => {
    const problems = checkTerm(tidyTerm({ weeks: [week(1, "Using Variables"), week(2, "Loops"), week(3, "Simple Loops")] }, 2, 1), {
      weeks: 3, otherTerms: [{ term: 1, weeks: [{ week: 4, topic: "Introduction to Variables" }] }],
    }).map((p) => p.message);
    expect(problems).toContain('Week 1 repeats "Introduction to Variables" from First Term, week 4.');
    expect(problems).toContain('Week 3 repeats week 2, "Loops".');
  });

  it("does not call different topics or the usual test weeks repeats", () => {
    expect(sameTopic("Lists: High Scores", "Lists: Shopping Basket")).toBe(false);
    expect(sameTopic("OOP: Classes and Objects", "OOP: Methods and Inheritance")).toBe(false);
    const tests = [week(1, "First Assessment", { type: "assessment" })];
    expect(checkTerm(tidyTerm({ weeks: tests }, 2, 1), { weeks: 1, otherTerms: [{ term: 1, weeks: tests }] })).toEqual([]);
  });

  it("says when a week lacks an activity, a check or points to cover", () => {
    const bare = [{ week: 1, topic: "Sound" }, ...good.slice(1)];
    expect(checkTerm(tidyTerm({ weeks: bare }, 1, 1), { weeks: 3 }).map((p) => p.week)).toEqual([1, 1, 1]);
  });
});

describe("reading the answer", () => {
  it("never saves one term under another term's name", () => {
    const answer = { terms: [{ term: 3, weeks: good }, { term: 2, weeks: good }] };
    expect(pickTerm(answer, 2, [2, 3])).toBe(answer.terms[1]);
    expect(pickTerm({ terms: [{ term: 3, weeks: good }] }, 2, [2, 3])).toBeNull();
    expect(pickTerm({ terms: [{ term: 1, weeks: good }] }, 2, [2])).toBeTruthy();
    expect(pickTerm({ terms: [{ term: 2, weeks: [] }] }, 2, [2])).toBeNull();
  });

  it("puts weeks in order and cleans titles", () => {
    const term = tidyTerm({ weeks: [week(3, "Week 3: Loops"), week(1, "", { title: "Sprites" })] }, 2, 1);
    expect(term.weeks.map((w) => [w.week, w.topic])).toEqual([[1, "Sprites"], [2, "Loops"]]);
  });

  it("takes what a test covers from the test itself", () => {
    const term = tidyTerm({ weeks: [{ week: 1, type: "assessment", topic: "First Assessment", assessment_plan: { coverage: ["Variables", " "] } }] }, 2, 1);
    expect(term.weeks[0].subtopics).toEqual(["Variables"]);
  });

  it("asks again with only what was wrong", () => {
    const words = askAgain([{ blocks: false, week: 2, message: "Week 2 repeats week 1." }], { terms: [] });
    expect(words).toContain("- Week 2 repeats week 1.");
    expect(words).toContain("Return the complete JSON again");
  });
});

describe("what the AI is told", () => {
  const terms = [
    { term: 1, weeks: [{ week: 1, topic: "Old topic with no label" }, { week: 2, topic: "First Assessment" }] },
    { term: 3, weeks: [{ week: 1, type: "lesson", topic: "Later topic" }] },
  ];
  it("separates what came before from what comes later, with or without labels", () => {
    const words = aroundThisTerm(terms, { term: 2, year: 1, startTerm: 1 })!;
    expect(words.indexOf("Old topic with no label")).toBeLessThan(words.indexOf("LATER TERMS"));
    expect(words.indexOf("Later topic")).toBeGreaterThan(words.indexOf("LATER TERMS"));
    expect(words).not.toContain("First Assessment");
  });
  it("follows the school's own starting term and leaves out the term being written", () => {
    expect(aroundThisTerm(terms, { term: 1, year: 1, startTerm: 3 })).toContain("ALREADY TAUGHT BEFORE THIS TERM");
    expect(aroundThisTerm([terms[0]], { term: 1, year: 1, startTerm: 1 })).toBeUndefined();
  });
  it("matches the level", () => {
    expect(levelGuide("Basic 2")).toContain("6 to 8");
    expect(levelGuide("Basic 5")).toContain("9 to 11");
    expect(levelGuide("JSS1")).toContain("11 to 14");
    expect(levelGuide("SS2")).toContain("14 to 17");
    expect(levelGuide("Beginner")).toContain("small steps");
  });
});
