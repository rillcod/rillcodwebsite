import { describe, expect, it } from "vitest";
import { checkCourse } from "./course-check";

const name = (p: { term: number; week: number }) => `Term ${p.term} week ${p.week}`;
const lesson = (week: number, topic: string) => ({ week, topic, subtopics: ["a"], lesson_plan: { teacher_activities: ["Show it"] } });
const words = (terms: any[]) => checkCourse({ terms }, name).map((row) => row.words);

describe("checking a course before schools get it", () => {
  it("says nothing about a course that is fine", () => {
    expect(words([{ term: 1, weeks: [lesson(1, "Loops"), lesson(2, "Lists")] }, { term: 2, weeks: [lesson(1, "Games")] }])).toEqual([]);
    expect(checkCourse(null, name)).toEqual([]);
  });

  it("finds a topic taught twice, however it is typed", () => {
    expect(words([{ term: 1, weeks: [lesson(1, "Loops")] }, { term: 2, weeks: [lesson(1, "loops!")] }])).toEqual([
      "loops! is in Term 1 week 1 and again in Term 2 week 1",
    ]);
  });

  it("finds a missing week, an empty week and a week with no lesson", () => {
    const rows = checkCourse({ terms: [{ term: 1, year: 2, weeks: [lesson(1, "Loops"), { week: 3, topic: "Lists" }, { week: 4, topic: "" }] }] }, name);
    expect(rows.map((row) => row.words)).toEqual([
      "Term 1 week 2 is missing",
      "Term 1 week 3, Lists, has no lesson",
      "Term 1 week 4 has no topic",
    ]);
    expect(rows[1].place).toEqual({ year: 2, term: 1, week: 3 });
  });

  it("says when big ideas come one after another with no time to use them", () => {
    const term = (topics: string[]) => [{ term: 1, weeks: topics.map((topic, at) => lesson(at + 1, topic)) }];
    expect(words(term(["Loops Again: Make a Times Table", "Functions Again: Make a Price Calculator", "Lists", "Lists: Make a Bill"]))).toEqual([]);
    expect(words(term(["Conditionals and Logic", "Loops", "Functions", "Our Quiz App"]))).toEqual([
      "Term 1 week 2: weeks 1, 2 and 3 each start a new big idea: decisions, loops and functions. Give each one two weeks",
    ]);
    expect(words(term(["Loops: Repeat Work", "Loops: Make a Savings Counter", "Functions: One Job, One Name", "Functions: Make a Bill Splitter"]))).toEqual([]);
  });

  it("lets tests and projects share a name", () => {
    expect(words([{ term: 1, weeks: [{ week: 1, topic: "First Test" }] }, { term: 2, weeks: [{ week: 1, topic: "First Test" }] }])).toEqual([]);
  });
});
