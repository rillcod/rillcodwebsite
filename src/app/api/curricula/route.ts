import { STEPS_RULE } from '@/lib/practice/steps';
import { PACE_RULE } from '@/lib/curriculum/pace';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { NextRequest, NextResponse } from "next/server";
import { releasedCopies } from "@/lib/curriculum/release-plan";
import { createClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "@/lib/supabase/server";
import OpenAI from "openai";
import { getTeacherSchoolIds } from "@/lib/auth-utils";
import { getParentLinkScope } from "@/lib/parents/links";
import { geminiGenerateText } from "@/lib/gemini/client";
import { modelQueueFor } from "@/lib/ai/model-policy";
import {
  consolidateSameScopeCurricula,
  forceDeleteCurriculumDraft,
} from "@/lib/curriculum/force-delete-draft";
import {
  loadCleanupPolicy,
  mayHardDeleteRebuildableContent,
  STRICT_CLEANUP_MESSAGE,
} from "@/lib/operations/cleanup-policy";
import {
  aroundThisTerm,
  askAgain,
  checkTerm,
  levelGuide,
  pickTerm,
  problemWeight,
  tidyTerm,
  type TermProblem,
  type WrittenTerm,
} from "@/lib/curriculum/written-term";

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

export const dynamic = "force-dynamic";
// Online/bootcamp syllabi generate the whole course (16–24 weeks) in one large
// call, which routinely ran past the old 2-min cap and surfaced as a browser
// "network error". (School/termly generation is smaller and was unaffected.)
//
// NOTE: `maxDuration` is a serverless-host hint and is inert on Cloudflare
// Containers, where this runs in the long-lived Node server behind the Worker
// gateway. Kept as a record of how long this route legitimately needs.
export const maxDuration = 300;

const openRouter = new OpenAI({
  baseURL: "https://openrouter.ai/api/v1",
  apiKey: process.env.OPENROUTER_API_KEY ?? "",
  defaultHeaders: {
    "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL ?? "https://rillcod.com",
    "X-Title": "Rillcod Technologies",
  },
  // Bound each of the fallback models so a slow/hung one fails fast to the next
  // instead of eating the whole request budget. maxRetries:0 stops the SDK's
  // built-in backoff from silently multiplying latency per model.
  timeout: 45_000,
  maxRetries: 0,
});

/**
 * Preferences, not the decision. modelQueueFor resolves these against the live
 * free tier, drops the ones OpenRouter has retired — deepseek-r1:free and
 * qwen3-235b:free among them — and orders what remains free-first and
 * healthiest-first. Left here because the ordering still says something about
 * what suits a multi-week syllabus.
 */
const CURRICULUM_MODEL_PREFERENCES = [
  "google/gemini-2.5-flash", // Cutting-edge premium stable
  "google/gemini-2.5-pro", // Cutting-edge premium reasoning
  "deepseek/deepseek-r1:free", // Reasoning model — great for multi-week curriculum
  "qwen/qwen3-235b-a22b:free", // 235B free — thorough at structured syllabi
  "deepseek/deepseek-chat", // Highly robust
  "google/gemini-2.0-flash-001", // 1M ctx, fast fallback
  "meta-llama/llama-3.3-70b-instruct", // Reliable fallback
  "google/gemini-2.0-flash-lite-001", // Emergency fallback
];

const TERM_NAME: Record<number, string> = { 1: "First Term", 2: "Second Term", 3: "Third Term" };

const NG_TERM_LABEL: Record<number, string> = {
  1: "First Term (Sept–Dec)",
  2: "Second Term (Jan–Apr)",
  3: "Third Term (May–Aug)",
};

// Theme assigned to each national term depends on which term the programme started.
// programStartTerm is the national term number where "Year 1 begins" for this school.
function resolveTermThemes(programStartTerm: number): Record<number, string> {
  const THEMES = [
    "Foundations — core concepts, vocabulary, and introductory hands-on projects",
    "Application — deeper skills, guided builds, and collaborative projects",
    "Innovation — real-world capstone projects, peer presentations, and independent problem-solving",
  ];
  // Rotate so that national term `programStartTerm` gets theme index 0 (Foundations)
  const offset = programStartTerm - 1; // 0-based
  return {
    1: THEMES[(3 - offset + 0) % 3],
    2: THEMES[(3 - offset + 1) % 3],
    3: THEMES[(3 - offset + 2) % 3],
  };
}

type CurriculumFormat = "school" | "bootcamp" | "online" | "selfpaced";

const SHARED_LESSON_PLAN_SCHEMA = `
LESSON_PLAN required for every lesson/session entry:
{
  duration_minutes: number,
  objectives: [3-4 measurable outcomes],
  teacher_activities: [5 structured steps],
  student_activities: [matching steps],
  classwork: { title, instructions, materials[] },
  assignment: { title, instructions, due: string },
  project: null | { title, description, deliverables[] },
  resources: [string],
  engagement_tips: [3 practical tips]
}

ASSESSMENT_PLAN required for assessment/exam/checkpoint entries:
{
  type: "written"|"practical"|"mixed",
  title: string,
  coverage: [topic strings],
  format: string,
  duration_minutes: number,
  scoring_guide: string,
  teacher_prep: [steps],
  sample_questions: [3 examples]
}`;

function getSharedOutputShape(termNum: number = 1): string {
  return `Return ONLY valid JSON — no preamble, no markdown fences:
{
  "course_title": "string",
  "overview": "string (2-3 paragraphs describing the full programme)",
  "learning_outcomes": ["6-8 measurable outcomes"],
  "assessment_strategy": "string",
  "materials_required": ["string"],
  "recommended_tools": ["string"],
  "terms": [
    {
      "term": ${termNum},
      "title": "string (phase/module/week/term title)",
      "objectives": ["3-4 objectives for this phase"],
      "weeks": [
        {
          "week": 1,
          "type": "lesson",
          "topic": "string",
          "subtopics": ["string"],
          "lesson_plan": { ...full lesson_plan... }
        },
        {
          "week": 3,
          "type": "assessment",
          "topic": "string",
          "assessment_plan": { ...full assessment_plan... }
        }
      ]
    }
  ]
}`;
}

const SHARED_OUTPUT_SHAPE = getSharedOutputShape(1);

// Applied to EVERY curriculum format (school / bootcamp / online / self-paced /
// chunked online module). Enforces that no weekly topic, activity or assessment
// is repeated or lightly reworded anywhere in the output — each week must teach
// something genuinely new that builds on, rather than re-covers, prior weeks.
const CURRICULUM_UNIQUENESS_RULE = `

GLOBAL UNIQUENESS (critical — non-negotiable): Across the ENTIRE output — every year, term, module and week — each weekly topic, lesson title, hands-on activity and assessment MUST be distinct. Do NOT repeat, duplicate, restate, or lightly reword any topic, project, or task from one week/term/module to another. If a concept was already introduced, ADVANCE it (go deeper, add a new application, raise the difficulty) instead of re-teaching it. Before finalising, scan all weeks and remove or replace any that overlap. A repeated or paraphrased topic is a failure.`;

const CHRISTIAN_AFRICAN_CURRICULUM_GUIDELINE = `
HOW EACH IDEA CLIMBS: ${STEPS_RULE}
- TOPIC NAMES (what learners, parents and schools read on the scheme of work):
  * Say plainly what is learned, in 3 to 8 everyday words: "Variables: Keeping Score in Games", "Lists: High Scores and Inventories", "Test a Friend's Project and Fix Bugs".
  * Never put a story, slogan or metaphor in the topic name. The name must make sense to a parent who has never coded.
  * No unexplained technical words. If one is needed, pair it with what it does.
- FAITH AND LOCAL LIFE belong inside the lesson, where a teacher tells the story:
  * We are a Christian STEM and coding academy. Where it truly helps understanding, use a short Bible picture in the teacher's steps or the classwork: the walls of Jericho for loops, Noah's animals for lists, Nehemiah's builders for functions, David's aim for coordinates. At most one in a week, and never force it.
  * Use Nigerian life in the tasks: market prices, bus tickets, mobile money, solar lamps, farm watering, school registers. Use names such as Chioma, Tunde, Musa, Fatima, Amina and Kofi.
- PROJECTS solve a small, real problem a learner in that class would recognise.
`;

function buildSchoolPrompt(
  courseName: string,
  gradeLevel: string,
  subjectArea: string,
  selectedTerms: number[],
  weeksPerTerm: number,
  programStartTerm: number = 1,
  notes?: string,
  previousTermsContext?: string,
  yearNumber: number = 1
): string {
  const themes = resolveTermThemes(programStartTerm);
  const termLines = selectedTerms
    .map(
      (t) =>
        `  - Term ${t} — ${NG_TERM_LABEL[t] ?? `Term ${t}`}: ${
          themes[t] ?? "Progressive content"
        }`
    )
    .join("\n");

  const startNote =
    programStartTerm !== 1
      ? `\nPROGRAMME CALENDAR NOTE: This school's coding programme began in ${NG_TERM_LABEL[programStartTerm]}. That term is Year 1 / Term 1 for this school (Foundations). Content in Term ${programStartTerm} must be foundational and the progression must flow correctly through subsequent national calendar terms.`
      : "";

  const yearBlock =
    yearNumber === 2
      ? `\nPROGRAMME YEAR 2 — DEEPER PRACTICE: Students have completed a full Year 1 of this course. Assume they have solid foundations. Introduce more complex projects, advanced techniques, greater student autonomy, peer review sessions, and more abstract concepts. Do NOT re-teach Year 1 basics — reference and build on them.`
      : yearNumber === 3
      ? `\nPROGRAMME YEAR 3 — MASTERY & INNOVATION: Students have 2 full years of experience with this course. Push for independent problem-solving, portfolio-ready capstone projects, industry-grade tools, peer leadership, mentoring younger cohorts, and advanced system design. This is the culminating year.`
      : "";

  const continuationBlock = previousTermsContext
    ? `\nWHERE THIS TERM SITS IN THE COURSE
${previousTermsContext}
`
    : "";

  return `You are an expert curriculum designer for Rillcod Technologies — a STEM/Coding academy for Nigerian partner schools (KG–SS3).

DELIVERY FORMAT: Traditional School (Nigerian Academic Calendar)
Course: "${courseName}" | Grade: ${gradeLevel} | Subject Area: ${subjectArea} | Programme Year: ${yearNumber} of 3${startNote}${yearBlock}
${continuationBlock}
Generate term(s):
${termLines}

LEARNERS: ${levelGuide(gradeLevel)}
Write EXACTLY ${weeksPerTerm} weeks, numbered 1 to ${weeksPerTerm}. Spread the learning so that no week is rushed or padded. Each week uses what the week before taught.
${PACE_RULE}
${notes ? `WHAT THE OFFICE ASKED FOR (follow this first):\n${notes}` : ""}

IMPORTANT: Each term object in your JSON must include "year": ${yearNumber} alongside "term".
WHERE THE TESTS GO: week 3 is "First Assessment: <what was covered>". Week 6 is "Second Assessment: <what was covered>". Week ${weeksPerTerm} is "End-of-Term Project: <what learners make>" with the examination. Every other week is a lesson.
Tests cover only what was taught before them.
Week types: "lesson" | "assessment" | "examination"
Every week needs 3 to 5 subtopics: short, teachable points in the order they are taught.
EVERY lesson week also has a short "assessment_plan" ({ type, title, format, sample_questions[2] }): one quick way to see who understood.
One lesson is 40 minutes and learners may share computers. Use only free tools that work with weak internet, and give an unplugged way to do the activity.
Keep each lesson plan short enough to teach from: 3 objectives, 4 to 5 steps, one classwork, one small assignment.
Teach thinking, not only typing: learners plan, predict, test and fix.
${CHRISTIAN_AFRICAN_CURRICULUM_GUIDELINE}

${SHARED_LESSON_PLAN_SCHEMA}
${getSharedOutputShape(selectedTerms[0] ?? 1)}`;
}

function buildBootcampPrompt(
  courseName: string,
  gradeLevel: string,
  subjectArea: string,
  durationWeeks: number,
  schedule: string,
  notes?: string
): string {
  const sessionsMap: Record<
    string,
    { perWeek: number; label: string; mins: number }
  > = {
    fulltime: {
      perWeek: 5,
      label: "Full-time (5 days/week, ~6 hrs/day)",
      mins: 360,
    },
    parttime: {
      perWeek: 3,
      label: "Part-time (3 days/week, ~4 hrs/day)",
      mins: 240,
    },
    weekend: {
      perWeek: 2,
      label: "Weekend-only (Sat + Sun, ~8 hrs/day)",
      mins: 480,
    },
    evening: {
      perWeek: 3,
      label: "Evening (3 evenings/week, ~2 hrs/session)",
      mins: 120,
    },
  };
  const s = sessionsMap[schedule] ?? sessionsMap.fulltime;
  const totalSessions = durationWeeks * s.perWeek;
  // Each "term" = 1 bootcamp week; "weeks" within = daily sessions
  return `You are an expert curriculum designer for Rillcod Technologies — a STEM/Coding innovation academy.

DELIVERY FORMAT: Bootcamp / Intensive Training
Course: "${courseName}" | Audience: ${gradeLevel} | Subject Area: ${subjectArea}
Schedule: ${s.label}
Duration: ${durationWeeks} week${
    durationWeeks > 1 ? "s" : ""
  } (${totalSessions} total sessions)
Session duration: ${s.mins} minutes per session
${notes ? `Special notes: ${notes}` : ""}

STRUCTURE:
- Output ${durationWeeks} "term" object(s), each representing ONE bootcamp week (term: 1 … ${durationWeeks}).
- Each term has ${
    s.perWeek
  } "week" entries (one per session that week; week: 1 … ${s.perWeek}).
- Term title: "Week N — [Theme]"
- FINAL session of each week: type "assessment" (practical checkpoint). All others: type "lesson".
- Final session of the LAST week: type "examination" (final project showcase).
- Sessions are project-driven, fast-paced, and hands-on. No homework-style assignments — classwork is the work.
- Engagement tips should reflect bootcamp intensity (pair programming, live builds, demos).
${CHRISTIAN_AFRICAN_CURRICULUM_GUIDELINE}

${SHARED_LESSON_PLAN_SCHEMA}
${SHARED_OUTPUT_SHAPE}`;
}

function buildOnlinePrompt(
  courseName: string,
  gradeLevel: string,
  subjectArea: string,
  durationWeeks: number,
  sessionsPerWeek: number,
  notes?: string
): string {
  const totalSessions = durationWeeks * sessionsPerWeek;
  const modulesCount = Math.max(2, Math.ceil(durationWeeks / 3));
  const weeksPerModule = Math.round(durationWeeks / modulesCount);
  return `You are an expert curriculum designer for Rillcod Technologies — a STEM/Coding innovation academy.

DELIVERY FORMAT: Online / Virtual Learning Programme
Course: "${courseName}" | Audience: ${gradeLevel} | Subject Area: ${subjectArea}
Duration: ${durationWeeks} weeks | Sessions: ${sessionsPerWeek}/week (${totalSessions} total)
Session length: 60–90 minutes
${notes ? `Special notes: ${notes}` : ""}

STRUCTURE:
- Organise into ${modulesCount} modules (each term = 1 module), roughly ${weeksPerModule} weeks each.
- Term (module) title: "Module N — [Theme]"
- Each module has ${
    weeksPerModule * sessionsPerWeek
  } session entries ("weeks" in the JSON, numbered 1 onwards within the module).
- Assessment checkpoint every module-end (type "assessment"). Mid-programme and final: type "examination".
- Content must be async-friendly: self-contained sessions, clear written instructions, video/resource links in resources[].
- Assignments due: "Before next session". Engagement tips should cover screen fatigue, remote collaboration, async tools.
- Use Nigerian digital contexts (e-commerce, mobile apps, remote agri-monitoring).
${CHRISTIAN_AFRICAN_CURRICULUM_GUIDELINE}

${SHARED_LESSON_PLAN_SCHEMA}
${SHARED_OUTPUT_SHAPE}`;
}

/**
 * Single-module online prompt — generates EXACTLY ONE module (term) of an online
 * programme. This is the chunked path: the client calls once per module so each
 * request stays small and finishes well under the 60s serverless cap (the
 * full-course single call routinely timed out → "network error"). Prior module
 * themes are passed so each module continues the arc without repeating.
 */
function buildOnlineModulePrompt(
  courseName: string,
  gradeLevel: string,
  subjectArea: string,
  moduleIndex: number,
  totalModules: number,
  weeksThisModule: number,
  sessionsPerWeek: number,
  priorThemes: string[],
  notes?: string,
  priorWeekTopics: string[] = []
): string {
  const sessions = Math.max(1, weeksThisModule * sessionsPerWeek);
  const isLast = moduleIndex >= totalModules;
  const priorBlock = priorThemes.length
    ? `\nMODULES ALREADY GENERATED (do NOT repeat — this module must continue beyond them):\n${priorThemes
        .map((t, i) => `  Module ${i + 1}: ${t}`)
        .join("\n")}`
    : "";
  // Exact session topics already covered in earlier modules — the strongest
  // anti-repetition signal: every new session must be genuinely different.
  const coveredBlock = priorWeekTopics.length
    ? `\nSESSION TOPICS ALREADY COVERED (do NOT repeat, paraphrase, or lightly reword any of these — go deeper or cover new ground):\n${priorWeekTopics
        .slice(0, 60)
        .map((t, i) => `  ${i + 1}. ${t}`)
        .join("\n")}`
    : "";
  return `You are an expert curriculum designer for Rillcod Technologies — a STEM/Coding innovation academy.

DELIVERY FORMAT: Online / Virtual Learning Programme — SINGLE MODULE
Course: "${courseName}" | Audience: ${gradeLevel} | Subject Area: ${subjectArea}
Generate ONLY Module ${moduleIndex} of ${totalModules} for this programme — one term object, nothing else.
This module spans ~${weeksThisModule} week(s) at ${sessionsPerWeek} session(s)/week (${sessions} session entries).
Session length: 60–90 minutes
${notes ? `Special notes: ${notes}` : ""}
${priorBlock}${coveredBlock}

STRUCTURE (return EXACTLY ONE module as a single "terms" entry):
- term: ${moduleIndex}
- Module title: "Module ${moduleIndex} — [Theme]"
- ${sessions} session entries in "weeks" (numbered 1…${sessions} within this module).
- ${
    isLast
      ? 'FINAL session: type "examination" (capstone / final project showcase).'
      : 'FINAL session: type "assessment" (module checkpoint).'
  }
- Content must be async-friendly: self-contained sessions, clear written instructions, video/resource links in resources[].
- Assignments due: "Before next session". Engagement tips cover screen fatigue, remote collaboration, async tools.
- Use Nigerian digital contexts (e-commerce, mobile apps, remote agri-monitoring).
${CHRISTIAN_AFRICAN_CURRICULUM_GUIDELINE}

${SHARED_LESSON_PLAN_SCHEMA}
${getSharedOutputShape(moduleIndex)}`;
}

function buildSelfpacedPrompt(
  courseName: string,
  gradeLevel: string,
  subjectArea: string,
  modules: number,
  hoursPerModule: number,
  notes?: string
): string {
  return `You are an expert curriculum designer for Rillcod Technologies — a STEM/Coding innovation academy.

DELIVERY FORMAT: Self-Paced Learning
Course: "${courseName}" | Audience: ${gradeLevel} | Subject Area: ${subjectArea}
Modules: ${modules} | Estimated time per module: ${hoursPerModule} hour${
    hoursPerModule > 1 ? "s" : ""
  }
Total estimated time: ${modules * hoursPerModule} hours
${notes ? `Special notes: ${notes}` : ""}

STRUCTURE:
- Each "term" = one self-contained learning module (term: 1 … ${modules}).
- Module title: "Module N — [Topic]"
- Each module contains 3–5 "week" entries (individual lessons/topics the learner completes independently).
- Final "week" of every module: type "assessment" (self-check quiz or mini-project). Last module final entry: "examination" (capstone project).
- Learner sets their own pace — no fixed due dates. assignment.due should say "Self-paced — complete before next module".
- Include clear module prerequisites in objectives[0].
- Resources[] must include at least 2 free online links or tools per lesson.
- Engagement tips should focus on motivation, self-accountability, and community sharing.
${CHRISTIAN_AFRICAN_CURRICULUM_GUIDELINE}

${SHARED_LESSON_PLAN_SCHEMA}
${SHARED_OUTPUT_SHAPE}`;
}

function buildCurriculumPrompt(
  courseName: string,
  gradeLevel: string,
  subjectArea: string,
  format: CurriculumFormat,
  opts: {
    selectedTerms?: number[];
    weeksPerTerm?: number;
    programStartTerm?: number;
    previousTermsContext?: string;
    yearNumber?: number;
    bootcampDurationWeeks?: number;
    bootcampSchedule?: string;
    onlineDurationWeeks?: number;
    onlineSessionsPerWeek?: number;
    selfpacedModules?: number;
    selfpacedHoursPerModule?: number;
    notes?: string;
  }
): string {
  const { notes } = opts;
  switch (format) {
    case "bootcamp":
      return buildBootcampPrompt(
        courseName,
        gradeLevel,
        subjectArea,
        opts.bootcampDurationWeeks ?? 4,
        opts.bootcampSchedule ?? "fulltime",
        notes
      );
    case "online":
      return buildOnlinePrompt(
        courseName,
        gradeLevel,
        subjectArea,
        opts.onlineDurationWeeks ?? 8,
        opts.onlineSessionsPerWeek ?? 2,
        notes
      );
    case "selfpaced":
      return buildSelfpacedPrompt(
        courseName,
        gradeLevel,
        subjectArea,
        opts.selfpacedModules ?? 6,
        opts.selfpacedHoursPerModule ?? 2,
        notes
      );
    default:
      return buildSchoolPrompt(
        courseName,
        gradeLevel,
        subjectArea,
        opts.selectedTerms ?? [1, 2, 3],
        opts.weeksPerTerm ?? 8,
        opts.programStartTerm ?? 1,
        notes,
        opts.previousTermsContext,
        opts.yearNumber ?? 1
      );
  }
}

/**
 * Three ways a model returns JSON: bare, inside a fenced code block, or wrapped in
 * prose. Each parse below is a strategy that is expected to fail so the next one can
 * run. The empty catches are the ladder, not swallowed errors; a payload none of them
 * can read falls out of the bottom and is handled by the caller.
 */
function safeParseJSON(raw: string): any {
  try {
    return JSON.parse(raw);
  } catch {}
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {}
  }
  const brace = raw.indexOf("{");
  const lastBrace = raw.lastIndexOf("}");
  if (brace !== -1 && lastBrace !== -1) {
    try {
      return JSON.parse(raw.slice(brace, lastBrace + 1));
    } catch {}
  }
  return null;
}

async function generateCurriculum(prompt: string): Promise<any> {
  // Direct Google Gemini API priority path — saves 100% of OpenRouter tokens.
  // Bound it: this path has no internal timeout, so a stalled Gemini call would
  // otherwise hang the whole request until the platform kills it. Cap at 60s and
  // fall through to the OpenRouter chain on timeout.
  if (process.env.GEMINI_API_KEY) {
    const SYSTEM_PROMPT =
      "You are an expert curriculum designer for Rillcod Technologies.";
    const geminiResult = await Promise.race([
      geminiGenerateText(SYSTEM_PROMPT, prompt, true),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 75_000)),
    ]).catch(() => null);
    if (geminiResult?.text) {
      try {
        const parsed = safeParseJSON(geminiResult.text);
        if (parsed?.terms?.length) return parsed;
      } catch (e) {
        console.warn(
          "Direct Google Gemini curriculum parse failed, falling back to OpenRouter...",
          e
        );
      }
    }
  }

  // A syllabus is a JSON document, so only models that can be asked for one.
  const curriculumModels = await modelQueueFor({
    prefer: CURRICULUM_MODEL_PREFERENCES,
    needsJson: true,
  });

  for (const model of curriculumModels) {
    try {
      const response = await openRouter.chat.completions.create({
        model,
        messages: [{ role: "user", content: prompt }],
        max_tokens: 16000,
        temperature: 0.55,
        response_format: { type: "json_object" },
      });
      const content = response.choices[0]?.message?.content;
      if (!content) continue;
      const parsed = safeParseJSON(content);
      if (parsed?.terms?.length) return parsed;
    } catch {
      // try next model
    }
  }
  return null;
}

export async function GET(req: NextRequest) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: profile } = await supabase
    .from("portal_users")
    .select("role, school_id")
    .eq("id", user.id)
    .single();
  const role = profile?.role ?? "";

  if (!["admin", "teacher", "school", "student", "parent"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(req.url);
  const courseId = url.searchParams.get("course_id");
  const admin = adminClient();

  // ─── Learner & School scope: resolve allowed school_ids and course_ids ───
  // Students, parents, and partner schools should see BOTH:
  //   1. School-visible syllabi (`is_visible_to_school = true`), AND
  //   2. Official curricula adopted for their school or published by the Academic Office
  //      (`academic_curriculum_adoptions` / `academic_curriculum_releases`).
  let learnerCourseIds: string[] | null = null;
  let learnerSchoolIds: string[] = [];

  if (role === "student") {
    const { data: studentProfile } = await admin
      .from("portal_users")
      .select("school_id, class_id")
      .eq("id", user.id)
      .maybeSingle();

    const sid = studentProfile?.school_id ?? profile?.school_id ?? null;
    if (sid) learnerSchoolIds = [sid];

    const courseSet = new Set<string>();
    const { data: progs } = await admin
      .from("student_level_enrollments")
      .select("course_id")
      .eq("student_id", user.id);
    for (const r of progs ?? []) {
      if (r?.course_id) courseSet.add(String(r.course_id));
    }

    if (studentProfile?.class_id) {
      const [{ data: cls }, { data: classPlans }] = await Promise.all([
        admin
          .from("classes")
          .select("current_course_id, program_id, school_id")
          .eq("id", studentProfile.class_id)
          .maybeSingle(),
        admin
          .from("lesson_plans")
          .select("course_id")
          .eq("class_id", studentProfile.class_id),
      ]);
      if (cls?.school_id && !learnerSchoolIds.includes(cls.school_id)) {
        learnerSchoolIds.push(cls.school_id);
      }
      if (cls?.current_course_id) courseSet.add(String(cls.current_course_id));
      for (const p of classPlans ?? []) {
        if (p?.course_id) courseSet.add(String(p.course_id));
      }
      if (cls?.program_id) {
        const { data: progCourses } = await admin
          .from("courses")
          .select("id")
          .eq("program_id", cls.program_id)
          .eq("is_active", true);
        for (const c of progCourses ?? []) {
          if (c?.id) courseSet.add(String(c.id));
        }
      }
    }

    if (learnerSchoolIds.length > 0) {
      const { data: schoolAdoptions } = await admin
        .from("academic_curriculum_adoptions")
        .select("course_id")
        .in("school_id", learnerSchoolIds)
        .eq("status", "active");
      for (const a of schoolAdoptions ?? []) {
        if (a?.course_id) courseSet.add(String(a.course_id));
      }
    }

    if (courseSet.size > 0) learnerCourseIds = Array.from(courseSet);
  } else if (role === "parent") {
    const { studentUserIds: childIds } = await getParentLinkScope(admin, {
      id: user.id,
      email: user.email,
    });
    if (childIds.length > 0) {
      const { data: children } = await allRows(admin
        .from("portal_users")
        .select("school_id, class_id")
        .in("id", childIds));
      learnerSchoolIds = Array.from(
        new Set(
          (children ?? []).map((row: any) => row.school_id).filter(Boolean)
        )
      );
      const childClassIds = Array.from(
        new Set(
          (children ?? []).map((row: any) => row.class_id).filter(Boolean)
        )
      ) as string[];

      const courseSet = new Set<string>();
      const { data: progs } = await admin
        .from("student_level_enrollments")
        .select("course_id")
        .in("student_id", childIds);
      for (const r of progs ?? []) {
        if (r?.course_id) courseSet.add(String(r.course_id));
      }

      if (childClassIds.length > 0) {
        const [{ data: childClasses }, { data: childPlans }] = await Promise.all([
          admin
            .from("classes")
            .select("current_course_id, program_id, school_id")
            .in("id", childClassIds),
          admin
            .from("lesson_plans")
            .select("course_id")
            .in("class_id", childClassIds),
        ]);
        const programIds = new Set<string>();
        for (const cls of childClasses ?? []) {
          if (cls?.school_id && !learnerSchoolIds.includes(cls.school_id)) {
            learnerSchoolIds.push(cls.school_id);
          }
          if (cls?.current_course_id) courseSet.add(String(cls.current_course_id));
          if (cls?.program_id) programIds.add(String(cls.program_id));
        }
        for (const p of childPlans ?? []) {
          if (p?.course_id) courseSet.add(String(p.course_id));
        }
        if (programIds.size > 0) {
          const { data: progCourses } = await admin
            .from("courses")
            .select("id")
            .in("program_id", Array.from(programIds))
            .eq("is_active", true);
          for (const c of progCourses ?? []) {
            if (c?.id) courseSet.add(String(c.id));
          }
        }
      }

      if (learnerSchoolIds.length > 0) {
        const { data: schoolAdoptions } = await admin
          .from("academic_curriculum_adoptions")
          .select("course_id")
          .in("school_id", learnerSchoolIds)
          .eq("status", "active");
        for (const a of schoolAdoptions ?? []) {
          if (a?.course_id) courseSet.add(String(a.course_id));
        }
      }

      if (courseSet.size > 0) learnerCourseIds = Array.from(courseSet);
    }
  } else if (role === "school" && profile?.school_id) {
    learnerSchoolIds = [profile.school_id];
  }

  let query = admin
    .from("course_curricula")
    .select(
      "*, courses!course_id(title), portal_users!course_curricula_created_by_fkey(full_name), schools(id, name), academic_curriculum_releases!source_curriculum_id(id, status, academic_session)"
    )
    .order("created_at", { ascending: false });

  if (role === "teacher") {
    const sids = await getTeacherSchoolIds(user.id, profile?.school_id ?? null);
    if (sids.length > 0) {
      query = query.or(`school_id.is.null,school_id.in.(${sids.join(",")})`);
    } else {
      query = query.is("school_id", null);
    }
  } else if (role === "school") {
    if (profile?.school_id) {
      query = query.or(`school_id.is.null,school_id.eq.${profile.school_id}`);
    } else {
      query = query.is("school_id", null);
    }
  } else if (role === "student" || role === "parent") {
    if (learnerCourseIds && learnerCourseIds.length > 0) {
      query = query.in("course_id", learnerCourseIds);
    }
    const schoolFilters = [
      "school_id.is.null",
      ...learnerSchoolIds.map((sid) => `school_id.eq.${sid}`),
    ];
    query = query.or(schoolFilters.join(",")) as typeof query;
  }

  if (courseId) query = query.eq("course_id", courseId);

  const { data: rawRows, error } = await query;
  if (error)
    return NextResponse.json({ error: error.message }, { status: 500 });

  let data = rawRows ?? [];
  if (role === "school" || role === "student" || role === "parent") {
    // They read what was released to them, never the copy the office is still working on.
    const sources = data.filter((row: any) => !row.school_id).map((row: any) => row.id);
    const [releases, adoptions] = await Promise.all([
      sources.length
        ? admin
            .from("academic_curriculum_releases")
            .select("id, source_curriculum_id, release_number, published_at")
            .in("source_curriculum_id", sources)
            .eq("status", "published")
        : { data: [], error: null },
      learnerSchoolIds.length
        ? admin
            .from("academic_curriculum_adoptions")
            .select("release_id, effective_term_number")
            .in("school_id", learnerSchoolIds)
            .eq("status", "active")
        : { data: [], error: null },
    ]);
    if (releases.error || adoptions.error)
      return NextResponse.json({ error: "The topics could not be loaded. Please try again." }, { status: 503 });
    const releaseFor = releasedCopies(releases.data ?? [], adoptions.data ?? []);
    const wanted = [...releaseFor.values()];
    const { data: copies, error: copiesError } = wanted.length
      ? await admin.from("academic_curriculum_releases").select("id, content").in("id", wanted)
      : { data: [], error: null };
    if (copiesError)
      return NextResponse.json({ error: "The topics could not be loaded. Please try again." }, { status: 503 });
    const contentOf = new Map((copies ?? []).map((row: any) => [row.id, row.content]));
    data = data.flatMap((row: any) => {
      if (row.school_id) return row.is_visible_to_school === true ? [row] : [];
      const content = contentOf.get(releaseFor.get(row.id));
      return content ? [{ ...row, content }] : [];
    });
  }

  if (role === "student" || role === "parent") {
    const { sanitizeCurriculumForLearner } = await import(
      "@/lib/curriculum/school-calendar-alignment"
    );
    data = data.map((row: any) => ({
      ...row,
      content: sanitizeCurriculumForLearner(row.content),
    }));
  }

  return NextResponse.json({ data });
}

export async function POST(req: NextRequest) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: profile } = await supabase
    .from("portal_users")
    .select("role, school_id")
    .eq("id", user.id)
    .single();
  // The Academic Office owns official curriculum source authoring.
  // Teachers and schools consume assigned releases and propose changes.
  if (!profile || profile.role !== "admin") {
    return NextResponse.json(
      {
        error:
          "Only the Academic Office can create or update the official curriculum source. Teachers customise teaching plans or submit a change proposal.",
      },
      { status: 403 }
    );
  }

  const body = await req.json();
  const {
    course_id,
    course_name,
    grade_level,
    subject_area,
    notes,
    // School
    selected_terms,
    term_count,
    weeks_per_term,
    program_start_term,
    programme_year,
    // Bootcamp
    bootcamp_duration_weeks,
    bootcamp_schedule,
    // Online
    online_duration_weeks,
    online_sessions_per_week,
    // Self-paced
    selfpaced_modules,
    selfpaced_hours_per_module,
    // Format
    format: rawFormat,
  } = body;
  if (!course_name)
    return NextResponse.json(
      { error: "course_name is required" },
      { status: 400 }
    );
  if (!course_id)
    return NextResponse.json(
      { error: "course_id is required" },
      { status: 400 }
    );

  const format: CurriculumFormat = [
    "school",
    "bootcamp",
    "online",
    "selfpaced",
  ].includes(rawFormat)
    ? (rawFormat as CurriculumFormat)
    : "school";

  const resolvedYear = [1, 2, 3].includes(Number(programme_year))
    ? Number(programme_year)
    : 1;
  const resolvedStartTerm = [1, 2, 3].includes(Number(program_start_term))
    ? Number(program_start_term)
    : 1;

  // Resolve school terms (only used for format=school)
  let termNums: number[] = [1, 2, 3];
  if (format === "school") {
    if (Array.isArray(selected_terms) && selected_terms.length > 0) {
      const getWeight = (t: number) => (t - resolvedStartTerm + 3) % 3;
      termNums = (selected_terms as number[])
        .map(Number)
        .filter((n) => [1, 2, 3].includes(n))
        .sort((a, b) => getWeight(a) - getWeight(b));
      if (!termNums.length)
        return NextResponse.json(
          { error: "selected_terms must include at least one of 1, 2, 3" },
          { status: 400 }
        );
    } else {
      const tc = Number(term_count ?? 3);
      if (!Number.isInteger(tc) || tc < 1 || tc > 3)
        return NextResponse.json(
          { error: "term_count must be 1–3" },
          { status: 400 }
        );
      termNums = Array.from(
        { length: tc },
        (_, i) => ((resolvedStartTerm - 1 + i) % 3) + 1
      );
    }
  }
  const wpt = Number(weeks_per_term ?? 8);

  // ── Online chunking: the client generates ONE module per request (to stay under
  //    the 60s serverless cap). Detected by an explicit module_index. Hoisted here
  //    so the existing-content load below can merge + dedup against prior modules.
  const moduleIdx = Number(body.module_index);
  const isOnlineChunk =
    format === "online" && Number.isInteger(moduleIdx) && moduleIdx >= 1;

  // ── Target school: one syllabus row per (course_id, school_id) — unique in DB.
  // - `school_id` omitted → admin defaults to platform (null); teacher defaults to profile.school_id.
  // - `school_id: null` → platform / shared Rillcod template.
  // - `school_id: "<uuid>"` → that partner school (teacher must be in teacher_schools or match profile.school_id).
  const hasExplicitSchool = Object.prototype.hasOwnProperty.call(
    body,
    "school_id"
  );
  let targetSchoolId: string | null;
  if (hasExplicitSchool) {
    targetSchoolId = body.school_id;
    if (
      targetSchoolId !== null &&
      (typeof targetSchoolId !== "string" || !targetSchoolId.length)
    ) {
      return NextResponse.json(
        { error: "school_id must be a UUID, or null for platform template" },
        { status: 400 }
      );
    }
  } else if (profile.role === "admin") {
    targetSchoolId = null;
  } else {
    targetSchoolId = profile.school_id ?? null;
  }

  const admin = adminClient();
  if (targetSchoolId) {
    const { data: sch } = await admin
      .from("schools")
      .select("id")
      .eq("id", targetSchoolId)
      .maybeSingle();
    if (!sch) {
      return NextResponse.json({ error: "Unknown school" }, { status: 400 });
    }
  }

  // For school format: fetch existing curriculum to build progressive context.
  // This covers both cross-year continuity (prior years) and same-year-other-terms.
  let existingCurriculumContent: any = null;
  let existingCurriculumId: string | null = null;
  // Topics already covered by previously-generated online modules — fed into the
  // module prompt's avoid-list so each new module is genuinely non-overlapping.
  const priorOnlineWeekTopics: string[] = [];
  if (course_id && (format === "school" || isOnlineChunk)) {
    try {
      let existingQ = admin
        .from("course_curricula")
        .select("id, content")
        .eq("course_id", course_id);
      if (targetSchoolId) existingQ = existingQ.eq("school_id", targetSchoolId);
      else existingQ = existingQ.is("school_id", null);
      const { data: existingRows, error: existingError } = await existingQ
        .order("created_at", { ascending: false })
        .limit(5);
      if (existingError) throw existingError;
      const existing =
        existingRows?.find((row: any) => row.id === body.curriculum_id) ??
        existingRows?.[0] ??
        null;
      existingCurriculumContent = existing?.content ?? null;
      existingCurriculumId = existing?.id ?? null;

      // Online chunk: collect every weekly topic from modules OTHER than the one
      // being generated now, so the model is told exactly what not to repeat.
      if (isOnlineChunk && Array.isArray(existingCurriculumContent?.terms)) {
        for (const t of existingCurriculumContent.terms as any[]) {
          if (Number(t.term) === moduleIdx) continue;
          for (const w of t.weeks ?? []) {
            const topic = (w?.topic ?? w?.title ?? "").toString().trim();
            if (topic) priorOnlineWeekTopics.push(topic);
          }
        }
      }

    } catch (error) {
      // Carrying on would save this term alone and lose every term already written.
      console.error("[curricula] existing curriculum could not be read:", error);
      return NextResponse.json(
        { error: "The terms already written could not be read, so nothing was changed. Please try again." },
        { status: 503 }
      );
    }
  }

  // Ground the generation in a teacher-supplied document (extracted PDF text) when
  // provided, so the syllabus/lessons align with the real material. Merged into the
  // existing `notes` so every prompt builder picks it up without signature changes.
  const sourceMaterial =
    typeof body.source_material === "string"
      ? body.source_material.slice(0, 28_000).trim()
      : "";
  const groundedNotes = sourceMaterial
    ? `${
        notes ? notes + "\n\n" : ""
      }SOURCE MATERIAL. Build the weekly topics and lessons from this document, in its own order and words. If it covers more than is asked for here, take the part that belongs here and continue from where the earlier topics stop:\n"""\n${sourceMaterial}\n"""`
    : notes;

  // moduleIdx / isOnlineChunk computed earlier (before the existing-content load).
  const promptFor = (terms: number[], around?: string) => isOnlineChunk
    ? buildOnlineModulePrompt(
        course_name,
        grade_level ?? "General",
        subject_area ?? "STEM / Coding",
        moduleIdx,
        Number(body.total_modules ?? 1),
        Number(body.weeks_this_module ?? 3),
        Number(online_sessions_per_week ?? 2),
        Array.isArray(body.prior_module_themes)
          ? (body.prior_module_themes as unknown[])
              .filter((t): t is string => typeof t === "string")
              .slice(0, 12)
          : [],
        groundedNotes,
        priorOnlineWeekTopics
      )
    : buildCurriculumPrompt(
        course_name,
        grade_level ?? "General",
        subject_area ?? "STEM / Coding",
        format,
        {
          selectedTerms: terms,
          weeksPerTerm: wpt,
          programStartTerm: resolvedStartTerm,
          previousTermsContext: around,
          yearNumber: resolvedYear,
          bootcampDurationWeeks: Number(bootcamp_duration_weeks ?? 4),
          bootcampSchedule: bootcamp_schedule ?? "fulltime",
          onlineDurationWeeks: Number(online_duration_weeks ?? 8),
          onlineSessionsPerWeek: Number(online_sessions_per_week ?? 2),
          selfpacedModules: Number(selfpaced_modules ?? 6),
          selfpacedHoursPerModule: Number(selfpaced_hours_per_module ?? 2),
          notes: groundedNotes,
        }
      );

  const started = Date.now();
  let aiContent: any = null;
  /** Small things left over after the second try, for the office to look at. */
  let attention: TermProblem[] = [];

  // Ready-made topics put in as they are. No AI: this works when the AI is busy too.
  const readyWeeks = (Array.isArray(body.ready_weeks) ? body.ready_weeks : [])
    .filter((week: any) => typeof week?.topic === "string" && week.topic.trim())
    .slice(0, 16);
  if (body.ready_weeks !== undefined && (format !== "school" || termNums.length !== 1 || !readyWeeks.length)) {
    return NextResponse.json(
      { error: "Choose one term and a list of topics to put in." },
      { status: 400 }
    );
  }

  if (readyWeeks.length) {
    const term = tidyTerm(
      {
        title: TERM_NAME[termNums[0]],
        objectives: Array.isArray(body.ready_goals)
          ? body.ready_goals.filter((goal: unknown) => typeof goal === "string").slice(0, 12)
          : [],
        weeks: readyWeeks.map((week: any) => ({
          topic: week.topic.trim().slice(0, 160),
          type: week.type === "assessment" ? "assessment" : "lesson",
          subtopics: Array.isArray(week.subtopics) ? week.subtopics : [],
        })),
      },
      termNums[0],
      resolvedYear
    );
    aiContent = { course_title: course_name, overview: "", learning_outcomes: [], terms: [term] };
  } else if (format === "school") {
    // One term at a time. Three terms in one answer ran out of room and came back cut short.
    const written: WrittenTerm[] = [];
    const saved: any[] = existingCurriculumContent?.terms ?? [];
    for (const termNumber of termNums) {
      const label = TERM_NAME[termNumber];
      const known = [
        ...saved.filter(
          (t: any) => (t.year ?? 1) !== resolvedYear || !termNums.includes(Number(t.term))
        ),
        ...written,
      ];
      const prompt =
        promptFor(
          [termNumber],
          aroundThisTerm(known, {
            term: termNumber,
            year: resolvedYear,
            startTerm: resolvedStartTerm,
          })
        ) + CURRICULUM_UNIQUENESS_RULE;
      const read = (answer: any) => {
        const found = pickTerm(answer, termNumber, [termNumber]);
        if (!found) return null;
        const term = tidyTerm(found, termNumber, resolvedYear);
        return { answer, term, problems: checkTerm(term, { weeks: wpt, otherTerms: known, course: course_name }) };
      };
      const firstAnswer = await generateCurriculum(prompt);
      if (!firstAnswer) {
        return NextResponse.json(
          { error: `The AI is busy, so ${label} was not written. Nothing was changed. Please try again in a minute.` },
          { status: 502 }
        );
      }
      let best = read(firstAnswer);
      if ((!best || best.problems.length > 0) && Date.now() - started < 100_000) {
        const again = await generateCurriculum(
          best ? prompt + askAgain(best.problems, { terms: [best.term] }) : prompt
        );
        const second = again ? read(again) : null;
        if (second && (!best || problemWeight(second.problems) < problemWeight(best.problems)))
          best = second;
      }
      const stop = best?.problems.find((problem) => problem.blocks);
      if (!best || stop) {
        return NextResponse.json(
          {
            error: `${label} came back incomplete${stop ? `. ${stop.message}` : "."} Nothing was changed. Please try again.`,
          },
          { status: 502 }
        );
      }
      written.push(best.term);
      attention = [...attention, ...best.problems];
      aiContent = { ...best.answer, ...(aiContent ?? {}) };
    }
    aiContent.terms = written;
  } else {
    aiContent = await generateCurriculum(promptFor(termNums) + CURRICULUM_UNIQUENESS_RULE);
    if (Array.isArray(aiContent?.terms))
      aiContent.terms = aiContent.terms
        .filter((t: any) => Array.isArray(t?.weeks) && t.weeks.length > 0)
        .map((t: any, index: number) =>
          tidyTerm(t, Number(t.term) || index + 1, Number(t.year) || resolvedYear)
        );
    if (!aiContent?.terms?.length) {
      return NextResponse.json(
        { error: "The AI is busy, so nothing was written or changed. Please try again in a minute." },
        { status: 502 }
      );
    }
  }

  // Writing takes a minute or more. Use the curriculum as it is now, so that an edit made
  // meanwhile is not lost.
  if (existingCurriculumId) {
    const { data: latest, error: latestError } = await admin
      .from("course_curricula")
      .select("content")
      .eq("id", existingCurriculumId)
      .maybeSingle();
    if (latestError || !latest) {
      return NextResponse.json(
        { error: "The terms already written could not be read, so nothing was changed. Please try again." },
        { status: 503 }
      );
    }
    existingCurriculumContent = latest.content;
  }

  // Chunked online: merge this single module into the modules already saved for
  // this course, so each call persists the complete (growing) document. The first
  // module establishes the top-level overview/outcomes; later modules preserve them.
  if (isOnlineChunk && Array.isArray(aiContent.terms)) {
    aiContent.terms = aiContent.terms.map((t: any) => ({
      ...t,
      term: moduleIdx,
      year: 1,
    }));
    const priorTerms: any[] = Array.isArray(existingCurriculumContent?.terms)
      ? (existingCurriculumContent.terms as any[])
      : [];
    const kept = priorTerms.filter((t: any) => Number(t.term) !== moduleIdx);
    aiContent.terms = [...kept, ...aiContent.terms].sort(
      (a: any, b: any) => Number(a.term) - Number(b.term)
    );
    if (moduleIdx > 1 && existingCurriculumContent) {
      for (const k of [
        "course_title",
        "overview",
        "learning_outcomes",
        "assessment_strategy",
        "materials_required",
        "recommended_tools",
      ] as const) {
        if (existingCurriculumContent[k] != null)
          aiContent[k] = existingCurriculumContent[k];
      }
    }
  }

  // Stamp year onto every generated term (in case AI omits it) and inject term start dates.
  const termStartDates: Record<string, string> = body.term_start_dates ?? {};
  if (aiContent?.terms && Array.isArray(aiContent.terms)) {
    aiContent.terms = aiContent.terms.map((term: any) => {
      const resolvedTerm = term.term || resolvedStartTerm;
      return {
        ...term,
        term: resolvedTerm,
        year: term.year ?? resolvedYear,
        start_date:
          termStartDates[String(resolvedTerm)] ||
          termStartDates[resolvedTerm] ||
          term.start_date ||
          null,
      };
    });
  }

  // Persist program_start_term, format, and christian_stem in content.metadata so it survives page reloads
  const existingMeta = existingCurriculumContent?.metadata ?? {};
  aiContent.metadata = {
    ...existingMeta,
    ...(aiContent.metadata ?? {}),
    program_start_term: resolvedStartTerm,
    format: format,
    christian_stem: true,
    grade_level:
      typeof grade_level === "string" ? grade_level : "General audience",
    subject_area: typeof subject_area === "string" ? subject_area : "",
    ...(format === "school" ? { weeks_per_term: wpt } : {}),
    ...(format === "bootcamp"
      ? {
          bootcamp_duration_weeks: Number(bootcamp_duration_weeks ?? 4),
          bootcamp_schedule: bootcamp_schedule ?? "fulltime",
        }
      : {}),
    ...(format === "online"
      ? {
          online_duration_weeks: Number(online_duration_weeks ?? 8),
          online_sessions_per_week: Number(online_sessions_per_week ?? 2),
        }
      : {}),
    ...(format === "selfpaced"
      ? {
          selfpaced_modules: Number(selfpaced_modules ?? 6),
          selfpaced_hours_per_module: Number(selfpaced_hours_per_module ?? 2),
        }
      : {}),
  };

  // Multi-year and multi-term merge: keep terms from other years, and keep terms from the same
  // year that are NOT in the current regeneration batch (to prevent deletion).
  if (
    format === "school" &&
    existingCurriculumContent?.terms?.length &&
    aiContent?.terms
  ) {
    const existingTermNums = new Set(termNums);
    const keptTerms = (existingCurriculumContent.terms as any[]).filter(
      (t: any) =>
        (t.year ?? 1) !== resolvedYear || !existingTermNums.has(t.term)
    );
    const mergedTerms = [...keptTerms, ...aiContent.terms].sort(
      (a: any, b: any) => (a.year ?? 1) - (b.year ?? 1) || a.term - b.term
    );
    aiContent.terms = mergedTerms;
    // A new term does not change what the course is. Keep the words the office already has.
    if (keptTerms.length > 0) {
      const { terms: _terms, metadata: _metadata, ...courseWords } = existingCurriculumContent;
      for (const [key, value] of Object.entries(courseWords)) {
        if (value != null && value !== "") aiContent[key] = value;
      }
    }
  }
  const description =
    body.description || existingCurriculumContent?.description || null;

  // Update existing or insert new — one live row per (course_id, school_id).
  // Prefer an explicit curriculum_id (open editor), else newest same-scope row.
  // Always bump version on that row and remove same-scope orphans.
  if (course_id) {
    const preferredId =
      typeof body.curriculum_id === "string" && body.curriculum_id.trim()
        ? body.curriculum_id.trim()
        : null;

    let existing: { id: string; version: number } | null = null;
    if (preferredId) {
      const { data: preferred } = await admin
        .from("course_curricula")
        .select("id, version, school_id, course_id")
        .eq("id", preferredId)
        .maybeSingle();
      if (
        preferred &&
        preferred.course_id === course_id &&
        (preferred.school_id ?? null) === (targetSchoolId ?? null)
      ) {
        existing = preferred as { id: string; version: number };
      }
    }

    if (!existing) {
      let existingQuery = admin
        .from("course_curricula")
        .select("id, version")
        .eq("course_id", course_id);
      if (targetSchoolId) {
        existingQuery = existingQuery.eq(
          "school_id",
          targetSchoolId
        ) as typeof existingQuery;
      } else {
        existingQuery = existingQuery.is(
          "school_id",
          null
        ) as typeof existingQuery;
      }
      const { data: existingRows } = await existingQuery
        .order("updated_at", { ascending: false })
        .limit(1);
      existing = (existingRows?.[0] as { id: string; version: number } | undefined) ?? null;
    }

    if (existing) {
      const { data, error } = await admin
        .from("course_curricula")
        .update({
          content: { ...aiContent, description },
          version: Number((existing as { version: number }).version || 1) + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", (existing as { id: string }).id)
        .select("*, schools(id, name)")
        .single();
      if (error)
        return NextResponse.json({ error: error.message }, { status: 500 });

      const consolidated = await consolidateSameScopeCurricula(admin, {
        courseId: course_id,
        schoolId: targetSchoolId,
        keepId: (existing as { id: string }).id,
      });
      if (consolidated.error) {
        return NextResponse.json(
          { error: consolidated.error, data },
          { status: 500 }
        );
      }

      return NextResponse.json({
        data,
        consolidated_orphans: consolidated.removed,
        attention: attention.map((problem) => problem.message),
      });
    }
  }

  const insertPayload: Record<string, unknown> = {
    content: { ...aiContent, description },
    version: 1,
    created_by: user.id,
    is_visible_to_school: body.is_visible_to_school === true,
  };
  if (course_id) insertPayload.course_id = course_id;
  insertPayload.school_id = targetSchoolId;

  const { data, error } = await admin
    .from("course_curricula")
    .insert(insertPayload as any)
    .select("*, schools(id, name)")
    .single();

  if (error)
    return NextResponse.json({ error: error.message }, { status: 500 });

  if (course_id && data?.id) {
    await consolidateSameScopeCurricula(admin, {
      courseId: course_id,
      schoolId: targetSchoolId,
      keepId: data.id as string,
    });
  }

  return NextResponse.json(
    { data, attention: attention.map((problem) => problem.message) },
    { status: 201 }
  );
}

export async function DELETE(req: NextRequest) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id)
    return NextResponse.json({ error: "id is required" }, { status: 400 });

  const { data: profile } = await supabase
    .from("portal_users")
    .select("role")
    .eq("id", user.id)
    .single();
  if (!profile || profile.role !== "admin") {
    return NextResponse.json(
      { error: "Only the Academic Office can delete curriculum drafts." },
      { status: 403 }
    );
  }

  const admin = adminClient();
  const cleanupPolicy = await loadCleanupPolicy(admin as any);
  if (!mayHardDeleteRebuildableContent(cleanupPolicy)) {
    return NextResponse.json(
      { error: STRICT_CLEANUP_MESSAGE, code: "STRICT_RETENTION" },
      { status: 409 }
    );
  }
  const force = url.searchParams.get("force") === "1";

  if (force) {
    const cleaned = await forceDeleteCurriculumDraft(admin, id);
    if (!cleaned.ok)
      return NextResponse.json({ error: cleaned.error }, { status: 500 });
    return NextResponse.json({ success: true, forced: true });
  }

  const [
    { count: releaseCount },
    { count: planCount },
    { count: trackingCount },
  ] = await Promise.all([
    admin
      .from("academic_curriculum_releases")
      .select("id", { count: "exact", head: true })
      .eq("source_curriculum_id", id),
    admin
      .from("lesson_plans")
      .select("id", { count: "exact", head: true })
      .eq("curriculum_version_id", id),
    admin
      .from("curriculum_week_tracking")
      .select("id", { count: "exact", head: true })
      .eq("curriculum_id", id),
  ]);
  if (
    (releaseCount ?? 0) > 0 ||
    (planCount ?? 0) > 0 ||
    (trackingCount ?? 0) > 0
  ) {
    return NextResponse.json(
      {
        error:
          "This curriculum is linked to editions, plans, or week records. Retry with force=1 to clean blockers and delete this draft.",
        can_force: true,
        official_release_count: releaseCount ?? 0,
        linked_plan_count: planCount ?? 0,
        delivery_record_count: trackingCount ?? 0,
      },
      { status: 409 }
    );
  }
  const { error } = await admin.from("course_curricula").delete().eq("id", id);
  if (error)
    return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ success: true });
}
