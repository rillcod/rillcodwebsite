import { describe, expect, it } from "vitest";
import { applyWeekDraft, findWeek, hasLesson, openingPlace, replaceWeek, weekDraft, weekSections, weekSheetHTML } from "./week-edit";

const older = {
  week: 1, title: "Hello Python", topic: "Hello Python", subtopics: ["What code is, and why"], week_number: 1,
  lesson_plan: { activities: ["Print your name."] }, assessment_plan: { check: "It runs." },
};
const newer = {
  week: 3, type: "lesson", title: "Faces", topic: "Faces", subtopics: ["Sense, think, act"], week_number: 3,
  lesson_plan: {
    project: null, duration_minutes: 60, objectives: ["Explain it"], teacher_activities: ["Give cards"], student_activities: ["Read it"],
    activities: ["Give cards", "Read it"], resources: ["Boards"], classwork: { title: "In class", instructions: "Go", materials: ["Boards"] },
    assignment: { title: "Before next class", instructions: "Teach it", due: "Next class" }, engagement_tips: [],
  },
  assessment_plan: { type: "practical", title: "Look for", format: "It works.", scoring_guide: "It works.", duration_minutes: 30 },
};
const content = { terms: [
  { term: 1, weeks: [older, { ...newer, topic: "First three" }] },
  { term: 2, year: 1, weeks: [{ ...newer, topic: "Second three" }] },
  { term: 1, year: 2, weeks: [{ ...newer, topic: "Next year three" }] },
] };

describe("finding a week", () => {
  it("needs the year, the term and the number together", () => {
    expect(findWeek(content, { year: 1, term: 1, week: 3 })?.topic).toBe("First three");
    expect(findWeek(content, { year: 1, term: 2, week: 3 })?.topic).toBe("Second three");
    expect(findWeek(content, { year: 2, term: 1, week: 3 })?.topic).toBe("Next year three");
    expect(findWeek(content, { year: 2, term: 3, week: 3 })).toBeNull();
  });
  it("changes only that week", () => {
    const next = replaceWeek(content, { year: 2, term: 1, week: 3 }, (week) => ({ ...week, topic: "New" }))!;
    expect(next.terms.map((term) => term.weeks.at(-1)!.topic)).toEqual(["First three", "Second three", "New"]);
    expect(replaceWeek(content, { year: 3, term: 1, week: 1 }, (week) => week)).toBeNull();
  });
});

describe("reading a week", () => {
  it("shows older lessons that keep their steps in one list", () => {
    expect(weekDraft(older)).toMatchObject({ learners: "Print your name.", teacher: "", check: "It runs." });
    expect(hasLesson(older)).toBe(true);
    expect(hasLesson({ week: 2, topic: "Only a topic", subtopics: ["One"] })).toBe(false);
  });
});

describe("the sheet a teacher reads", () => {
  it("shows only the parts that are written, in teaching order", () => {
    expect(weekSections(weekDraft(older)).map((section) => section.title)).toEqual(["Points to teach", "What learners do", "How to know they have learned it"]);
    expect(weekSections(weekDraft(newer)).map((section) => section.title)).not.toContain("Project");
  });
  it("prints what was typed as words, never as page code", () => {
    const html = weekSheetHTML({ course: "Web", where: "First Term, week 1", week: { ...older, topic: "The <b> tag" } });
    expect(html).toContain("The &lt;b&gt; tag");
    expect(html).not.toContain("The <b> tag");
  });
});

describe("saving a week", () => {
  it("leaves everything alone when nothing was changed", () => {
    for (const week of [older, newer]) expect(applyWeekDraft(week, weekDraft(week))).toEqual(week);
  });
  it("renames the title with the topic and keeps commas inside a point", () => {
    const next = applyWeekDraft(older, { ...weekDraft(older), topic: "Hi Python", points: "What code is, and why\n\nPrint, then run" });
    expect(next).toMatchObject({ topic: "Hi Python", title: "Hi Python", subtopics: ["What code is, and why", "Print, then run"] });
    expect(next.lesson_plan).toEqual(older.lesson_plan);
  });
  it("keeps the joined list of steps in step with the two lists", () => {
    const next = applyWeekDraft(newer, { ...weekDraft(newer), learners: "Read it\nBuild it" });
    expect(next.lesson_plan.activities).toEqual(["Give cards", "Read it", "Build it"]);
  });
  it("changes the check wherever it was stored", () => {
    const next = applyWeekDraft(newer, { ...weekDraft(newer), check: "They explain it." });
    expect(next.assessment_plan).toMatchObject({ format: "They explain it.", scoring_guide: "They explain it.", duration_minutes: 30 });
    expect(applyWeekDraft(older, { ...weekDraft(older), check: "New" }).assessment_plan).toEqual({ check: "New" });
  });
  it("types a lesson into a week that had none, and never blanks the topic", () => {
    const bare = { week: 2, topic: "Loops" };
    const next = applyWeekDraft(bare, { ...weekDraft(bare), topic: " ", learners: "Draw a square", homework: "Draw a star" });
    expect(next).toMatchObject({ topic: "Loops", lesson_plan: { student_activities: ["Draw a square"], assignment: { instructions: "Draw a star", due: "Next class" } } });
    expect(next.assessment_plan).toBeUndefined();
  });
  it("removes a project when its boxes are emptied", () => {
    const withProject = { ...newer, lesson_plan: { ...newer.lesson_plan, project: { title: "Game", description: "Make it", deliverables: [] } } };
    expect(applyWeekDraft(withProject, { ...weekDraft(withProject), projectTitle: "", project: "" }).lesson_plan.project).toBeNull();
  });
});

describe("where a course opens", () => {
  it("goes to the place asked for", () => {
    expect(openingPlace(content, { year: 1, term: 2, week: 3 }, 1)).toEqual({ year: 1, term: 2, week: { year: 1, term: 2, week: 3 } });
    expect(openingPlace(content, { year: 1, term: 0 }, 1)).toEqual({ year: 1, term: 0, week: null });
  });
  it("falls back to the term going on now, then the first written term", () => {
    expect(openingPlace(content, {}, 2)).toEqual({ year: 1, term: 2, week: null });
    expect(openingPlace(content, { term: 3, week: 3 }, 3)).toEqual({ year: 1, term: 1, week: null });
    expect(openingPlace({ terms: [] }, {}, 1)).toEqual({ year: 1, term: 1, week: null });
  });
});
