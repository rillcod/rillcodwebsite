/**
 * Reading and changing one week of a curriculum.
 *
 * A week is found by its year, term and number together: "Week 3" alone names three
 * different weeks in a full year. Lessons are stored in two shapes (older ones keep every
 * step in `activities`, newer ones split teacher and learner steps), so everything that
 * shows or edits a week goes through here instead of guessing at the shape.
 */

export type WeekPlace = { year: number; term: number; week: number };

type Loose = Record<string, any>;
type TermsHolder = { terms?: Loose[] | null } | null | undefined;

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((item) => String(item ?? "").trim()).filter(Boolean) : [];
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const lines = (value: string): string[] => value.split("\n").map((line) => line.trim()).filter(Boolean);
const isObject = (value: unknown): value is Loose => !!value && typeof value === "object" && !Array.isArray(value);

export const yearOf = (term: Loose): number => Number(term.year ?? 1) || 1;

export function findTerm(content: TermsHolder, year: number, term: number): Loose | null {
  return (content?.terms ?? []).find((row) => yearOf(row) === year && Number(row.term) === term) ?? null;
}

export function findWeek(content: TermsHolder, place: WeekPlace | null): Loose | null {
  if (!place) return null;
  const term = findTerm(content, place.year, place.term);
  return (term?.weeks ?? []).find((row: Loose) => Number(row.week) === place.week) ?? null;
}

/** Everything a person can read or change about a week, as plain boxes of text. */
export type WeekDraft = {
  topic: string;
  points: string;
  minutes: string;
  goals: string;
  teacher: string;
  learners: string;
  classTitle: string;
  classWork: string;
  materials: string;
  check: string;
  homeworkTitle: string;
  homework: string;
  projectTitle: string;
  project: string;
  handIn: string;
  tips: string;
  covers: string;
  prepare: string;
  questions: string;
};

export function weekDraft(week: Loose): WeekDraft {
  const plan = isObject(week.lesson_plan) ? week.lesson_plan : {};
  const test = isObject(week.assessment_plan) ? week.assessment_plan : {};
  const teacher = strings(plan.teacher_activities);
  const learners = strings(plan.student_activities);
  const resources = strings(plan.resources);
  const minutes = Number(plan.duration_minutes ?? test.duration_minutes);
  return {
    topic: text(week.topic) || text(week.title),
    points: strings(week.subtopics).join("\n"),
    minutes: minutes > 0 ? String(minutes) : "",
    goals: strings(plan.objectives).join("\n"),
    teacher: teacher.join("\n"),
    // Older lessons keep every step in one list. Those are things learners do.
    learners: (learners.length || teacher.length ? learners : strings(plan.activities)).join("\n"),
    classTitle: text(plan.classwork?.title),
    classWork: text(plan.classwork?.instructions),
    materials: (resources.length ? resources : strings(plan.classwork?.materials)).join("\n"),
    check: text(test.check) || text(test.format) || text(test.scoring_guide),
    homeworkTitle: text(plan.assignment?.title),
    homework: text(plan.assignment?.instructions),
    projectTitle: text(plan.project?.title),
    project: text(plan.project?.description),
    handIn: strings(plan.project?.deliverables).join("\n"),
    tips: strings(plan.engagement_tips).join("\n"),
    covers: strings(test.coverage).join("\n"),
    prepare: strings(test.teacher_prep).join("\n"),
    questions: strings(test.sample_questions).join("\n"),
  };
}

export type WeekSection = { title: string; kind: "text" | "list" | "steps"; lines: string[] };

/** The week as a teacher reads it: the same parts, words and order on screen, on paper and in the PDF. */
export function weekSections(draft: WeekDraft): WeekSection[] {
  const named = (title: string, name: string, usual: string) => (name && name !== usual ? `${title}: ${name}` : title);
  const all: WeekSection[] = [
    { title: "Points to teach", kind: "list", lines: lines(draft.points) },
    { title: "Learners will be able to", kind: "list", lines: lines(draft.goals) },
    { title: "What the teacher does", kind: "steps", lines: lines(draft.teacher) },
    { title: "What learners do", kind: "steps", lines: lines(draft.learners) },
    { title: named("Class work", draft.classTitle, "In class"), kind: "text", lines: lines(draft.classWork) },
    { title: "What it covers", kind: "list", lines: lines(draft.covers) },
    { title: "Questions to ask", kind: "steps", lines: lines(draft.questions) },
    { title: "How to know they have learned it", kind: "text", lines: lines(draft.check) },
    { title: named("Before next class", draft.homeworkTitle, "Before next class"), kind: "text", lines: lines(draft.homework) },
    { title: named("Project", draft.projectTitle, ""), kind: "text", lines: lines(draft.project || draft.projectTitle) },
    { title: "What they hand in", kind: "list", lines: lines(draft.handIn) },
    { title: "Things needed", kind: "list", lines: lines(draft.materials) },
    { title: "Get ready before class", kind: "list", lines: lines(draft.prepare) },
    { title: "Teaching tips", kind: "list", lines: lines(draft.tips) },
  ];
  return all.filter((section) => section.lines.length > 0);
}

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

/** One week as a plain A4 sheet for the teacher. */
export function weekSheetHTML(input: { course: string; where: string; week: Loose }): string {
  const draft = weekDraft(input.week);
  const body = weekSections(draft)
    .map((section) => {
      const items = section.lines.map((line) => `<li>${escape(line)}</li>`).join("");
      const inside = section.kind === "text" ? section.lines.map((line) => `<p>${escape(line)}</p>`).join("") : section.kind === "steps" ? `<ol>${items}</ol>` : `<ul>${items}</ul>`;
      return `<section><h2>${escape(section.title)}</h2>${inside}</section>`;
    })
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(`${input.course}, ${input.where}`)}</title><style>
@page{size:A4;margin:16mm}
*{box-sizing:border-box}
body{margin:0;font:11.5pt/1.45 Arial,Helvetica,sans-serif;color:#111827;background:#fff}
header{border-bottom:1.5pt solid #111827;padding-bottom:8pt;margin-bottom:12pt}
header p{margin:0;font-size:10.5pt;color:#374151}
h1{font-size:18pt;line-height:1.2;margin:3pt 0 0}
h2{font-size:12pt;margin:0 0 3pt;break-after:avoid}
section{margin:0 0 10pt}
p{margin:0 0 3pt}
ul,ol{margin:0;padding-left:17pt}
li{margin:0 0 2pt;break-inside:avoid}
</style></head><body><header><p>${escape(input.course)} · ${escape(input.where)}${draft.minutes ? ` · ${escape(draft.minutes)} minutes` : ""}</p><h1>${escape(draft.topic)}</h1></header>${body}</body></html>`;
}

/** Is there anything to teach from, beyond the topic and its points? */
export function hasLesson(week: Loose): boolean {
  const { topic: _topic, points: _points, minutes: _minutes, ...lesson } = weekDraft(week);
  return Object.values(lesson).some(Boolean);
}

/**
 * The week with the changed boxes put back. Boxes nobody touched are left exactly as they
 * were stored, so opening and saving a week never rewrites the rest of it.
 */
export function applyWeekDraft(week: Loose, draft: WeekDraft): Loose {
  const before = weekDraft(week);
  const changed = (...keys: (keyof WeekDraft)[]) => keys.some((key) => draft[key].trim() !== before[key].trim());
  const next: Loose = { ...week };
  const topic = draft.topic.trim();
  if (topic && changed("topic")) {
    next.topic = topic;
    // Some screens read the title and some the topic. They are the same thing.
    if ("title" in week) next.title = topic;
  }
  if (changed("points")) next.subtopics = lines(draft.points);

  const plan: Loose = isObject(week.lesson_plan) ? { ...week.lesson_plan } : {};
  const test: Loose = isObject(week.assessment_plan) ? { ...week.assessment_plan } : {};
  const minutes = Math.round(Number(draft.minutes));
  if (changed("minutes") && minutes > 0) {
    if (isObject(week.lesson_plan) || !isObject(week.assessment_plan)) plan.duration_minutes = minutes;
    else test.duration_minutes = minutes;
  }
  if (changed("goals")) plan.objectives = lines(draft.goals);
  if (changed("teacher", "learners")) {
    plan.teacher_activities = lines(draft.teacher);
    plan.student_activities = lines(draft.learners);
    plan.activities = [...plan.teacher_activities, ...plan.student_activities];
  }
  if (changed("classTitle", "classWork"))
    plan.classwork = { materials: lines(draft.materials), ...plan.classwork, title: draft.classTitle.trim() || "In class", instructions: draft.classWork.trim() };
  if (changed("materials")) {
    plan.resources = lines(draft.materials);
    if (plan.classwork) plan.classwork = { ...plan.classwork, materials: lines(draft.materials) };
  }
  if (changed("homeworkTitle", "homework"))
    plan.assignment = { due: "Next class", ...plan.assignment, title: draft.homeworkTitle.trim() || "Before next class", instructions: draft.homework.trim() };
  if (changed("projectTitle", "project", "handIn")) {
    const empty = !draft.projectTitle.trim() && !draft.project.trim() && !draft.handIn.trim();
    plan.project = empty
      ? null
      : { ...plan.project, title: draft.projectTitle.trim() || topic || before.topic, description: draft.project.trim(), deliverables: lines(draft.handIn) };
  }
  if (changed("tips")) plan.engagement_tips = lines(draft.tips);

  if (changed("check")) {
    const value = draft.check.trim();
    const old = before.check;
    const keys = ["check", "format", "scoring_guide"].filter((key) => text(test[key]) && text(test[key]) === old);
    for (const key of keys.length ? keys : ["check"]) test[key] = value;
  }
  if (changed("covers")) test.coverage = lines(draft.covers);
  if (changed("prepare")) test.teacher_prep = lines(draft.prepare);
  if (changed("questions")) test.sample_questions = lines(draft.questions);

  if (changed("minutes", "goals", "teacher", "learners", "classTitle", "classWork", "materials", "homeworkTitle", "homework", "projectTitle", "project", "handIn", "tips") && Object.keys(plan).length)
    next.lesson_plan = plan;
  if (changed("minutes", "check", "covers", "prepare", "questions") && Object.keys(test).length) next.assessment_plan = test;
  return next;
}

/** A copy of the content with one week changed, or null when that week is no longer there. */
export function replaceWeek<T extends { terms?: any[] | null }>(content: T, place: WeekPlace, change: (week: any) => any): T | null {
  if (!findWeek(content, place)) return null;
  return {
    ...content,
    terms: (content.terms ?? []).map((term) =>
      yearOf(term) === place.year && Number(term.term) === place.term
        ? { ...term, weeks: (term.weeks ?? []).map((week: Loose) => (Number(week.week) === place.week ? change(week) : week)) }
        : term
    ),
  };
}

type Asked = { year?: number | null; term?: number | null; week?: number | null };

/**
 * Where to open a course: the place asked for if it is written, else the term going on
 * now, else the first written term. Term 0 means every term of the year.
 */
export function openingPlace(content: TermsHolder, asked: Asked, termNow: number): { year: number; term: number; week: WeekPlace | null } {
  const terms = [...(content?.terms ?? [])].sort((a, b) => yearOf(a) - yearOf(b) || Number(a.term) - Number(b.term));
  const year = terms.some((term) => yearOf(term) === asked.year) ? Number(asked.year) : terms.length ? yearOf(terms[0]) : 1;
  const written = terms.filter((term) => yearOf(term) === year).map((term) => Number(term.term));
  if (asked.term === 0 && written.length > 1) return { year, term: 0, week: null };
  const askedHere = asked.term != null && written.includes(asked.term);
  const term = askedHere ? Number(asked.term) : written.includes(termNow) ? termNow : written[0] ?? 1;
  const place = askedHere && asked.week ? { year, term, week: asked.week } : null;
  return { year, term, week: findWeek(content, place) ? place : null };
}
