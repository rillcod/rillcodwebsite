import { describe, expect, it } from "vitest";
import { readyTerm, readyTermText, suggestTrack, type ReadyRow } from "./ready-topics";

const rows = (program: string, count = 12, year = 1, term = 1): ReadyRow[] =>
  Array.from({ length: count }, (_, i) => ({
    program_id: program,
    year_number: year,
    term_number: term,
    week_index: i + 1,
    topic: i === count - 1 ? "Foundations Quiz" : `Topic ${i + 1}`,
    subtopics: ["Shared point"],
  }));

describe("ready-made topics", () => {
  it("starts at the first topic and keeps the closing test when weeks are fewer", () => {
    const term = readyTerm(rows("a").reverse(), { year: 1, position: 1, weeks: 8 })!;
    expect(term.weeks.map((w) => w.topic)).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `Topic ${n}`).concat("Foundations Quiz"));
    expect(term.weeks.at(-1)!.type).toBe("assessment");
    expect(term.left).toEqual(["Topic 8", "Topic 9", "Topic 10", "Topic 11"]);
  });

  it("does not repeat a shared point under every week", () => {
    const term = readyTerm(rows("a"), { year: 1, position: 1, weeks: 12 })!;
    expect(term.goals).toEqual(["Shared point"]);
    expect(term.weeks.every((w) => w.subtopics.length === 0)).toBe(true);
  });

  it("uses one programme's list, the fullest one, never a mix", () => {
    const term = readyTerm([...rows("part", 3), ...rows("full")], { programId: "part", year: 1, position: 1, weeks: 12 })!;
    expect(term.weeks).toHaveLength(12);
    expect(readyTerm(rows("a"), { year: 2, position: 1, weeks: 12 })).toBeNull();
  });

  it("suggests a track from the course name and says nothing when unsure", () => {
    expect(suggestTrack("Python Programming", "JSS1")).toBe(4);
    expect(suggestTrack("Creative Coding with Scratch", "Basic 4")).toBe(2);
    expect(suggestTrack("Web Design")).toBe(5);
    expect(suggestTrack("Fun with Robots", "Basic 4")).toBeNull();
  });

  it("gives the assistant the topics in order", () => {
    const text = readyTermText(readyTerm(rows("a"), { year: 1, position: 1, weeks: 12 })!, "First Term");
    expect(text).toContain("Week 1: Topic 1\nWeek 2: Topic 2");
    expect(text).toContain("Shared point");
  });
});
