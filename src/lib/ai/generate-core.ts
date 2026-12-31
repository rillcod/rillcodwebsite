/**
 * AI generation engine — the prompts, the model queue and the execution ladder.
 *
 * This used to live entirely inside /api/ai/generate, which meant the only way
 * to reach it from another server route was an HTTP call back into the app.
 * The lesson-plan generators did exactly that, and it was why every one of them
 * failed while flashcards — the one generator that called Gemini in-process —
 * kept working. A self-fetch has to re-authenticate, has to resolve a base URL
 * that is correct for the running deployment, and spends the caller's remaining
 * function time on a second cold request. Flashcards had none of those failure
 * modes because they never left the process.
 *
 * So the engine is a library and the route is a caller like any other. Server
 * code calls generateAIContent directly; only browsers go through the route.
 */
import { HOUSE, lessonForWriter, lessonNotesPrompt, lessonWritingPrompt, notesProblems, tidyLesson, tidyLessonNotes } from "@/lib/lessons/lesson-writing";
import { jsonrepair } from "jsonrepair";
import { askToFix, lessonReviewPrompt, mend, readFindings, type Finding } from "@/lib/lessons/lesson-review";
import { projectWritingPrompt, tidyProject } from "@/lib/lessons/project-writing";
import { techNow, type TechStory } from "@/lib/lessons/tech-now";
import { geminiGenerateText } from "@/lib/gemini/client";
import { cloudflareGenerateText, hasCloudflareAi } from "@/lib/ai/cloudflare-ai";
import { groqGenerateText, hasGroqKey } from "@/lib/ai/groq-free";
import { cerebrasGenerateText, hasCerebrasKey } from "@/lib/ai/cerebras-free";
import { generateTextFreeFirst } from "@/lib/ai/text-free-first";
import {
  openRouterComplete,
  MIN_CONTENT_CHARS,
  OPENROUTER_MAX_OUTPUT_TOKENS,
} from "@/lib/ai/openrouter";
import { modelQueueFor } from "@/lib/ai/model-policy";
import { remarkBand } from "@/lib/reports/smart-remarks";
import { recordModelFailure, recordModelSuccess } from "@/lib/ai/model-health";
import { hasHuggingFaceKey } from "@/lib/ai/huggingface";
import { buildCbtEntrySuggestion } from "@/lib/cbt/predictive-entry";
import { isFiller, isOnlyHeading } from "@/lib/cbt/question-check";
import {
  buildAssessmentBlueprint,
  dedupeCbtQuestions,
  inferCognitiveLevel,
  parsePremadeQuestionsFromText,
  resolveMcqAnswerToOption,
  stripOptionPrefix,
} from "@/lib/cbt/question-bank-catalog";
import { EQUIPMENT } from "@/lib/partnerships/promises";
import { meetingContinuityInstruction } from "@/lib/academic/session-identity";

export const MODELS = [
  // ── Tier 1: Premium (best quality) ─────────────────────────────
  "google/gemini-2.5-flash", // Gemini 2.5 Flash (stable, OpenRouter)
  "google/gemini-2.0-flash-001", // Gemini 2.0 Flash Stable (fallback)
  "x-ai/grok-2-1212", // Grok-2 (Wit & Logic)
  "moonshotai/kimi-k2.5", // High Intelligence (Kimi)
  // ── Tier 2: DeepSeek family ────────────────────────────────────
  "deepseek/deepseek-chat-v3-5", // DeepSeek V3.2 (latest)
  "deepseek/deepseek-chat", // DeepSeek V3.0
  "deepseek/deepseek-r1:free", // DeepSeek R1 (reasoning, free)
  // ── Tier 3: Qwen3 family ──────────────────────────────────────
  "qwen/qwen3-235b-a22b:free", // Qwen3 235B (free tier)
  "qwen/qwen3-30b-a3b:free", // Qwen3 30B (free tier)
  "qwen/qwen3-14b:free", // Qwen3 14B (free tier)
  // ── Tier 4: MiniMax ───────────────────────────────────────────
  "minimax/minimax-01", // MiniMax M2.5 (long context)
  // ── Tier 5: GLM / ZhipuAI ─────────────────────────────────────
  "zhipuai/glm-4-flash:free", // GLM-4 Flash (free tier)
  "zhipuai/glm-z1-flash:free", // GLM-Z1 Flash (free tier)
  // ── Tier 6: StepFun ───────────────────────────────────────────
  "stepfun/step-3-5-flash", // StepFun Step 3.5 Flash
  // ── Tier 7: MiMo ──────────────────────────────────────────────
  "xiaomi/mimo-v2-flash:free", // MiMo V2 Flash (free)
  // ── Tier 8: Reliability fallbacks ─────────────────────────────
  "google/gemini-2.0-flash-lite-001",
  "meta-llama/llama-3.3-70b-instruct",
  "mistralai/mistral-large-2411",
  "meta-llama/llama-3.1-8b-instruct:free", // Fast free fallback
  "mistralai/mistral-7b-instruct:free", // Emergency fallback
];

export const SYSTEM_PROMPT = `You write teaching material for Rillcod Technologies, a Christian company that teaches coding, robotics and AI in Nigerian schools, from KG to SS3.

HOW YOU WRITE
- Plain British English and short sentences. Explain a new word the first time you use it, with something the learner already knows.
- Every example is real enough to try: a person, a place they could meet, small numbers they can check, and the exact result they will see.
- Make it hard to put down: start in the moment, let people speak, give the learner the problem to solve, and stop just before the answer. The excitement is in what happens, never in loud words.
- One lesson, assignment or project stays with one example from the first line to the last. Nothing is added as decoration.
- Say what to do, what they should see, and what to do when it goes wrong. Code must run as written.
- Teach only what the class plan and the course ask for. Do not skip a step a beginner needs.

WHAT YOU NEVER DO
- Invent facts, statistics, quotes, company stories, links or videos.
- Use the same worn examples each time, or famous company names to sound local.
- Force a Bible story. Use one only when it truly makes the idea clearer, and only briefly.
- Write vague tasks, empty praise or advertising words.

Follow the shape asked for in the request exactly. Return ONLY valid JSON.`;

export const REPORT_FEEDBACK_SYSTEM_PROMPT = `You are a warm, experienced Nigerian class teacher and educator at Rillcod Technologies. You know how children learn, and you talk to parents as people, not as a report.
Use simple British English that any parent can read once and understand.
Do not add religious, biblical, spiritual, or metaphor-heavy wording unless the teacher's provided observation already contains it.
Do not invent scores, incidents, awards, or personal details.
Return ONLY valid JSON.`;

export type GenerateType =
  | "lesson"
  | "lesson-notes"
  | "lesson-review"
  | "lesson-plan"
  | "library-content"
  | "assignment"
  | "project"
  | "cbt"
  | "report-feedback"
  | "cbt-grading"
  | "newsletter"
  | "code-generation"
  | "daily-missions"
  | "lesson-hook"
  | "custom"
  | "curriculum"
  | "programme-curriculum"
  | "flashcard"
  | "slides";

export interface GenerateRequest {
  type: GenerateType;
  topic: string;
  studentName?: string;
  gradeLevel?: string;
  subject?: string;
  durationMinutes?: number;
  termWeeks?: number;
  contentType?: string;
  lessonMode?: "academic" | "project" | "interactive";
  attendance?: string;
  assignments?: string;
  currentContent?: any;
  questionCount?: number;
  mcqCount?: number;
  theoryCount?: number;
  tone?: string;
  audience?: string;
  // For grading
  questions?: any[];
  studentAnswers?: Record<string, string>;
  // For assignment generation
  assignmentType?: string;
  questionMix?: string;
  /**
   * The Academic Office's house frame for a practical project, from
   * curriculum_project_registry. Shapes the task; never supplies its content —
   * one frame serves thousands of weeks, so it cannot know this week's topic.
   */
  projectFrame?: string;
  projectFrameMinutes?: number | null;
  projectFrameDifficulty?: number | null;
  // For daily missions & hooks
  xp?: number;
  streak?: number;
  lessonsDone?: number;
  avgScore?: number;
  nextLesson?: string;
  program?: string;
  // Student identity
  gender?: string | null;
  // For report feedback
  theoryScore?: number | string;
  practicalScore?: number | string;
  participationScore?: number | string;
  classworkScore?: number | string;
  assessmentScore?: number | string;
  attendanceScore?: number | string;
  overallScore?: number | string;
  overallGrade?: string;
  proficiencyLevel?: string;
  courseName?: string;
  programName?: string;
  className?: string;
  examType?: "examination" | "evaluation";
  sourceName?: string;
  // Qualifiers selected/typed by the teacher — used to ground AI output
  participationGrade?: string;
  projectsGrade?: string;
  homeworkGrade?: string;
  recommendations?: string[];
  /** Plain statements the writer may rely on. It adds no others. */
  facts?: string[];
  /** The comment as built from the marks. The writer makes it sound natural and adds nothing. */
  commentDraft?: { key_strengths: string; areas_for_growth: string };
  prompt?: string;
  difficulty?: string;
  // Curriculum context — used to tailor lessons to specific course/program
  siblingLessons?: string[]; // Titles of other lessons in the same course (for continuity)
  /** Calendar week + teaching session — Session 2 must continue Session 1, not copy it. */
  weekNumber?: number;
  classMeeting?: number;
  meetingsThisWeek?: number;
  alreadyTaughtThisWeek?: string[];
  /** Syllabus week spine (student + teacher lines) — bulk generation */
  syllabusReference?: string;
  planWeekObjectives?: string;
  planWeekActivities?: string;
  lessonSummary?: string;
  slideCount?: number;
  /** Titles already generated in the current bulk job — reduce repetition */
  priorLessonTitlesThisRun?: string[];
  /** The class activity comes from the lesson guide and is added after writing. */
  guided?: { code: string };
  /** What this class has already had. */
  classMemory?: string;
  /** True stories from the last weeks, for a lesson. */
  news?: TechStory[];
  /** A first draft for the editor, and what was wrong with it. */
  draft?: unknown;
  putRight?: string[];
  /** Mistakes the second reader found in earlier lessons, as general rules. */
  learnt?: string[];
  /** Nobody is waiting on the page, so there is time to write it again. */
  patient?: boolean;
  priorAssignmentTitlesThisRun?: string[];
  // Curriculum generation specific fields
  course_name?: string;
  grade_level?: string;
  subject_area?: string;
  term_count?: number;
  weeks_per_term?: number;
  notes?: string;
  /** Extracted text from a teacher's PPTX/PDF/DOCX/TXT file(s) — grounds generation in their real material. */
  sourceMaterial?: string;
  /** When true, generate questions SOLELY from the uploaded source document(s) without introducing external topics. */
  strictSourceOnly?: boolean;
  /** Number of combined source documents included in sourceMaterial. */
  sourceFileCount?: number;
  /** Existing question stems already on the paper — AI must NOT repeat or paraphrase these. */
  existingQuestions?: string[];
  /** Mode for CBT designer: generate fresh aligned questions or extract/align premade questions from TXT/PDF/paste. */
  cbtMode?: "generate" | "align_premade";
  /** Raw premade questions text from TXT/PDF/paste to clean, complete, and align with blueprint output. */
  premadeQuestionsText?: string;

  // Duration-programme curriculum, taken from the published programme page so
  // what gets taught cannot drift from what was advertised to parents.
  programme_title?: string;
  /** The track's advertised topic list. Every one must appear in the syllabus. */
  topics?: string[];
  /** The page's own week spine: [{ num, tag, title, desc }]. */
  programme_weeks?: Array<Record<string, unknown>>;
  week_count?: number;
  /** Absolute programme-calendar week numbers for this module (e.g. [4, 5]). */
  week_numbers?: number[];
  /** Track marketing label, e.g. "Module 1 · Weeks 1–2". */
  track_week_label?: string;
  ages_label?: string;
  duration_label?: string;
  hero_blurb?: string;
  track_desc?: string;
  /** Class meetings per calendar week (1–7) for duration programmes. */
  sessions_per_week?: number;
}

type CbtGenerationPlan = {
  examType: "examination" | "evaluation";
  requestedMcq: number;
  requestedOpen: number;
  mcqCount: number;
  openCount: number;
  totalQ: number;
  maxQuestions: number;
  durationMinutes: number;
  passingScore: number;
  objectivePoints: number;
  theoryPoints: number;
  boundaryNote: string;
};

function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function getCbtGenerationPlan(req: GenerateRequest): CbtGenerationPlan {
  const examType = req.examType === "evaluation" ? "evaluation" : "examination";
  const entryDefaults = buildCbtEntrySuggestion(examType);
  const maxQuestions = entryDefaults.maximumQuestions;
  const requestedMcq = clampInt(
    req.mcqCount,
    0,
    80,
    req.questionCount ?? entryDefaults.mcqCount
  );
  const requestedOpen = clampInt(
    req.theoryCount,
    0,
    80,
    entryDefaults.theoryCount
  );
  const requestedTotal =
    requestedMcq + requestedOpen ||
    clampInt(
      req.questionCount,
      entryDefaults.minimumQuestions,
      maxQuestions,
      entryDefaults.mcqCount + entryDefaults.theoryCount
    );

  let mcqCount = requestedMcq;
  let openCount = requestedOpen;

  if (requestedTotal > maxQuestions) {
    const scale = maxQuestions / requestedTotal;
    mcqCount = Math.floor(requestedMcq * scale);
    openCount = Math.floor(requestedOpen * scale);
    while (mcqCount + openCount < maxQuestions) {
      if (requestedMcq >= requestedOpen) mcqCount++;
      else openCount++;
    }
  }

  if (req.cbtMode !== "align_premade" && mcqCount + openCount < entryDefaults.minimumQuestions) {
    const needed = entryDefaults.minimumQuestions - (mcqCount + openCount);
    if (mcqCount > 0 || openCount === 0) mcqCount += needed;
    else openCount += needed;
  }

  const totalQ = mcqCount + openCount;
  const generatedDefaults = buildCbtEntrySuggestion(examType, {
    mcqCount,
    theoryCount: openCount,
  });
  const durationMinutes = generatedDefaults.durationMinutes;

  const objectivePoints = examType === "evaluation" ? 2 : 2;
  const theoryPoints = examType === "evaluation" ? 5 : 6;
  const passingScore = generatedDefaults.passingScore;
  const boundaryNote = `${generatedDefaults.label} boundary: ${generatedDefaults.minimumQuestions}-${generatedDefaults.maximumQuestions} questions. ${generatedDefaults.boundaryNote}`;

  return {
    examType,
    requestedMcq,
    requestedOpen,
    mcqCount,
    openCount,
    totalQ,
    maxQuestions,
    durationMinutes,
    passingScore,
    objectivePoints,
    theoryPoints,
    boundaryNote,
  };
}

function finalizeCbtGeneratedData(parsed: any, req: GenerateRequest): any {
  const plan = getCbtGenerationPlan(req);
  const rawQuestions = Array.isArray(parsed?.questions) ? parsed.questions : [];
  const objective: any[] = [];
  const open: any[] = [];

  for (const q of rawQuestions) {
    // "Answer all questions." is printed on the paper, not answered by a learner.
    if (!String(q?.question_text ?? "").trim() || isOnlyHeading(q) || isFiller(q)) continue;
    const type = String(q?.question_type ?? "").trim().toLowerCase();
    const hasOptions = Array.isArray(q?.options) && q.options.filter((o: any) => String(o ?? "").trim()).length >= 2;
    if (["essay", "long_answer", "fill_blank", "fill_in_blank", "short_answer", "subjective", "theory", "coding_blocks", "coding"].includes(type)) {
      open.push(q);
    } else if (["multiple_choice", "mcq", "objective", "obj", "true_false", "boolean"].includes(type) || hasOptions) {
      objective.push(q);
    } else {
      open.push(q);
    }
  }

  const pickedObjective =
    req.cbtMode === "align_premade" && rawQuestions.length > 0
      ? objective
      : objective.slice(0, plan.mcqCount);

  const pickedOpen =
    req.cbtMode === "align_premade" && rawQuestions.length > 0
      ? open
      : open.slice(0, plan.openCount);

  // Too few is said plainly. Made-up questions used to fill the gap and learners were marked on them.
  if (pickedObjective.length + pickedOpen.length === 0) {
    throw new Error("The AI did not write any usable questions");
  }

  const questions = [...pickedObjective, ...pickedOpen].map((q, idx) => {
    const isObjective = idx < pickedObjective.length;
    const typeMap: Record<string, string> = {
      mcq: "multiple_choice",
      objective: "multiple_choice",
      obj: "multiple_choice",
      boolean: "true_false",
      fill_in_blank: "fill_blank",
      short_answer: "fill_blank",
      subjective: "essay",
      long_answer: "essay",
      theory: "essay",
      coding: "coding_blocks",
    };
    const rawType = String(q.question_type ?? "").trim().toLowerCase();
    const mappedType = typeMap[rawType] ?? rawType;
    const type = [
      "multiple_choice",
      "true_false",
      "fill_blank",
      "essay",
      "coding_blocks",
    ].includes(mappedType)
      ? mappedType
      : isObjective
      ? "multiple_choice"
      : "essay";
    const options: string[] = isObjective
      ? type === "true_false"
        ? ["True", "False"]
        : Array.isArray(q.options) && q.options.length >= 2
        ? Array.from(
            new Set<string>(
              q.options
                .slice(0, 6)
                .map((o: any) => stripOptionPrefix(String(o ?? "").trim()))
                .filter((s: string) => s.length > 0),
            ),
          )
        : []
      : [];
    const questionText = String(q.question_text ?? "").trim();
    const rawMeta =
      q.metadata && typeof q.metadata === "object" && !Array.isArray(q.metadata)
        ? q.metadata
        : {};
    const section =
      q.section ?? rawMeta.section ?? (isObjective ? "objective" : "subjective");
    const cognitiveLevel =
      rawMeta.cognitive_level &&
      ["foundation", "application", "reasoning"].includes(rawMeta.cognitive_level)
        ? rawMeta.cognitive_level
        : inferCognitiveLevel(questionText, type);
    const curriculumTag =
      rawMeta.curriculum_tag ||
      q.curriculum_tag ||
      req.sourceName ||
      req.courseName ||
      req.topic;

    const rawAnswer = String(
      q.correct_answer ?? q.marking_guide ?? rawMeta.marking_guide ?? ""
    ).trim();
    const resolvedAnswer = isObjective
      ? type === "true_false"
        ? /^false$/i.test(rawAnswer)
          ? "False"
          : "True"
        : (() => {
            const direct = resolveMcqAnswerToOption(rawAnswer, options);
            if (options.includes(direct)) return direct;
            const fromExp = resolveMcqAnswerToOption(String(q.explanation ?? q.marking_guide ?? ""), options);
            return options.includes(fromExp) ? fromExp : "";
          })()
      : rawAnswer ||
        String(q.explanation ?? "").trim() ||
        "Award full marks for accurate explanation, correct terminology, and a relevant example.";

    const markingGuide =
      String(
        q.marking_guide ??
          rawMeta.marking_guide ??
          q.explanation ??
          (isObjective
            ? `Correct option: ${resolvedAnswer}. Award ${Number(q.points) > 0 ? Number(q.points) : plan.objectivePoints} mark(s) for selecting this exact option.`
            : resolvedAnswer)
      ).trim() || undefined;

    return {
      question_text: questionText,
      question_type: type,
      options,
      correct_answer: resolvedAnswer,
      marking_guide: markingGuide,
      points:
        Number(q.points) > 0
          ? Number(q.points)
          : isObjective
          ? plan.objectivePoints
          : plan.theoryPoints,
      section,
      explanation: q.explanation ? String(q.explanation) : markingGuide,
      metadata: {
        ...rawMeta,
        section,
        cognitive_level: cognitiveLevel,
        curriculum_tag: curriculumTag,
        ...(markingGuide ? { marking_guide: markingGuide } : {}),
        ...(typeof (q.image_description ?? rawMeta.image_description) === "string" &&
        String(q.image_description ?? rawMeta.image_description).trim()
          ? { image_description: String(q.image_description ?? rawMeta.image_description).trim() }
          : {}),
        ...(typeof (q.figure_caption ?? rawMeta.figure_caption) === "string" &&
        String(q.figure_caption ?? rawMeta.figure_caption).trim()
          ? { figure_caption: String(q.figure_caption ?? rawMeta.figure_caption).trim() }
          : {}),
        ...(typeof (q.diagram_svg ?? rawMeta.diagram_svg) === "string" &&
        String(q.diagram_svg ?? rawMeta.diagram_svg).trim()
          ? { diagram_svg: String(q.diagram_svg ?? rawMeta.diagram_svg).trim() }
          : {}),
        ...(typeof (q.motion_cue ?? rawMeta.motion_cue) === "string" &&
        String(q.motion_cue ?? rawMeta.motion_cue).trim()
          ? { motion_cue: String(q.motion_cue ?? rawMeta.motion_cue).trim() }
          : {}),
      },
    };
  });

  const deduped = dedupeCbtQuestions(
    questions,
    req.cbtMode === "align_premade" ? [] : (req.existingQuestions ?? []),
  );
  const finalQuestions = deduped.unique.length > 0 ? deduped.unique : questions;

  const resolvedTitle =
    parsed?.title ||
    `${req.topic} ${
      plan.examType === "evaluation" ? "Evaluation" : "Examination"
    }`;

  const blueprint = buildAssessmentBlueprint(finalQuestions, {
    title: resolvedTitle,
    courseTitle: req.courseName || req.subject || req.topic,
    sourceName: req.sourceName || req.topic,
    durationMinutes: plan.durationMinutes,
  });

  return {
    ...parsed,
    title: resolvedTitle,
    description:
      parsed?.description ||
      `${plan.boundaryNote} Generated from the selected course context.`,
    duration_minutes: plan.durationMinutes,
    passing_score: plan.passingScore,
    questions: finalQuestions,
    blueprint,
    generation_constraints: {
      exam_type: plan.examType,
      requested_mcq: plan.requestedMcq,
      requested_theory: plan.requestedOpen,
      generated_mcq: pickedObjective.length,
      generated_theory: pickedOpen.length,
      max_questions: plan.maxQuestions,
      boundary_note: plan.boundaryNote,
    },
  };
}

function normalizeGeneratedLessonNotes(
  parsed: any,
  req: GenerateRequest
): { lesson_notes: string } {
  let notes =
    typeof parsed?.lesson_notes === "string"
      ? parsed.lesson_notes
      : typeof parsed === "string"
      ? parsed
      : "";
  notes = notes
    .replace(/^```(?:json|markdown|md)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  if (notes.startsWith("{") && notes.endsWith("}")) {
    try {
      const nested = JSON.parse(notes);
      if (typeof nested?.lesson_notes === "string") notes = nested.lesson_notes;
    } catch {
      // Keep raw text if this only looks like JSON.
    }
  }

  if (!notes.includes("\n") && notes.includes("\\n"))
    notes = notes.replace(/\\n/g, "\n");
  notes = notes.replace(/\\"/g, '"').trim();

  const hasMarkdownStructure =
    /(^|\n)\s{0,3}#{2,3}\s+\S|(^|\n)\s*[-*]\s+\S|```/.test(notes);
  if (notes && !hasMarkdownStructure) {
    notes = `## ${req.topic}\n\n${notes}`;
  }

  return { lesson_notes: notes };
}

export function finalizeGeneratedData(
  type: GenerateType,
  parsed: any,
  req: GenerateRequest
): any {
  if (type === "cbt") return finalizeCbtGeneratedData(parsed, req);
  if (type === "lesson-notes") {
    const written = normalizeGeneratedLessonNotes(parsed, req);
    return { lesson_notes: tidyLessonNotes(written.lesson_notes) };
  }
  if (type === "lesson") {
    const { data, problems } = tidyLesson(parsed ?? {}, { guided: req.guided, news: req.news });
    return { ...data, problems };
  }
  if (isProject(req)) {
    const { data, problems, draft } = tidyProject(parsed ?? {}, [req.lessonSummary, req.syllabusReference].filter(Boolean).join("\n"));
    return { ...data, problems, draft };
  }
  if (type === "lesson-review") return { findings: readFindings(parsed, String(req.draft ?? "")) };
  return parsed;
}

/**
 * Evenly condenses long extracted documents (PDFs, PPTX slides, Word docs, articles)
 * to fit safely within every free AI provider's TPM/context window while sampling
 * across EVERY section/page/slide from start to finish (never just the first page).
 */
export function condenseSourceForModel(raw: string, maxChars: number): string {
  const clean = String(raw || "").trim();
  if (!clean || clean.length <= maxChars) return clean;

  // Split on explicit [Page N], [Slide N], or === FILE boundaries when present
  const sectionParts = clean
    .split(/(?=(?:^|\n)(?:\[(?:Page|Slide)\s+\d+\]|={3,}\s*(?:FILE|DOCUMENT|ATTACHMENT)))/i)
    .map((p) => p.trim())
    .filter(Boolean);

  if (sectionParts.length >= 2) {
    const perSectionBudget = Math.max(260, Math.floor((maxChars - sectionParts.length * 4) / sectionParts.length));
    const sampled = sectionParts.map((part) => {
      if (part.length <= perSectionBudget) return part;
      const sliced = part.slice(0, perSectionBudget);
      const lastBreak = Math.max(sliced.lastIndexOf("\n"), sliced.lastIndexOf(". "));
      return (lastBreak > perSectionBudget * 0.6 ? sliced.slice(0, lastBreak + 1) : sliced).trim();
    });
    return sampled.join("\n\n").slice(0, maxChars).trim();
  }

  // Fallback for continuous articles/prose: keep beginning, middle, and conclusion evenly
  const third = Math.floor(maxChars / 3);
  const midStart = Math.max(third, Math.floor((clean.length - third) / 2));
  const head = clean.slice(0, third).trim();
  const mid = clean.slice(midStart, midStart + third).trim();
  const tail = clean.slice(clean.length - third).trim();
  return `${head}\n\n[...]\n\n${mid}\n\n[...]\n\n${tail}`.slice(0, maxChars).trim();
}

const isProject = (req: GenerateRequest) => req.type === "project" || (req.type === "assignment" && req.assignmentType === "project");

const projectPrompt = (req: GenerateRequest) =>
  projectWritingPrompt({
    topic: req.topic, grade: req.gradeLevel ?? "Basic 1–SS3", course: req.courseName ?? req.subject, level: req.difficulty,
    plan: [req.syllabusReference, req.planWeekObjectives, req.planWeekActivities, req.sourceMaterial, req.lessonSummary].map((part) => part?.trim()).filter(Boolean).join("\n\n"),
    frame: req.projectFrame, minutes: req.projectFrameMinutes ?? undefined, learnt: req.learnt, draft: req.draft, putRight: req.putRight,
  });

export function buildPrompt(req: GenerateRequest): string {
  // Shared grounding block — when a teacher attaches 1 or more documents (PPTX/PDF/DOCX/TXT),
  // generation performs deep structural analysis across every slide/page/section (up to 28,000 chars).
  const isMultiFile = Number(req.sourceFileCount ?? 0) > 1;
  const sourceHeader = req.strictSourceOnly
    ? `DEEP DOCUMENT ANALYSIS — STRICT SOURCE-ONLY MODE:
1. Carefully read and analyze EVERY slide, page, table, formula, and code example in the uploaded document(s) below from beginning to end (do NOT stop after the first few slides/pages).
2. Generate EVERY question, option, correct answer, and point-by-point marking guide SOLELY from the provided document(s). Do NOT introduce outside concepts not covered in the document(s).
3. Tag each question's metadata.curriculum_tag with the exact Slide/Page/Section heading it comes from.
4. REAL-LIFE EXAM ILLUSTRATIONS: When a question tests a visual, spatial, flowchart, circuit, physics/motion, geometry, data chart, or hardware architecture concept, include metadata.figure_caption, metadata.image_description (clear accessible description of what the diagram shows), and an optional clean self-contained metadata.diagram_svg (<svg viewBox="0 0 400 200"> using currentColor/stroke accents and optional class="exam-pulse" on active motion/flow elements; NO scripts or external URLs).
4. Aim for deep academic quality: mix conceptual understanding (35%), applied scenario / code tracing (40%), and analytical debugging / comparison / evaluation (25%).${
        isMultiFile
          ? `\n5. Multiple files (${req.sourceFileCount}) are combined below — distribute questions evenly across ALL uploaded files and synthesize related ideas across them.`
          : ""
      }`
    : `DEEP DOCUMENT ANALYSIS — SOURCE MATERIAL:
Analyze EVERY slide, page, table, and code example in the teacher's document(s) below from start to finish. Keep the exact terminology, scope, and examples, tag each question with its source Slide/Page heading, and write thorough point-by-point marking guides.${
        isMultiFile
          ? ` Multiple files (${req.sourceFileCount}) are combined below — cover ALL provided files evenly.`
          : ""
      }`;
  const sourceBlock = req.sourceMaterial?.trim()
    ? `\n${sourceHeader}\n"""\n${condenseSourceForModel(req.sourceMaterial, 14_000)}\n"""`
    : "";

  switch (req.type) {
    case "custom":
      return req.prompt || req.topic;
    case "cbt-grading":
      return `You are an AI Grader for Rillcod Technologies. Grade the following student's responses for a CBT exam.
Questions and Rubrics: ${JSON.stringify(req.questions)}
Student Answers: ${JSON.stringify(req.studentAnswers)}

Return a JSON object with this exact shape:
{
  "scores": {
    "question_id": number // score awarded for this question (0 to max points)
  },
  "feedback": "string — overall encouraging feedback and specific points for improvement",
  "rationale": {
    "question_id": "string — brief explanation for the assigned score (internal use)"
  }
}

Important: Be fair but encouraging. For 'essay' questions, look for key concepts. For 'fill_blank', allow minor spelling variations unless it's a technical term.`;

    case "report-feedback": {
      const score = req.overallScore === undefined || req.overallScore === null || req.overallScore === "" ? null : Number(req.overallScore);
      const level = score === null || !Number.isFinite(score) ? "" : {
        top: "excellent. Give a real challenge, not a weakness",
        strong: "strong, with a little left to reach the top",
        steady: "fair and moving forward. Be encouraging and clear",
        pass: "just passed. Be kind, and honest that the basics are not firm",
        support: "low. Be gentle and honest, never shame the child, and give hope with a first small step",
      }[remarkBand(score)];
      const name = req.studentName ?? "The learner";
      const seen = [
        req.participationGrade && `In class: ${req.participationGrade}`,
        req.projectsGrade && `Projects: ${req.projectsGrade}`,
        req.homeworkGrade && `Homework: ${req.homeworkGrade}`,
      ].filter(Boolean);
      const facts = (Array.isArray(req.facts) ? req.facts : req.recommendations ?? []).slice(0, 14).map((fact) => `- ${String(fact).slice(0, 320)}`);
      const draft = req.commentDraft;
      const low = score !== null && score < 55;
      const pronouns = req.gender === "male" ? "he, him, his" : req.gender === "female" ? "she, her" : `none known, so say "${name}" once and "your child" after that, and never he or she`;

      return `You are a Nigerian class teacher, and also the person families come to for advice. You taught this child all term. The parents are sitting in front of you. Write what you would say to them about this result, for the two comment boxes on the report.

Child: ${name}
Words for the child: ${pronouns}
${req.gradeLevel ? `Class: ${req.gradeLevel}\n` : ""}${req.courseName || req.subject ? `Course: ${req.courseName || req.subject}\n` : ""}Topic: ${req.topic}
${level ? `This result is ${level}.` : "No total is recorded, so do not say how strong the result is."}
${seen.length ? `\nWhat the teacher noted (say it in your own words):\n- ${seen.join("\n- ")}\n` : ""}${facts.length ? `\nWhat is known:\n${facts.join("\n")}\n` : ""}
${draft ? `YOUR OWN NOTES, made from the marks. Every fact in them is true:
1. ${String(draft.key_strengths).slice(0, 520)}
2. ${String(draft.areas_for_growth).slice(0, 520)}
Say these notes to the parents in your own natural speaking voice. Keep every meaning and keep the same strength of praise or worry. Join short sentences, drop repeats, and add no new fact.

` : ""}KEY STRENGTHS: ${low ? `the topic was hard for ${name}. Do not say ${name} understands it. Say honestly where things stand, then one true word of encouragement.` : `say where ${name} stands in this topic, then the one thing under "went well" that matters most. If nothing is listed there, end with a short warm word.`}
AREAS FOR GROWTH: name the ONE need that matters most, kindly and clearly. Then give one small thing to do at home that belongs to this course and needs no computer, or one question the parent can ask ${name}.

HOW A TEACHER TALKS
- Speak as "we" to the parents. Short, warm, everyday English. Two or three short sentences in each box, under 300 characters.
- Be particular to this course and topic. If the sentence would suit any child in any subject, write it again.
- Use the name once or twice in each box, never "the student" or "the learner".
- Say only what is written above. Nothing about homework, attendance, projects, behaviour or feelings unless it is listed. Never guess a reason for a mark.
- No numbers, grades, brackets, religion, or grand report words such as exemplary, commendable, demonstrates, mastery, proficiency, showcases, journey, foster or unlock.

- Do not claim a skill, effort or attitude that is not written above. "Good effort" and "works hard" are claims too.
- Read the marks together, not one by one. If the notes say how this child learns, such as building well but finding papers hard, let that lead.
- Give the parent a picture they can see at home, not a general word. "Let her explain her program to you after supper" is better than "encourage practice".
- Do not open both boxes with the name, and do not start two sentences in the same way.
- Never write "What went well is", "needs attention" or "The exam was lower than the tests" as a label. Say it as a person would.

Return ONLY this JSON (no extra text):
{
  "key_strengths": "what you would tell the parents went well",
  "areas_for_growth": "the one need, and how home can help"
}`;
    }

    case "lesson-notes":
      return lessonNotesPrompt({
        topic: req.topic,
        grade: req.gradeLevel ?? "Basic 1–SS3",
        subject: req.courseName ?? req.subject,
        lesson: req.lessonSummary || req.sourceMaterial,
        // Known only when the lesson came from the class guide.
        code: req.guided ? /\S/.test(req.guided.code) : undefined,
        putRight: req.putRight,
      });

    case "lesson-review":
      return lessonReviewPrompt({
        topic: req.topic,
        grade: req.gradeLevel ?? "Basic 1–SS3",
        subject: req.courseName ?? req.subject,
        plan: req.syllabusReference,
        news: req.news?.map((story) => `"${story.title}" (${story.source}). ${story.about}`).join("\n"),
        learnt: req.learnt,
        guided: !!req.guided,
        lesson: String(req.draft ?? ""),
      });

    case "lesson": {
      const context = [
        req.programName ? `Programme: "${req.programName}"` : "",
        req.syllabusReference?.trim()
          ? `THE CLASS PLAN FOR THIS WEEK. Teach this and nothing else:\n${req.syllabusReference.trim()}`
          : "",
        req.planWeekObjectives?.trim() ? `What learners must be able to do:\n${req.planWeekObjectives.trim()}` : "",
        req.planWeekActivities?.trim() ? `Class work in the plan:\n${req.planWeekActivities.trim()}` : "",
        req.siblingLessons?.length
          ? `Other lessons in this course, for you to lead from or to, not to teach again: ${req.siblingLessons.slice(0, 10).join(", ")}`
          : "",
        req.priorLessonTitlesThisRun?.length
          ? `Just written for this class, so choose a different person and place: ${req.priorLessonTitlesThisRun.slice(0, 24).join(" | ")}`
          : "",
        req.sourceMaterial?.trim()
          ? `THE TEACHER'S OWN MATERIAL. Stay with its scope, examples and words:\n"""\n${req.sourceMaterial.slice(0, 8000)}\n"""`
          : "",
        meetingContinuityInstruction({
          week: req.weekNumber ?? 0,
          session: req.classMeeting,
          meetingsThisWeek: req.meetingsThisWeek,
          alreadyTaughtThisWeek: req.alreadyTaughtThisWeek,
        }),
      ].filter(Boolean).join("\n\n");
      const mode = req.lessonMode ?? "academic";
      return lessonWritingPrompt({
        topic: req.topic,
        grade: req.gradeLevel ?? "Basic 1–SS3",
        subject: req.courseName ?? req.subject,
        minutes: req.durationMinutes ?? 60,
        mode,
        lessonType: req.contentType ?? (mode === "project" ? "hands-on" : mode === "interactive" ? "interactive" : "workshop"),
        context,
        week: req.weekNumber,
        meeting: req.classMeeting,
        guided: req.guided,
        memory: req.classMemory,
        news: req.news,
        learnt: req.learnt,
        draft: req.draft,
        putRight: req.putRight,
      });
    }

    case "assignment": {
      if (isProject(req)) return projectPrompt(req);
      const syllabusAnchorBlock = req.syllabusReference?.trim()
        ? `\nSYLLABUS / PLAN ANCHOR (shape tasks around this — unique to this week):\n${req.syllabusReference.trim()}`
        : "";
      const planWeekBlock = [
        req.planWeekObjectives?.trim()
          ? `Term plan objectives:\n${req.planWeekObjectives.trim()}`
          : "",
        req.planWeekActivities?.trim()
          ? `Term plan activities:\n${req.planWeekActivities.trim()}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      const planWeekSection = planWeekBlock ? `\n${planWeekBlock}\n` : "";
      const dedupAssign = req.priorAssignmentTitlesThisRun?.length
        ? `\nAssignments already generated in this batch (must differ in task design and question stems):\n${req.priorAssignmentTitlesThisRun
            .slice(0, 20)
            .join(" | ")}\n`
        : "";
      const meetingContinuityBlock = meetingContinuityInstruction({
        week: req.weekNumber ?? 0,
        session: req.classMeeting,
        meetingsThisWeek: req.meetingsThisWeek,
        alreadyTaughtThisWeek: req.alreadyTaughtThisWeek,
      });
      const targetQCount = Math.max(4, Math.min(25, Number(req.questionCount) || 6));
      const mixDirective = req.questionMix === 'mcq_only'
        ? `Generate ONLY high-quality multiple_choice questions (4 parallel options each).`
        : req.questionMix === 'theory_only'
          ? `Generate ONLY applied essay / short_answer / practical questions with clear marking_guide rubrics.`
          : req.questionMix === 'coding_logic'
            ? `Prioritize coding_blocks, block_sequence, code-tracing multiple_choice, and practical coding essay challenges.`
            : `Mix objective (multiple_choice / true_false) and applied subjective (essay / fill_blank / coding_blocks) questions naturally.`;
      const difficultyDirective = req.difficulty
        ? `Difficulty tier: ${req.difficulty.toUpperCase()} — calibrate vocabulary, code complexity, and reasoning depth accordingly.`
        : `Calibrate difficulty smoothly from foundational recall to applied problem-solving.`;

      return `Generate a rigorous, classroom-ready assignment for Rillcod Technologies students.
Topic: "${req.topic}"
Grade level: ${req.gradeLevel ?? "Basic 1–SS3"}
Subject: ${req.subject ?? req.courseName ?? "Coding & Technology"}
${req.programName ? `Programme: "${req.programName}"` : ""}
${
  req.courseName
    ? `Course: "${req.courseName}" — all questions and scenarios MUST relate to this course`
    : ""
}${sourceBlock}
Assignment type hint: ${req.assignmentType ?? "auto-detect"}
Target Question Count: EXACTLY ${targetQCount} distinct questions
Question Mix: ${mixDirective}
${difficultyDirective}
Max Points: 100
${syllabusAnchorBlock}${planWeekSection}${dedupAssign}${
        meetingContinuityBlock
          ? `\nCLASS MEETING CONTINUITY:\n${meetingContinuityBlock}\n`
          : ""
      }${
        req.projectFrame
          ? `
HOUSE FRAME — the shape every Rillcod practical project takes. Follow it, do not repeat it.
The frame is written once for hundreds of weeks, so it deliberately says nothing about THIS
week. That part is your job: name the actual tool and the actual concept from the topic and
syllabus above, and pitch every sentence at ${req.gradeLevel ?? "the stated grade"} — a Basic 1
pupil and an SS 3 student must not receive the same wording.

"${req.projectFrame}"
${req.projectFrameMinutes ? `Run time: about ${req.projectFrameMinutes} minutes.` : ""}${
              req.projectFrameDifficulty
                ? ` Difficulty: ${req.projectFrameDifficulty} of 10.`
                : ""
            }
`
          : ""
      }

Return a JSON object with this exact shape:
{
  "title": "string — clear assignment title",
  "description": "string — brief overview",
  "instructions": "string — detailed step-by-step instructions for the student",
  "assignment_type": "string — one of: homework, project, quiz, coding, exam, presentation",
  "metadata": {
    "deliverables": ["string — only for project type, e.g. 'A working Python script', 'Screenshot of output', 'Written explanation'"],
    "rubric": [
      { "criterion": "string — e.g. 'Code Functionality'", "description": "string — what earns full marks", "maxPoints": 25 }
    ]
  },
  "questions": [
    {
      "question_text": "string",
      "question_type": "string — one of: multiple_choice, true_false, fill_blank, essay, coding_blocks, block_sequence",
      "options": ["string — 4 distinct plausible options for multiple_choice, or ['True','False'] for true_false"],
      "correct_answer": "string — MUST match one of options[] verbatim for multiple_choice (NEVER a bare letter 'A')",
      "explanation": "string — concise 1-2 sentence explanation or marking guide",
      "points": 10,
      "metadata": {
        "cognitive_level": "recall|understand|apply|analyze|evaluate",
        "logic_sentence": "string — only for coding_blocks, e.g. 'When [BLANK] clicked, move [BLANK] steps'",
        "logic_blocks": ["string — only for coding_blocks, all available block options"],
        "blocks": ["string — only for block_sequence: ALL available blocks including distractors"],
        "correct_sequence": ["string — only for block_sequence: correct order of blocks"]
      }
    }
  ]
}

STRICT ACADEMIC QUALITY RULES:
- Generate EXACTLY ${targetQCount} unique, non-overlapping questions covering distinct concepts (zero duplicate or reworded stems).
- Balance Bloom's Taxonomy: ~35% Recall/Understand, ~40% Apply/Trace/Analyze, ~25% Debug/Scenario/Evaluate.
- For multiple_choice: write 4 plausible, parallel-length options with NO letter prefixes ("A.", "B."). NEVER use giveaway options like "All of the above" or "None of the above". correct_answer MUST equal the exact winning option string verbatim.
- Include a clear, helpful "explanation" (or marking criteria for essay) on EVERY question.
- For 'coding_blocks': correct_answer = comma-separated blocks for [BLANK] slots in order. logic_sentence uses [BLANK] for each gap.
- For 'block_sequence': correct_answer = comma-separated correct sequence. blocks[] includes the correct ones PLUS 1-2 distractor blocks mixed in.
- For 'project': include deliverables[] with 3-5 concrete items, and rubric[] with 3-4 criteria summing to ~100 pts.
- For visual/Scratch/block coding topics (grade Basic 1-JSS1): include at least 1 block_sequence question when mix allows.
- For programming topics (JSS2-SS3): include at least 1 coding_blocks or code-tracing question when mix allows.
- metadata.deliverables and metadata.rubric should be null/omitted for non-project assignments.
- Write the instructions as a short numbered list.
- Include clear, well-commented sample code or template scripts inside standard language code fences (e.g. \`\`\`python, \`\`\`javascript, \`\`\`sql, \`\`\`bash, \`\`\`html, \`\`\`cpp) supporting all coding, database, and scripting topics.
- Every question is about the build and the people in the lesson, or the same idea in a new place. An explanation says why the right answer is right.`;
    }

    case "cbt": {
      const plan = getCbtGenerationPlan(req);
      const mcqCount = plan.mcqCount;
      const openCount = plan.openCount;
      const totalQ = plan.totalQ;
      const difficultyMode = (req.difficulty || "medium").toLowerCase();

      const difficultyBlueprint =
        difficultyMode === "easy"
          ? `DIFFICULTY MODE: EASY (Foundation-First)
- Target cognitive spread: ~70% foundation (clear recall, core definitions, direct recognition), ~25% guided application (simple 1-step examples), ~5% light reasoning.
- Keep language clear, direct, and encouraging. Distractors should be clearly distinct from the right answer without trick wording.`
          : difficultyMode === "hard"
            ? `DIFFICULTY MODE: HARD (Mastery / Challenge)
- Target cognitive spread: ~15% foundation, ~40% multi-step application/code tracing/debugging, ~45% higher-order reasoning (edge cases, root-cause diagnosis, design trade-offs, synthesis).
- Avoid trivial definition recall. Write high-discrimination, plausible distractors that catch common student misconceptions.`
            : difficultyMode === "mixed"
              ? `DIFFICULTY MODE: MIXED (Progressive Ramp — Easy → Medium → Hard)
- Order questions progressively within each section: start with accessible foundation items (~30%), ramp into applied scenarios (~40%), and finish with challenging reasoning/analysis items (~30%).`
              : `DIFFICULTY MODE: MEDIUM (Standard Examination)
- Target cognitive spread: ~35% foundation (core concepts & distinctions), ~45% application (practical scenarios, worked usage, output tracing), ~20% reasoning (debugging, comparison, justification).`;

      const mcqInstruction =
        mcqCount > 0
          ? `SECTION A — Objective (Questions 1 to ${mcqCount}): Generate EXACTLY ${mcqCount} clean multiple-choice questions ("question_type": "multiple_choice"). Each MUST test ONE clear concept with an "options" array of 4 distinct, parallel-length choices and a single unambiguous "correct_answer". Do NOT muddle multiple unrelated concepts into one stem. Use ${plan.objectivePoints} points each.`
          : "";
      const theoryInstruction =
        openCount > 0
          ? `SECTION B — Theory & Structured Practical (Questions ${mcqCount + 1} to ${totalQ}): Generate EXACTLY ${openCount} structured open-ended questions ("question_type": "essay", with NO options array). Structure each theory prompt cleanly with clear sub-tasks (e.g., "(a) Explain..." and "(b) Apply/Demonstrate/Debug...") plus a concrete point-by-point "marking_guide" and complete Model Answer. Do NOT randomly mix trivial 1-word fill-in-the-blanks into Section B. Use ${plan.theoryPoints} points each.`
          : "";

      const premadeAlignBlock =
        req.cbtMode === "align_premade" || req.premadeQuestionsText?.trim()
          ? `\nPREMADE QUESTIONS TO EXTRACT, REFINE & ALIGN TO BLUEPRINT:\nThe teacher has provided premade questions below (from uploaded file(s) or pasted draft). CRITICAL RULES FOR PASTED QUESTIONS:\n1. PRESERVE EVERY QUESTION'S TYPE & SECTION INTELLIGENTLY: Keep every Objective/MCQ question (A-D/a-d/options) as "multiple_choice" (or "true_false") with its options intact; NEVER convert Objective MCQs into Theory/Essay. Keep Theory, Essay, and Coding/Practical prompts (including ones with sub-parts (a)/(b)/(c) or code writing/debugging tasks) as "essay" (with NO options) or "coding_blocks" (for block-assembly code questions), and Short Answer/Fill-in-Blank as "fill_blank" (with NO options). NEVER convert Theory, Essay, or Coding sub-parts into MCQ options.\n2. REFINE & SOLVE COMPLETELY: Clean up formatting/grammar if needed, solve every Objective question so "correct_answer" matches the exact winning option text (without A)/B) prefix), AND generate a clear "marking_guide" (point-by-point scoring rubric, e.g. 'Award 2 marks for..., 3 marks for...') + model answer/solution code for EVERY Theory/Essay/Coding/Subjective question (and rationale for Objective questions).\n3. ALIGN TO COURSE/BLUEPRINT: Tag each question's cognitive_level (foundation/application/reasoning) and curriculum_tag. ${
              req.cbtMode === "align_premade"
                ? "Do NOT invent extra filler questions or drop any of the teacher's pasted questions — return EVERY question provided below:"
                : `Generate extra aligned questions ONLY if needed to reach ${totalQ} total questions:`
            }\n"""\n${(
              req.premadeQuestionsText ||
              req.sourceMaterial ||
              ""
            ).slice(0, 24000)}\n"""\n`
          : "";

      const existingExclusionBlock =
        req.cbtMode !== "align_premade" && Array.isArray(req.existingQuestions) && req.existingQuestions.length > 0
          ? `\nDO NOT REPEAT OR PARAPHRASE ANY EXISTING QUESTIONS ALREADY ON THIS PAPER:\n${req.existingQuestions
              .filter(Boolean)
              .slice(0, 60)
              .map((q, i) => `${i + 1}. ${String(q).replace(/\s+/g, " ").slice(0, 140)}`)
              .join("\n")}\nEvery newly generated question MUST test a DIFFERENT concept, angle, or example.\n`
          : "";

      return `Generate a Computer Based Test (CBT) and Assessment Blueprint for Rillcod Technologies.
Topic: "${req.topic}"
Grade level: ${req.gradeLevel ?? "Basic 1–SS3"}
Subject: ${req.subject ?? req.courseName ?? "Coding & Technology"}
Exam type: ${
        plan.examType === "evaluation" ? "Evaluation/Test" : "Main Examination"
      }
${req.programName ? `Programme: "${req.programName}"` : ""}
${
  req.courseName
    ? `Course: "${req.courseName}" — all questions MUST be framed within this course's scope and context`
    : ""
}
${
  req.className
    ? `Class/Cohort: "${req.className}" — pitch difficulty and scenarios to this class.`
    : ""
}
${
  req.sourceName ? `Attached teacher material (.txt / .pdf / curriculum): "${req.sourceName}"` : ""
}${sourceBlock}${premadeAlignBlock}${existingExclusionBlock}
Total questions required: EXACTLY ${totalQ}. You MUST generate all ${totalQ} — do not stop early.
Realistic boundary: ${plan.boundaryNote}
Duration to return: ${plan.durationMinutes} minutes. Passing score to return: ${
        plan.passingScore
      }.

${mcqInstruction}
${theoryInstruction}

${difficultyBlueprint}

CHIEF-EXAMINER UNIQUENESS, INTELLIGENCE & STRUCTURE RULES:
- Stay strictly inside the selected programme/course/source scope. Never introduce unrelated technologies or off-topic filler.
- ZERO REPETITION & UNIQUE ANGLES (CRITICAL): Every single question MUST test a DIFFERENT subtopic, concept, rule, or scenario (reflected in a distinct "metadata.curriculum_tag"). NEVER repeat the same concept in two questions and NEVER use lazy repetitive stem templates ("What is X?", "Which of the following is true about..."). Vary stems across: conceptual distinction, output/result prediction, error/bug diagnosis, real-world application, comparison, and "why/how" analysis.
- ANTI-COPY RULE (CRITICAL): NEVER copy raw paragraphs, slide titles, headings, or bullet lists verbatim from the source document as question stems. Transform the facts, definitions, formulas, processes, and code into crisp, original, self-contained examination questions.
- If source material (.txt, .pdf, .pptx, .docx, or curriculum weeks) is provided, cover distinct concepts distributed evenly across the ENTIRE document (beginning, middle, and end — not just page 1).
- STRICT ANSWER ACCURACY & SELF-VERIFICATION (CRITICAL):
  1. Solve and double-check EVERY question step-by-step before choosing "correct_answer". For math, logic, or code-tracing questions, mentally execute every line to guarantee 100% factual accuracy.
  2. For EVERY MCQ: provide EXACTLY 4 distinct, plausible, parallel-length options (NO "A."/"B." prefixes, NO "All of the above" / "None of the above"). Ensure ONLY ONE option is unambiguously true, and copy that exact winning option text verbatim into "correct_answer".
  3. Write a crisp, authoritative "explanation" AND "marking_guide" for EVERY question: for MCQs explain clearly WHY the correct option is true (and why the main distractor is false); for Theory/Essay/Coding write a complete Model Answer + point-by-point marking rubric (e.g. "Award 2 marks for..., 3 marks for...").
- If premade questions are provided (even if they have NO answers or NO marking guides), solve every objective question accurately and write a thorough point-by-point marking guide + model solution for every theory/essay/coding question.
- Use realistic classroom or real-world scenarios only when they sharpen understanding; avoid fluffy filler stories.
- For coding/web/database topics, include short code snippets in triple-backtick fences with the language (4-12 lines, clean and printable).
- For theory questions, require structured explain/apply/debug/compare tasks with clear parts (a)/(b), never vague "discuss everything" prompts.
- Do not ask students to use tools, internet, phones, or unavailable hardware during the CBT.

Return a JSON object with this exact shape:
{
  "title": "string — exam title",
  "description": "string — brief exam description",
  "duration_minutes": ${plan.durationMinutes},
  "passing_score": ${plan.passingScore},
  "questions": [
    {
      "question_text": "string — for code-based questions wrap the code snippet in triple backtick fences with the language, e.g. \`\`\`python\\nprint('hello')\\n\`\`\`",
      "question_type": "string — one of: multiple_choice, true_false, fill_blank, essay, coding_blocks",
      "options": ["string — ONLY for MCQ/true_false; omit or use [] for open-ended"],
      "correct_answer": "string — for MCQ/true_false MUST be the exact text of the winning option; for open-ended provide the model answer & marking scheme",
      "marking_guide": "string — point-by-point marking rubric (e.g. 'Award 3 marks for..., 2 marks for...') or explanation of the correct option",
      "points": 5,
      "explanation": "string — brief explanation or marking guide",
      "metadata": {
        "section": "objective | subjective | practical",
        "cognitive_level": "foundation | application | reasoning",
        "curriculum_tag": "string — specific subtopic or week from the source material",
        "marking_guide": "string — point-by-point marking guide",
        "logic_sentence": "string — only for coding_blocks",
        "logic_blocks": ["string"]
      }
    }
  ]
}

CRITICAL:
- questions array MUST contain exactly ${totalQ} items total.
${
  mcqCount > 0
    ? `- First ${mcqCount} questions MUST be objective (MCQ/true_false) with options arrays.`
    : ""
}
${
  openCount > 0
    ? `- Last ${openCount} questions MUST be open-ended (essay/fill_blank/coding_blocks) with no options.`
    : ""
}
- Keep boundaries realistic: do not exceed ${
        plan.maxQuestions
      } questions, do not return a duration outside ${
        plan.examType === "evaluation" ? "20-45" : "45-120"
      } minutes.
- Cover the topic across foundation, application, and reasoning levels.
- For technical/coding topics, include code snippets in triple-backtick fences where relevant.`;
    }

    case "lesson-plan":
      return `Generate a HIGH-ACTION, BENEFICIAL lesson plan for a Rillcod Technologies instructor.
      Topic: "${req.topic}"
      Grade level: ${req.gradeLevel ?? "Basic 1–SS3"}
      ${req.programName ? `Programme: "${req.programName}"` : ""}
      ${req.courseName ? `Course: "${req.courseName}"` : ""}

      This plan is for the TEACHER/PARENT. It should contain a "Secret Blueprint" on how to teach this topic effectively.
      ${
        req.courseName
          ? `All activities, examples, and teaching strategies MUST align with the "${req.courseName}" course scope.`
          : ""
      }
      
      Return a JSON object with this exact shape:
      {
        "plan_data": {
          "course_title": "string",
          "description": "string — teacher's overview",
          "teaching_strategy": "string — Specific 'Secret Sauce' on how to engage the kids",
          "weeks": [
            {
              "week": 1,
              "theme": "string — focus",
              "topics": ["string"],
              "teacher_instructions": ["Actionable step 1", "Actionable step 2"],
              "activities": ["string"]
            }
          ],
          "assessment_strategy": "string — how to check if they learned it",
          "materials": ["list of items needed"]
        }
      }`;

    case "library-content":
      return `Generate metadata for a piece of educational content for the Rillcod Technologies content library.
Topic: "${req.topic}"
Content type: ${
        req.contentType ?? req.currentContent?.contentType ?? "document"
      }
Grade level: ${req.gradeLevel ?? "JSS1–SS3"}
Subject: ${req.subject ?? "Technology"}

Return a JSON object with this exact shape:
{
  "title": "string — clear descriptive content title",
  "description": "string — 2-3 sentences describing the content and how to use it",
  "category": "string — one of: Coding, Robotics, AI & ML, Digital Entrepreneurship, STEM Projects, Assessments, Reference Materials",
  "tags": ["string"],
  "subject": "string",
  "grade_level": "string — Nigerian grade range e.g. Basic 4–JSS2",
  "license_type": "string — e.g. CC BY 4.0 or Rillcod Technologies Proprietary",
  "attribution": "string"
}`;
    case "newsletter":
      if (typeof req.currentContent === "string" && req.currentContent.trim()) {
        return `Correct the spelling, grammar and punctuation of this school newsletter. Use British English.
Keep the writer's own words, meaning, order, facts, names, dates and numbers. Change only what is wrong. Add nothing.
Keep every "## ", "- ", "1. ", "**", link and [square bracket] exactly where it is.

TITLE: ${req.topic}

NEWSLETTER:
${req.currentContent}

Return a JSON object: { "title": "the corrected title", "content": "the corrected newsletter" }
`;
      }
      if (req.audience === "website") {
        return `Write an article for the public website of Rillcod Technologies, which teaches coding, AI and robotics in Nigerian schools.
What it is about: "${req.topic}"
Who will read it: a parent or a school owner in Nigeria who searched for this on Google and may never have heard of us.

HOW TO WRITE IT:
1. Answer the reader's question in the first two sentences. Then explain it with everyday examples from Nigerian homes and schools.
2. Use British English, short sentences and everyday words. Explain any computer word the first time you use it.
3. Give help the reader can use today, even if they never join us. Mention Rillcod only near the end, in one short paragraph that invites them to write to us. What is true of us: we teach coding, AI and robotics from Basic 1 to SS 3, inside partner schools. Say nothing else about what we do.
4. Use only facts given above and things that are widely known to be true. Never invent numbers, studies, quotes, prices, dates, awards, or schools. Do not make up a child or a parent with a name: write "a child in Primary 4" or "a parent". Where a fact is needed, leave a gap in square brackets.
5. Never say we are accredited, certified by anybody, the best or guaranteed, and never promise robot kits or equipment. Leave equipment out, unless the article is about what a school must buy. Then say exactly this: "${EQUIPMENT.short}"
6. Do not use hollow phrases such as "in today's fast-paced world", "embark on a journey" or "unlock potential".
7. Write at least 500 words and at most 800. Give each section two or three full paragraphs, with a real example or a step the reader can follow.

LAYOUT:
- "## " before each section heading. Use three to five sections, each named in plain words.
- "- " before each item in a list. "**" only around a few words that matter.
- One empty line between paragraphs. No other symbols, no code, no greeting and no signature.

Return a JSON object with this exact shape:
{
  "title": "string: what the reader would type into Google, under 70 letters. Keep the question mark if it is a question. No # or *",
  "content": "string: the article",
  "summary": "string: one sentence that says what the reader will learn"
}
`;
      }
      return `Write a school newsletter for Rillcod Technologies, which teaches coding and technology in Nigerian schools.
What it is about: "${req.topic}"
Who will read it: ${req.audience ?? "parents, students, teachers and schools"}
Tone: ${req.tone ?? "warm and professional"}

HOW TO WRITE IT:
1. Write the way a caring school director writes to families: clear, warm and direct. Use British English and everyday words.
2. Say the main point in the first two sentences. Then give the details the reader needs, and end with what to do next.
3. Use only facts given above. Never invent dates, times, prices, places, names, awards or numbers. Where one is needed, leave a gap in square brackets, such as [event date].
4. Do not use hollow phrases such as "visionary", "empowering tomorrow's innovators", "in today's fast-paced world", "embark on a journey" or "we are thrilled".
5. Keep it between 150 and 350 words, so it fits one page and is easy to read on a phone.

LAYOUT:
- "## " before a section heading, only when there is more than one section.
- "- " before each item in a list. "**" around a date or place that must not be missed.
- One empty line between paragraphs. No other symbols, no code, no signature (it is added later).

Return a JSON object with this exact shape:
{
  "title": "string: a short, plain title that says what it is about, with no symbols",
  "content": "string: the newsletter",
  "summary": "string: one sentence for a notification"
}
`;

    case "daily-missions": {
      return `You are a smart learning coach for Rillcod Technologies. Generate 3 highly personalized daily missions for a student.

Student Profile:
- Name: ${req.studentName ?? "Student"}
${req.gender ? `- Gender: ${req.gender}` : ""}
- XP Total: ${req.xp ?? 0}
- Current Streak: ${req.streak ?? 0} days
- Lessons Completed: ${req.lessonsDone ?? 0}
- Average Score: ${req.avgScore ?? 0}%
- Current Program: ${req.program ?? "STEM Curriculum"}
- Next Lesson: ${req.nextLesson ?? "Not started"}

Generate 3 missions that are:
1. Specific and actionable (not generic)
2. Appropriately challenging for their level
3. Rewarding with clear XP values
4. Encouraging and motivating in tone
5. ${
        req.gender === "male"
          ? "Use he/him/his pronouns when referring to the student"
          : req.gender === "female"
          ? "Use she/her pronouns when referring to the student"
          : `Refer to the student by name (${
              req.studentName ?? "the student"
            }) — avoid gendered pronouns`
      }

Return a JSON object with this exact shape:
{
  "missions": [
    {
      "id": "string — unique id like 'lesson-today'",
      "label": "string — short action title (max 40 chars)",
      "desc": "string — 1-sentence motivational description personalized to their stats",
      "xp": number — XP reward (10, 25, or 50),
      "emoji": "string — single relevant emoji",
      "href": "string — one of: /dashboard/lessons/{id}, /dashboard/assignments, /dashboard/cbt, /dashboard/leaderboard, /dashboard/learning",
      "type": "string — one of: lesson, assignment, quiz, streak, challenge"
    }
  ],
  "motivational_quote": "string — 1 short personalized quote in the voice of a Nigerian tech mentor. Max 20 words."
}`;
    }

    case "lesson-hook": {
      const hookContext = [
        req.programName ? `Programme: "${req.programName}"` : "",
        req.courseName ? `Course: "${req.courseName}"` : "",
      ]
        .filter(Boolean)
        .join(" | ");
      return `You are the Great Learning Explorer for Rillcod Technologies. Generate an EXCITING, addictive opening hook for a lesson.

Topic: "${req.topic}"
Grade Level: ${req.gradeLevel ?? "JSS1–SS3"}
${hookContext ? `Curriculum Context: ${hookContext}` : ""}

The hook should:
- Open with a surprising real-world fact or story about "${req.topic}"
- Create immediate curiosity and excitement
- Be 2-3 short paragraphs maximum
${
  req.courseName
    ? `- Show how this topic is a key building block in "${req.courseName}"`
    : ""
}
- End with a challenge question to the student

Return a JSON object:
{
  "hook": "string — the exciting lesson opening hook in markdown format",
  "hook_title": "string — catchy hook title (max 8 words)",
  "real_world_example": "string — one specific Nigerian or African real-world use case of this topic",
  "challenge_question": "string — an intriguing question to engage the student before the lesson starts"
}`;
    }

    case "code-generation": {
      let langLabel = req.subject ?? req.topic ?? "programming";
      if (langLabel === "robotics")
        langLabel = "Python (for Robotics Simulation)";

      return `You are an expert ${langLabel} assistant for Rillcod Technologies. 
Generate a high-quality, clean, and well-commented code snippet for the following request:
Task: "${req.topic}"
Language Target: ${langLabel}

Return a JSON object with this exact shape:
{
  "code": "string — The complete source code"
}

Requirements:
- Provide ONLY code that is directly runnable or easily integrated.
- Include thorough comments to explain the logic to a student.
- Follow industry standards and premium coding patterns.`;
    }

    case "curriculum": {
      const courseName = req.course_name ?? req.courseName ?? req.topic;
      const gradeLevel = req.grade_level ?? req.gradeLevel ?? "JSS1";
      const subjectArea = req.subject_area ?? req.subject ?? "STEM / Coding";
      const termCount = req.term_count ?? 3;
      const weeksPerTerm = req.weeks_per_term ?? 8;

      // Standard assessment schedule — fixed for all schools
      const assessWeek1 = 3;
      const assessWeek2 = 6;
      const examWeek = 8;

      return `You are an expert curriculum designer for Rillcod Technologies — a STEM/Coding innovation academy serving Nigerian partner schools (KG to SS3).

Your task: Design a COMPLETE, INNOVATIVE, and READY-TO-TEACH school curriculum for the following course.

Course: "${courseName}"
Grade Level: ${gradeLevel}
Subject Area: ${subjectArea}
Academic Terms: ${termCount}
Weeks Per Term: ${weeksPerTerm}
Target: Nigerian secondary/primary school students (school-partner programme)
${req.notes ? `Special Notes: ${req.notes}` : ""}

━━━ MANDATORY ASSESSMENT SCHEDULE (NEVER DEVIATE) ━━━
Every term follows this EXACT weekly structure (adapt proportionally if weeks_per_term > 8):
- Week 1: Lesson (foundations)
- Week 2: Lesson (core concepts)
- Week 3: FIRST ASSESSMENT — covers weeks 1–2 (type: "assessment")
- Week 4: Lesson (new application)
- Week 5: Lesson (advanced/project work)
- Week 6: SECOND ASSESSMENT — covers weeks 4–5 (type: "assessment")
- Week 7: Lesson (revision + consolidation)
- Week 8: END-OF-TERM EXAMINATION — covers all weeks 1–7 (type: "examination")`;
    }

    case "programme-curriculum": {
      // A holiday programme or short course runs once, straight through. The
      // school `curriculum` type above hard-codes three terms with assessments
      // fixed at weeks 3, 6 and 8 — a shape that means nothing here, and the
      // reason a special programme could never have its curriculum generated
      // without being bent onto the school spine.
      //
      // Grounded in the published programme page rather than invented from a
      // course title, so what is taught cannot drift from what was advertised.
      // Each track/module only covers its own window (e.g. Generative Art =
      // Weeks 1–2), never the whole cohort calendar.
      const weeks = Number(req.weeks_per_term ?? req.week_count ?? 7);
      const topics = Array.isArray(req.topics) ? req.topics : [];
      const spine = Array.isArray(req.programme_weeks) ? req.programme_weeks : [];
      const weekNumbers = Array.isArray(req.week_numbers) && req.week_numbers.length
        ? req.week_numbers.map(Number).filter((n) => Number.isFinite(n) && n > 0)
        : Array.from({ length: weeks }, (_, i) => i + 1);
      const sessionsPerWeek = Math.max(
        1,
        Math.min(7, Math.floor(Number(req.sessions_per_week) || 1)),
      );
      const shortModule = weekNumbers.length <= 3;
      const numberingLine = weekNumbers.join(", ");
      const multiSession = sessionsPerWeek > 1;

      return `You are designing a ready-to-teach curriculum for Rillcod Technologies.

This is a DURATION PROGRAMME MODULE — one track inside a holiday programme or
short course. Generate ONLY this track's teaching weeks. Do NOT invent content
from other modules (no Python, web apps, games, or graduation filler unless
those topics are listed below for THIS track).

Programme: "${req.programme_title ?? req.topic}"
Track / Course: "${req.course_name ?? req.courseName ?? req.topic}"
${req.track_week_label ? `Module window on the published page: ${req.track_week_label}` : ""}
Learners: ${req.ages_label ?? req.gradeLevel ?? "mixed ages"}
Duration: ${req.duration_label ?? `${weeks} weeks`}
Sessions per calendar week: ${sessionsPerWeek}
${req.hero_blurb ? `Programme promise: ${req.hero_blurb}` : ""}
${req.track_desc ? `Track promise: ${req.track_desc}` : ""}

━━━ THE ADVERTISED TOPICS — COVER ALL OF THEM ━━━
These were published to parents on the programme page for THIS track only.
Every one must appear. Do not add topics from other tracks.
${topics.map((t: unknown, i: number) => `${i + 1}. ${String(t)}`).join("\n") || "(none listed — stay inside the week spine below)"}

${spine.length ? `━━━ THIS MODULE'S PUBLISHED WEEK SPINE ━━━\n${spine
        .map((w: any) => `${w.num ?? ""}: ${w.title ?? ""}${w.desc ? ` — ${w.desc}` : ""}`)
        .join("\n")}` : ""}

━━━ SHAPE ━━━
- Exactly ${weekNumbers.length} calendar weeks, numbered ${numberingLine} (programme calendar numbers).
${multiSession
  ? `- Each calendar week has exactly ${sessionsPerWeek} class sessions (session 1..${sessionsPerWeek}).
- Put a nested "sessions" array on every week object — one entry per class meeting.
- Spread the advertised topics across sessions in order; each session is its own teachable unit.`
  : `- One teachable unit per calendar week (session 1 implied).`}
- Put the advertised topics in the order given; expand them across THESE weeks
  only — do not stretch the module across the rest of the cohort.
- Stay inside THIS track's promise and topics only; never pad with unrelated
  modules from the rest of the cohort.
${shortModule
  ? `- Short module: the final week's last session is a project showcase (type: "project"); earlier sessions are lessons.`
  : `- A project-based checkpoint every third week (type: "project" on that week's last session).
- The final week's last session is a showcase of the learner's own work (type: "project"), never an examination.`}
- Practical and screen-based throughout; these learners chose this programme.

━━━ RETURN EXACTLY THIS SHAPE ━━━
One term object holding every week, because the module is one continuous run.
{
  "course_title": "string",
  "description": "string — what a parent would read",
  "overview": "string — what the learner will be able to do by the end",
  "learning_outcomes": ["string"],
  "materials_required": ["string"],
  "recommended_tools": ["string"],
  "assessment_strategy": "string — how progress is judged without an exam",
  "terms": [
    {
      "term": 1,
      "title": "string — this module run, not a school term",
      "weeks": [
        {
          "week": ${weekNumbers[0] ?? 1},
          "type": "lesson" | "project",
          "topic": "string — week theme",
${multiSession
  ? `          "sessions": [
            {
              "session": 1,
              "type": "lesson" | "project",
              "topic": "string — this class meeting",
              "subtopics": ["string"],
              "objectives": "string",
              "activities": "string",
              "notes": "string — what the teacher should know before the session"
            }
          ]`
  : `          "subtopics": ["string"],
          "objectives": "string",
          "activities": "string",
          "notes": "string — what the teacher should know before the session"`}
        }
      ]
    }
  ]
}`;
    }

    case "slides": {
      const count = Math.min(8, Math.max(5, Number(req.slideCount) || 7));
      return `Create a teacher-ready ${count}-slide learning deck for Rillcod Technologies.

Topic: "${req.topic}"
Class: ${req.className ?? req.gradeLevel ?? "Basic 1 to SS3"}
Course: ${req.courseName ?? req.subject ?? "STEM & Technology"}
${
  req.planWeekObjectives?.trim()
    ? `Official week objectives:\n${req.planWeekObjectives.trim()}`
    : ""
}
${
  req.planWeekActivities?.trim()
    ? `Official week activities:\n${req.planWeekActivities.trim()}`
    : ""
}
${
  req.syllabusReference?.trim()
    ? `Syllabus anchor:\n${req.syllabusReference.trim()}`
    : ""
}
${
  req.lessonSummary?.trim()
    ? `Generated lesson context:\n${req.lessonSummary.slice(0, 7000)}`
    : ""
}

Design the deck as one coherent classroom story:
1. The trouble: who needs help, and what is going wrong right now.
2. What we will build, and what it does when it works.
3. The idea, one small part on each slide, each with its example. Code is shown exactly as in the lesson.
4. Your turn: what the class does now, step by step.
5. The twist: a new problem, and a question to guess before running it.
6. The pay-off, the usual mistake, and one question to answer before leaving.

Keep each slide scannable: one short title, zero to five concise bullets, and one optional takeaway. Do not repeat the lesson word-for-word. Do not include URLs, markdown, HTML, speaker instructions, or image placeholders.

Return ONLY this JSON shape:
{
  "slides": [
    {
      "kind": "title" | "concept" | "example" | "activity" | "recap",
      "kicker": "short section label",
      "title": "clear slide title",
      "bullets": ["concise learner-facing point"],
      "takeaway": "optional one-sentence memory anchor"
    }
  ]
}`;
    }

    case "flashcard": {
      const count = req.questionCount ?? 10;
      return `Generate a set of ${count} high-quality educational flashcards for Rillcod Technologies.
Topic: "${req.topic}"
Grade Level: ${req.gradeLevel ?? "JSS1–SS3"}
Subject: ${req.subject ?? req.courseName ?? "Coding & Technology"}
Difficulty: ${req.difficulty ?? "medium"}
${req.sourceMaterial?.trim() ? `Lesson context — stay within this material:\n"""\n${req.sourceMaterial.trim().slice(0, 4000)}\n"""` : ""}

RULES:
1. Generate exactly ${count} cards.
2. "Front" should be a clear, concise question or term (maximum 20 words).
3. "Back" should be a self-contained answer or explanation in 1–3 sentences.
4. Content must be age-appropriate for ${req.gradeLevel ?? "all levels"}.
5. Mix them: what a word means, what a line of code shows, what is wrong here, and when to use it. A card can be understood without the lesson beside it.
6. Use British English and avoid repetition.

Return a JSON object with this exact shape:
{
  "cards": [
    {
      "front": "string — question or term",
      "back": "string — answer or explanation",
      "tags": ["string"],
      "difficulty": "easy" | "medium" | "hard"
    }
  ]
}`;
    }

    case "project": {
      return projectPrompt(req);
    }

    default:
      throw new Error(`Unknown generate type: ${req.type}`);
  }
}

// ── Engine ───────────────────────────────────────────────────────────────────

export const VALID_GENERATE_TYPES: GenerateType[] = [
  "lesson",
  "lesson-notes",
  "lesson-review",
  "lesson-plan",
  "library-content",
  "assignment",
  "project",
  "cbt",
  "report-feedback",
  "cbt-grading",
  "newsletter",
  "code-generation",
  "daily-missions",
  "lesson-hook",
  "custom",
  "curriculum",
  "programme-curriculum",
  "flashcard",
  "slides",
];

/**
 * Safe JSON extraction — handles reasoning `<think>...</think>` blocks,
 * markdown code fences, and trailing commas without corrupting `//` inside code/URLs.
 */
export function safeParseJSON(raw: string): any {
  // 1. Strip reasoning `<think>...</think>` preambles emitted by R1 / Qwen3 / GLM-Z1
  const withoutThink = String(raw ?? "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^<think>[\s\S]*?(?=\{)/i, "")
    .trim();

  // 2. Strip markdown code fences if present
  const stripped = withoutThink
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(stripped);
  } catch {
    // 3. Extract the outermost JSON object `{ ... }`
    const firstBrace = stripped.indexOf("{");
    const lastBrace = stripped.lastIndexOf("}");
    const candidate =
      firstBrace !== -1 && lastBrace > firstBrace
        ? stripped.slice(firstBrace, lastBrace + 1)
        : stripped;

    try {
      // Remove trailing commas before `}` or `]` without stripping `//` inside strings
      const cleaned = candidate.replace(/,\s*([\}\]])/g, "$1").trim();
      return JSON.parse(cleaned);
    } catch (e2) {
      // 4. Truncated `"questions": [ {...}, {...}, ...` rescue — recover all complete question objects
      // instead of throwing away a 90%-finished exam when a free model hits its token ceiling!
      const qKeyIdx = stripped.search(/"questions"\s*:\s*\[/i);
      if (qKeyIdx !== -1) {
        const arrStart = stripped.indexOf("[", qKeyIdx);
        if (arrStart !== -1) {
          const recovered: any[] = [];
          let depth = 0;
          let inStr = false;
          let esc = false;
          let objStart = -1;
          for (let i = arrStart + 1; i < stripped.length; i++) {
            const ch = stripped[i];
            if (inStr) {
              if (esc) { esc = false; continue; }
              if (ch === "\\") { esc = true; continue; }
              if (ch === "\"") inStr = false;
              continue;
            }
            if (ch === "\"") { inStr = true; continue; }
            if (ch === "{") {
              if (depth === 0) objStart = i;
              depth++;
            } else if (ch === "}") {
              depth--;
              if (depth === 0 && objStart !== -1) {
                const slice = stripped.slice(objStart, i + 1).replace(/,\s*([\}\]])/g, "$1");
                try {
                  recovered.push(JSON.parse(slice));
                } catch { /* skip malformed item */ }
                objStart = -1;
              }
            }
          }
          if (recovered.length > 0) {
            return { questions: recovered };
          }
        }
      }
      // A quote mark or a comma out of place is mended, not thrown away with the whole answer.
      // An answer that was cut off is not mended: half a lesson must not pass for a whole one.
      try {
        const mended = stripped.endsWith("}") ? JSON.parse(jsonrepair(candidate)) : null;
        if (mended && typeof mended === "object") return mended;
      } catch {
        console.error("Safe parse failed even after rescue:", e2);
      }
    }
    throw new Error("AI returned malformed data — please refresh and try again");
  }
}

export interface GenerationPlan {
  prompt: string;
  systemPrompt: string;
  modelQueue: string[];
  temperature: number;
  maxTokens: number;
  useJsonFormat: boolean;
}

/**
 * Resolves everything a generation needs before a single token is spent: the
 * prompt, the persona, and the model queue for this task type.
 */
export async function resolveGenerationPlan(
  body: GenerateRequest
): Promise<GenerationPlan> {
  const { type } = body;
  // What goes with a lesson speaks the way the lesson does.
  const prompt = !isProject(body) && ["assignment", "slides", "flashcard"].includes(body.type)
    ? `${buildPrompt(body)}\n\n${HOUSE}`
    : buildPrompt(body);

  // Rich lesson types need more tokens to avoid truncated JSON
  // For CBT scale tokens with question count: ~150 tokens per question minimum
  const cbtPlan = type === "cbt" ? getCbtGenerationPlan(body) : null;
  const cbtTotal =
    cbtPlan?.totalQ ??
    ((body.mcqCount ?? 0) + (body.theoryCount ?? 0) ||
      (body.questionCount ?? 10));
  const cbtTokens =
    type === "cbt" ? Math.max(4096, Math.min(16000, cbtTotal * 300)) : 0;
  const maxTokens =
    type === "lesson"
      ? 4000
      : type === "lesson-plan"
      ? 3500
      : type === "cbt"
      ? cbtTokens
      : type === "assignment"
      ? 3000
      : type === "slides"
      ? 3500
      : 2048;

  // --- AGENTIC HIERARCHICAL TASK ROUTING ---
  // We select the "Expert Persona" based on the task type
  let modelQueue = [...MODELS];
  let adaptiveTemperature = 0.7;
  let adaptiveMaxTokens = maxTokens;

  switch (type) {
    case "lesson-review":
      adaptiveTemperature = 0.2; // Checking, not writing
      adaptiveMaxTokens = 8000;
      break;

    case "lesson":
      // Best models for rich, structured, creative educational content
      modelQueue = [
        "google/gemini-2.5-flash", // Gemini 2.5 Flash via OpenRouter fallback
        "qwen/qwen3-235b-a22b:free", // 235B params, massive reasoning, free
        "deepseek/deepseek-r1:free", // Reasoning model — rich structured content
        "moonshotai/kimi-k2.5", // High intelligence, great for detailed content
        "deepseek/deepseek-chat-v3-5", // Strong writer fallback
        "x-ai/grok-2-1212", // Creative/playful fallback
      ];
      adaptiveTemperature = 0.75;
      adaptiveMaxTokens = 16000;
      break;

    case "lesson-notes":
      modelQueue = [
        "google/gemini-2.5-flash", // Gemini 2.5 Flash via OpenRouter fallback
        "qwen/qwen3-235b-a22b:free", // 235B free — excellent at structured writing
        "moonshotai/kimi-k2.5", // Deep synthesis
        "deepseek/deepseek-chat-v3-5", // Strong writer
        "meta-llama/llama-3.3-70b-instruct", // Solid free fallback
        "google/gemini-2.0-flash-lite-001", // Reliable emergency fallback
        "meta-llama/llama-3.1-8b-instruct:free", // Last resort
      ];
      adaptiveTemperature = 0.6;
      adaptiveMaxTokens = 3500;
      break;

    case "code-generation":
      // DeepSeek V3 is the undisputed king of logic/code
      modelQueue = [
        "deepseek/deepseek-chat-v3-5",
        "deepseek/deepseek-chat",
        "google/gemini-2.0-flash-001",
      ];
      adaptiveTemperature = 0.2; // High precision
      break;

    case "cbt":
    case "cbt-grading":
      // High-precision analytical & reasoning models for question design, answer verification, and marking rubrics
      modelQueue = [
        "google/gemini-2.5-flash",
        "qwen/qwen3-235b-a22b:free",
        "deepseek/deepseek-r1:free",
        "deepseek/deepseek-chat-v3-5",
        "moonshotai/kimi-k2.5",
        "google/gemini-2.0-flash-001",
        "meta-llama/llama-3.3-70b-instruct",
        "google/gemini-2.0-flash-lite-001",
      ];
      adaptiveTemperature = 0.15; // High precision, deterministic answers & rubrics
      adaptiveMaxTokens = 8192; // Support up to 40 questions with marking guides without JSON truncation
      break;

    case "lesson-hook":
      modelQueue = [
        "google/gemini-2.0-flash-001",
        "x-ai/grok-2-1212",
        "meta-llama/llama-3.3-70b-instruct",
      ];
      adaptiveTemperature = 0.92; // High creativity for hooks
      adaptiveMaxTokens = 1024;
      break;

    case "daily-missions":
      modelQueue = [
        "google/gemini-2.0-flash-001",
        "x-ai/grok-2-1212",
        "meta-llama/llama-3.3-70b-instruct",
      ];
      adaptiveTemperature = 0.85;
      adaptiveMaxTokens = 2048;
      break;

    case "assignment":
      modelQueue = [
        "google/gemini-2.0-flash-001",
        "deepseek/deepseek-chat-v3-5",
        "deepseek/deepseek-r1:free", // Free reasoning fallback
        "qwen/qwen3-235b-a22b:free",
        "meta-llama/llama-3.3-70b-instruct",
        "google/gemini-2.0-flash-lite-001",
      ];
      adaptiveTemperature = 0.4; // Balanced — consistent but not rigid
      adaptiveMaxTokens = 2000;
      break;

    case "project":
      modelQueue = [
        "google/gemini-2.0-flash-001",
        "deepseek/deepseek-r1:free", // Reasoning — structured project specs
        "qwen/qwen3-235b-a22b:free",
        "deepseek/deepseek-chat-v3-5",
        "meta-llama/llama-3.3-70b-instruct",
        "google/gemini-2.0-flash-lite-001",
      ];
      adaptiveTemperature = 0.65;
      adaptiveMaxTokens = 3000;
      break;

    case "lesson-plan":
      modelQueue = [
        "qwen/qwen3-235b-a22b:free", // Primary: 235B free, superb at structured plans
        "google/gemini-2.0-flash-001", // Fast reliable second choice
        "moonshotai/kimi-k2.5", // High intelligence fallback
        "meta-llama/llama-3.3-70b-instruct",
      ];
      adaptiveTemperature = 0.5; // Structured and pedagogically sound
      adaptiveMaxTokens = 2000;
      break;

    case "report-feedback":
      modelQueue = [
        "google/gemini-2.0-flash-001", // Fast, sub-second reliable primary
        "deepseek/deepseek-chat-v3-5", // Strong at empathetic prose
        "qwen/qwen3-235b-a22b:free", // 235B free fallback
      ];
      adaptiveTemperature = 0.7;
      adaptiveMaxTokens = 350;
      break;

    case "newsletter":
      modelQueue = [
        "google/gemini-2.5-flash", // Gemini 2.5 Flash via OpenRouter fallback
        "deepseek/deepseek-chat-v3-5", // Strong at professional writing
        "x-ai/grok-2-1212", // Witty, visionary tone
        "qwen/qwen3-235b-a22b:free", // Large context, free fallback
        "meta-llama/llama-3.3-70b-instruct", // Solid fallback
        "meta-llama/llama-3.1-8b-instruct:free", // Emergency free fallback
      ];
      adaptiveTemperature = 0.8;
      adaptiveMaxTokens = 3000;
      break;

    case "curriculum":
    case "programme-curriculum":
      modelQueue = [
        "google/gemini-2.5-flash", // Gemini 2.5 Flash (stable, cheaper)
        "deepseek/deepseek-r1:free", // Free reasoning model
        "qwen/qwen3-235b-a22b:free", // 235B free — thorough but may truncate
        "google/gemini-2.0-flash-001", // 1M ctx fallback
        "meta-llama/llama-3.3-70b-instruct", // Reliable fallback
        "google/gemini-2.0-flash-lite-001", // Emergency fallback
      ];
      adaptiveTemperature = 0.55; // Creative enough for fresh topics, structured enough for JSON
      adaptiveMaxTokens = 16000; // Full lesson plans per week need many tokens
      break;

    case "slides":
      modelQueue = [
        "google/gemini-2.5-flash",
        "google/gemini-2.0-flash-001",
        "deepseek/deepseek-chat-v3-5",
        "meta-llama/llama-3.3-70b-instruct",
      ];
      adaptiveTemperature = 0.55;
      adaptiveMaxTokens = 3500;
      break;

    case "flashcard":
      modelQueue = [
        "google/gemini-2.0-flash-001",
        "deepseek/deepseek-chat-v3-5",
        "meta-llama/llama-3.3-70b-instruct",
      ];
      adaptiveTemperature = 0.8;
      adaptiveMaxTokens = 8000;
      break;

    default:
      // Smart fallback (Gemini 2.0 is the best all-rounder)
      modelQueue = [
        "google/gemini-2.0-flash-001",
        "x-ai/grok-2-1212",
        "meta-llama/llama-3.1-8b-instruct:free",
      ];
  }

  // lesson-notes uses plain-text response (no response_format) to avoid malformed JSON errors
  const useJsonFormat = type !== "lesson-notes";

  // The queues above are preferences, not the decision. One policy resolves
  // them against the live free tier for every AI route in the app, so
  // free-first, retired ids and JSON capability are settled in one place
  // rather than re-litigated per route.
  //
  // A dead OpenRouter catalogue must not take the free Gemini ladder down with
  // it: this queue is the paid fallback, and failing to build one is not a
  // reason to skip generating at all.
  const estimatedTokensNeeded =
    Math.ceil((prompt.length + SYSTEM_PROMPT.length) / 3.6) + adaptiveMaxTokens;
  const taskIntelligence = [
    "cbt",
    "cbt-grading",
    "code-generation",
    "curriculum",
    "programme-curriculum",
    "lesson",
    "project",
  ].includes(type)
    ? "reasoning"
    : "high";

  const resolvedQueue = await modelQueueFor({
    prefer: modelQueue,
    needsJson: useJsonFormat,
    contextTokensNeeded: estimatedTokensNeeded,
    intelligence: taskIntelligence,
  }).catch(() => modelQueue);

  return {
    prompt,
    systemPrompt:
      type === "report-feedback"
        ? REPORT_FEEDBACK_SYSTEM_PROMPT
        : SYSTEM_PROMPT,
    modelQueue: resolvedQueue,
    temperature: adaptiveTemperature,
    maxTokens: adaptiveMaxTokens,
    useJsonFormat,
  };
}

export interface GenerationResult {
  success: true;
  model?: string;
  /** Present for every type except "custom". */
  data?: any;
  /** "custom" returns free-form content plus whatever the model parsed into. */
  content?: string;
  extra?: Record<string, unknown>;
}

/**
 * Runs a generation to completion — free Gemini first, then the OpenRouter
 * queue. Throws when every model fails.
 *
 * This is the in-process entry point. Callers that have already authorised the
 * user (route handlers, lesson-plan generators) should use it directly rather
 * than making an HTTP request back to /api/ai/generate.
 */
/**
 * Independent 2nd-Stage AI Chief Examiner Verification & Solution-Upgrade Pass.
 * Automatically re-solves every generated MCQ & Theory question step-by-step against the
 * source context, fixes wrong or mismatched answers, eliminates weak/copied stems and
 * giveaway distractors, and upgrades explanations / marking guides — via sub-second free
 * LPU inference (fail-open so generation never breaks).
 */
async function verifyAndRefineExamData(
  type: GenerateType,
  data: any,
  req: GenerateRequest,
  remainingMs: number,
): Promise<any> {
  if ((type !== "cbt" && type !== "assignment") || remainingMs < 8_000) return data;
  const rawQuestions: any[] = Array.isArray(data?.questions) ? data.questions : [];
  if (rawQuestions.length === 0 || rawQuestions.length > 40) return data;

  const compactQuestions = rawQuestions.map((q, idx) => ({
    index: idx,
    question_text: String(q.question_text ?? "").slice(0, 600),
    question_type: String(q.question_type ?? "multiple_choice"),
    options: Array.isArray(q.options) ? q.options : [],
    correct_answer: String(q.correct_answer ?? ""),
    explanation: String(q.explanation ?? q.marking_guide ?? "").slice(0, 400),
  }));

  const sourceSnippet = req.sourceMaterial?.trim()
    ? `\nREFERENCE SOURCE MATERIAL (verify factual accuracy against this):\n"""\n${condenseSourceForModel(req.sourceMaterial, 3_200)}\n"""\n`
    : "";

  const verifierSystem = [
    "You are an Independent Chief Examiner auditing generated CBT/Assignment questions before students sit the paper.",
    "For EVERY question in the input array:",
    "1. Independently solve the question from scratch (trace code line-by-line, verify math/definitions/facts against the source material).",
    "2. If a question stem looks like raw copied notes/bullets instead of a clear exam question, rewrite `question_text` into a crisp, self-contained formal examination question.",
    "3. For multiple_choice: verify that ONLY ONE option is unambiguously correct and set `correct_answer` to that EXACT option string verbatim (no 'A.' prefix). If an option says 'All of the above' or 'None of the above' or two options are both right, fix the `options` array so there are 4 clean, distinct choices with 1 unambiguous answer.",
    "4. Write a crisp, authoritative `explanation` AND `marking_guide` (for MCQs: state clearly WHY the answer is right and why the closest distractor is wrong; for Theory/Essay/Coding: write a complete Model Answer + point-by-point marking rubric).",
    "5. Return STRICT JSON ONLY: {\"corrections\":[{\"index\":0,\"question_text\":\"...\",\"options\":[\"...\"],\"correct_answer\":\"...\",\"explanation\":\"...\",\"marking_guide\":\"...\"}]}",
    "Include an entry for EVERY question that needs an answer fix, stem polish, option cleanup, or solution upgrade.",
  ].join("\n");

  const verifierUser = [
    `Topic: ${req.topic || "Assessment"}`,
    sourceSnippet,
    "QUESTIONS TO AUDIT & VERIFY:",
    JSON.stringify(compactQuestions),
  ].join("\n");

  try {
    const verifyRes = await new Promise<{ text: string; model: string } | null>((resolve) => {
      const capMs = Math.min(12_000, Math.max(4_000, remainingMs - 2_000));
      const timer = setTimeout(() => resolve(null), capMs);
      generateTextFreeFirst(verifierSystem, verifierUser, true, {
        maxOutputTokens: 4096,
        temperature: 0.1,
        minLength: 15,
        fastFirst: true,
      })
        .then((res) => {
          clearTimeout(timer);
          resolve(res);
        })
        .catch(() => {
          clearTimeout(timer);
          resolve(null);
        });
    });

    if (!verifyRes?.text) return data;
    const parsed = safeParseJSON(verifyRes.text);
    const corrections: any[] = Array.isArray(parsed?.corrections) ? parsed.corrections : [];
    if (corrections.length === 0) return data;

    const updated = [...rawQuestions];
    for (const c of corrections) {
      const idx = Number(c?.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= updated.length) continue;
      const orig = updated[idx];
      const nextText = String(c.question_text ?? "").trim().length >= 8
        ? String(c.question_text).trim()
        : orig.question_text;
      const nextOpts: string[] =
        orig.question_type === "multiple_choice" && Array.isArray(c.options) && c.options.length >= 2
          ? c.options.map((o: unknown) => stripOptionPrefix(String(o ?? "").trim())).filter(Boolean)
          : Array.isArray(orig.options)
            ? orig.options
            : [];
      const rawAns = String(c.correct_answer ?? "").trim();
      let nextAns = orig.correct_answer;
      if (orig.question_type === "multiple_choice" && rawAns && nextOpts.length >= 2) {
        const resolved = resolveMcqAnswerToOption(rawAns, nextOpts);
        if (nextOpts.includes(resolved)) nextAns = resolved;
      } else if (orig.question_type !== "multiple_choice" && rawAns) {
        nextAns = rawAns;
      }
      const nextExp = String(c.explanation ?? "").trim() || orig.explanation;
      const nextGuide = String(c.marking_guide ?? "").trim() || nextExp || orig.marking_guide;
      updated[idx] = {
        ...orig,
        question_text: nextText,
        options: nextOpts,
        correct_answer: nextAns,
        explanation: nextExp,
        marking_guide: nextGuide,
        metadata: {
          ...(orig.metadata && typeof orig.metadata === "object" ? orig.metadata : {}),
          marking_guide: nextGuide,
          ai_verified: true,
        },
      };
    }

    return { ...data, questions: updated };
  } catch {
    return data;
  }
}

/**
 * The way a person writes a lesson: write it, read it again and put right what is weak, then write the
 * notes from the finished lesson. Each step is small enough for a free model to do well.
 */
async function writeLesson(ask: GenerateRequest): Promise<GenerationResult> {
  const started = Date.now();
  const spent = () => Date.now() - started;
  const news = ask.news ?? (await techNow(`${ask.topic} ${ask.courseName ?? ""}`).catch(() => []));
  const body = { ...ask, news };
  const faults = (result: GenerationResult): string[] => result.data?.problems ?? [];
  let made = await generateAIContentInner(body);
  let reading = await askReader(made.data, body, ask.patient);
  let found = reading ?? [];
  const learnt = new Set(found.map((item) => item.rule).filter(Boolean));
  for (let round = 0; (faults(made).length || found.length) && (ask.patient ? round < 2 && spent() < 100_000 : !round && spent() < 30_000); round++) {
    const { problems, ...draft } = made.data;
    // A true story goes back to the editor by its number, the way it was asked for.
    draft.content_layout = draft.content_layout.map((block: any) =>
      block.style === "now" ? { type: "now", story: news.findIndex((story) => story.url === block.about?.url) + 1, content: block.content } : block);
    const again = await generateAIContentInner({ ...body, draft, putRight: [...faults(made), ...askToFix(found)] }).catch(() => null);
    // A correction may not break something that was right.
    if (!again || faults(again).length > faults(made).length) break;
    made = again;
    reading = await askReader(made.data, body, ask.patient);
    found = reading ?? [];
    found.forEach((item) => item.rule && learnt.add(item.rule));
  }
  // What is kept for the next writers, and what a teacher should still look at in this lesson.
  const { written, left } = mend(made.data.content_layout, found);
  const lesson = { ...made.data, content_layout: written, learnt: [...learnt].slice(0, 6), to_check: [...(reading ? [] : ["The second check did not run on this lesson. Please read it through once."]), ...askToFix(left)].slice(0, 5) };
  const notes = ask.patient || spent() < 70_000
    ? await writeLessonNotes({ title: ask.topic, content_layout: lesson.content_layout, metadata: { story: lesson.story } }, {
        grade: ask.gradeLevel, course: ask.courseName ?? ask.subject, code: ask.guided?.code, known: !!ask.guided, again: ask.patient || spent() < 45_000,
      })
    : "";
  return { ...made, data: { ...lesson, lesson_notes: notes } };
}

/**
 * Notes from a finished lesson: the same person, the same build and nothing the lesson did not teach.
 * They are checked, and written once more when something is missing. Empty when no model could answer.
 */
export async function writeLessonNotes(
  lesson: { title: string; content_layout?: unknown; metadata?: unknown },
  { grade, course, code = "", known = false, again = true }: { grade?: string; course?: string; code?: string; known?: boolean; again?: boolean } = {}
): Promise<string> {
  const blocks = Array.isArray(lesson.content_layout) ? lesson.content_layout : [];
  const story = (lesson.metadata as { story?: { who?: string } } | null)?.story;
  const hasCode = /\S/.test(code) || blocks.some((block: any) => block?.type === "code" || block?.type === "scratch" || (block?.is_coding && block?.initialCode));
  // Only a lesson from the class guide is known to have no code.
  const about = { who: story?.who?.split(/\s+/)[0], grade, code: hasCode || (known ? false : undefined) };
  const lessonSummary = [code && `The class example:\n${code}`, lessonForWriter({ ...lesson, lesson_notes: "" })].filter(Boolean).join("\n\n");
  const write = (putRight?: string[]) => generateAIContentInner({ type: "lesson-notes", topic: lesson.title, gradeLevel: grade, courseName: course, lessonSummary, putRight, ...(known && { guided: { code: hasCode ? "yes" : "" } }) })
    .then((result) => String(result.data?.lesson_notes ?? "")).catch(() => "");
  const notes = await write();
  if (!again) return notes;
  // Small mistakes are put right in place. Only what is left is worth writing the notes again for.
  const read = notes ? await secondReader({ lesson_notes: notes }, { topic: lesson.title, gradeLevel: grade, courseName: course, syllabusReference: lessonSummary }) : [];
  const mended = mend(notes, read);
  const left = [...notesProblems(mended.written, about), ...askToFix(mended.left)];
  if (!left.length) return mended.written;
  const better = await write(notes ? left : undefined);
  return better && notesProblems(better, about).length <= notesProblems(mended.written, about).length ? better : mended.written;
}

/** A project is written, read by the second reader, and put right. */
async function writeProject(ask: GenerateRequest): Promise<GenerationResult> {
  const started = Date.now();
  const read = (result: GenerationResult) => secondReader({ title: result.data.title, instructions: result.data.instructions, marks: result.data.rubric }, { ...ask, syllabusReference: undefined, guided: undefined });
  const faults = (result: GenerationResult): string[] => result.data?.problems ?? [];
  let made = await generateAIContentInner(ask);
  let found = Date.now() - started < 60_000 ? await read(made) : [];
  for (let round = 0; round < 2 && (faults(made).length || found.length) && Date.now() - started < 40_000; round++) {
    const again = await generateAIContentInner({ ...ask, draft: made.data.draft, putRight: [...faults(made), ...askToFix(found)] }).catch(() => null);
    if (!again || faults(again).length > faults(made).length) break;
    made = again;
    found = Date.now() - started < 60_000 ? await read(made) : [];
  }
  const { problems: _problems, draft: _draft, ...data } = made.data;
  return { ...made, data: { ...data, instructions: mend(data.instructions as string, found).written } };
}

/** Someone who did not write it reads it with doubt. Asked twice when busy. `null` means nobody read it, which is not the same as nothing found. */
async function askReader(written: Record<string, any>, ask: Partial<GenerateRequest> & { topic: string }, patient = true): Promise<Finding[] | null> {
  const { title, content_layout, lesson_notes } = written;
  // The link and date of a true story come from the system, so they are not the writer's to answer for.
  const parts = Array.isArray(content_layout) ? content_layout.map(({ about: _about, ...block }: any) => block) : undefined;
  const words = lesson_notes || JSON.stringify(parts ? { title, content_layout: parts } : written, null, 1);
  const example = ask.guided?.code ? `The class works on this example first:\n${ask.guided.code}\n\n` : "";
  const started = Date.now();
  const read = () => generateAIContentInner({
    type: "lesson-review", topic: ask.topic, gradeLevel: ask.gradeLevel, courseName: ask.courseName ?? ask.subject,
    syllabusReference: ask.syllabusReference, news: ask.news, learnt: ask.learnt, guided: ask.guided,
    draft: example + words,
  }).then((result) => (result.data?.findings ?? []) as Finding[]).catch(() => null);
  const first = await read();
  return first ?? (patient || Date.now() - started < 8_000 ? read() : null);
}

/** For work that goes on without a reader: the checks in code still hold. */
const secondReader = async (...given: Parameters<typeof askReader>): Promise<Finding[]> => (await askReader(...given)) ?? [];

export async function generateAIContent(
  body: GenerateRequest
): Promise<GenerationResult> {
  const startedAtOuter = Date.now();
  if (body.type === "lesson") return writeLesson(body);
  if (isProject(body)) return writeProject(body);
  const result = await generateAIContentInner(body);
  if (result?.success && result?.data && (body.type === "cbt" || body.type === "assignment")) {
    const elapsed = Date.now() - startedAtOuter;
    const budgetLeft = Math.max(0, 52_000 - elapsed);
    result.data = await verifyAndRefineExamData(body.type, result.data, body, budgetLeft);
  }
  // Slides and cards get the same second reader, when there is time before the page gives up.
  if (result?.data && ["slides", "flashcard"].includes(body.type) && Date.now() - startedAtOuter < 45_000) {
    const found = await secondReader(result.data, { ...body, syllabusReference: [body.syllabusReference, body.lessonSummary, body.sourceMaterial].filter(Boolean).join("\n\n") }, false);
    result.data = mend(result.data, found).written;
  }
  return result;
}

async function generateAIContentInner(
  body: GenerateRequest
): Promise<GenerationResult> {
  const { type } = body;

  if (!VALID_GENERATE_TYPES.includes(type)) {
    throw new Error("invalid type");
  }
  if (
    !body.topic?.trim() &&
    !body.prompt?.trim() &&
    !body.premadeQuestionsText?.trim() &&
    !body.sourceMaterial?.trim()
  ) {
    throw new Error("topic, prompt, or source/premade questions are required");
  }
  const normalizedBody: GenerateRequest = body.topic?.trim()
    ? body
    : {
        ...body,
        topic:
          body.sourceName?.trim() ||
          body.courseName?.trim() ||
          "Assessment Questions",
      };
  body = normalizedBody;

  const plan = await resolveGenerationPlan(normalizedBody);
  // Lean TPM-safe prompt for free LPU/edge tiers (Groq 6k–12k TPM, Cerebras, Cloudflare 8k context)
  // so long PDFs/articles never fail with 413/429 or truncate mid-JSON.
  const compactPrompt =
    normalizedBody.sourceMaterial && normalizedBody.sourceMaterial.length > 7_500
      ? buildPrompt({
          ...normalizedBody,
          sourceMaterial: condenseSourceForModel(normalizedBody.sourceMaterial, 7_500),
        })
      : plan.prompt;
  let lastError: string | null = null;

  // Bounded end-to-end budget so generation NEVER stalls past proxy/Cloudflare timeouts
  const isLongTask = [
    "lesson",
    "lesson-notes",
    "curriculum",
    "programme-curriculum",
  ].includes(type);
  const isExamTask = type === "cbt" || type === "assignment";
  const totalBudgetMs = isLongTask ? 85_000 : isExamTask ? 68_000 : 50_000;
  // "Nothing is wrong" is a short and complete answer.
  const least = type === "lesson-review" ? 20 : MIN_CONTENT_CHARS;
  const startedAt = Date.now();
  const remainingBudgetMs = () => Math.max(0, totalBudgetMs - (Date.now() - startedAt));
  const withBudgetTimeout = <T,>(
    run: (signal: AbortSignal) => Promise<T>,
    maxMs: number,
  ): Promise<T | null> => {
    const ms = Math.min(maxMs, remainingBudgetMs());
    if (ms < 1_500) return Promise.resolve(null);
    const controller = new AbortController();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        controller.abort();
        resolve(null);
      }, ms);
      run(controller.signal)
        .then((val) => {
          clearTimeout(timer);
          resolve(val);
        })
        .catch(() => {
          clearTimeout(timer);
          resolve(null);
        });
    });
  };

  // Disable thinking tokens on CBT/grading/report-feedback so Gemini 2.5 Flash
  // writes structured JSON immediately (~4-8s) instead of spending 15-25s in
  // hidden thinking loops and timing out. Stage-2 verifyAndRefineExamData
  // independently verifies every exam answer afterwards.
  const geminiReasoning = ["cbt", "cbt-grading", "report-feedback"].includes(type)
    ? "none"
    : ["code-generation", "curriculum", "programme-curriculum", "lesson-review"].includes(type)
    ? "medium"
    : "low";

  // ── Gemini Direct API fast path ────────────────────────────────────────────
  // Try the free direct Gemini API before spending OpenRouter credits.
  const geminiResult = await withBudgetTimeout(
    (signal) =>
      geminiGenerateText(
        plan.systemPrompt,
        plan.prompt,
        {
          json: plan.useJsonFormat,
          reasoning: geminiReasoning,
          maxOutputTokens: plan.maxTokens,
          temperature: plan.temperature,
          signal,
        }
      ),
    isLongTask ? 38_000 : isExamTask ? 28_000 : 22_000,
  );

  if (geminiResult?.text) {
    if (type === "lesson-notes") {
      const clean = geminiResult.text
        .replace(/^```(?:json|markdown)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
      if (clean.length > 100) {
        try {
          const parsed = safeParseJSON(clean);
          if (parsed.lesson_notes) {
            return {
              success: true,
              model: geminiResult.model,
              data: finalizeGeneratedData(type, parsed, body),
            };
          }
        } catch {
          // Not JSON — the raw text is the notes.
        }
        return {
          success: true,
          model: geminiResult.model,
          data: finalizeGeneratedData(type, { lesson_notes: clean }, body),
        };
      }
    } else {
      try {
        const parsed = safeParseJSON(geminiResult.text);
        if (type === "custom") {
          return {
            success: true,
            model: geminiResult.model,
            content:
              parsed.content ||
              parsed.text ||
              parsed.answer ||
              geminiResult.text,
            extra: parsed,
          };
        }
        return {
          success: true,
          model: geminiResult.model,
          data: finalizeGeneratedData(type, parsed, body),
        };
      } catch {
        // Malformed JSON from Gemini — fall through to the next free tier
      }
    }
  }

  // ── Groq Free Tier ultra-fast path (300–700 tok/s, zero cost if GROQ_API_KEY set) ──
  if (hasGroqKey() && remainingBudgetMs() >= 6_000) {
    const groqResult = await withBudgetTimeout(
      (signal) =>
        groqGenerateText(plan.systemPrompt, compactPrompt, {
          json: plan.useJsonFormat,
          maxTokens: Math.min(plan.maxTokens, 6144),
          temperature: plan.temperature,
          signal,
        }),
      isLongTask ? 22_000 : 14_000,
    );

    if (groqResult?.text && groqResult.text.length >= least) {
      if (type === "lesson-notes") {
        const clean = groqResult.text
          .replace(/^```(?:json|markdown)?\s*/i, "")
          .replace(/\s*```$/i, "")
          .trim();
        if (clean.length > 100) {
          try {
            const parsed = safeParseJSON(clean);
            if (parsed.lesson_notes) {
              return {
                success: true,
                model: groqResult.model,
                data: finalizeGeneratedData(type, parsed, body),
              };
            }
          } catch {
            // Raw text is the notes
          }
          return {
            success: true,
            model: groqResult.model,
            data: finalizeGeneratedData(type, { lesson_notes: clean }, body),
          };
        }
      } else {
        try {
          const parsed = safeParseJSON(groqResult.text);
          if (type === "custom") {
            return {
              success: true,
              model: groqResult.model,
              content:
                parsed.content ||
                parsed.text ||
                parsed.answer ||
                groqResult.text,
              extra: parsed,
            };
          }
          return {
            success: true,
            model: groqResult.model,
            data: finalizeGeneratedData(type, parsed, body),
          };
        } catch {
          if (type === "custom") {
            return {
              success: true,
              model: groqResult.model,
              content: groqResult.text,
            };
          }
          // Malformed JSON — fall through cleanly to Cloudflare / OpenRouter
        }
      }
    }
  }

  // ── Cerebras Free Tier (~2,000 tok/s, zero cost if CEREBRAS_API_KEY set) ───
  if (hasCerebrasKey() && remainingBudgetMs() >= 6_000) {
    const cbResult = await withBudgetTimeout(
      (signal) =>
        cerebrasGenerateText(plan.systemPrompt, compactPrompt, {
          json: plan.useJsonFormat,
          maxTokens: Math.min(plan.maxTokens, 6144),
          temperature: plan.temperature,
          signal,
        }),
      isLongTask ? 20_000 : 12_000,
    );

    if (cbResult?.text && cbResult.text.length >= least) {
      if (type === "lesson-notes") {
        const clean = cbResult.text
          .replace(/^```(?:json|markdown)?\s*/i, "")
          .replace(/\s*```$/i, "")
          .trim();
        if (clean.length > 100) {
          try {
            const parsed = safeParseJSON(clean);
            if (parsed.lesson_notes) {
              return {
                success: true,
                model: cbResult.model,
                data: finalizeGeneratedData(type, parsed, body),
              };
            }
          } catch {
            // Raw text is the notes
          }
          return {
            success: true,
            model: cbResult.model,
            data: finalizeGeneratedData(type, { lesson_notes: clean }, body),
          };
        }
      } else {
        try {
          const parsed = safeParseJSON(cbResult.text);
          if (type === "custom") {
            return {
              success: true,
              model: cbResult.model,
              content:
                parsed.content ||
                parsed.text ||
                parsed.answer ||
                cbResult.text,
              extra: parsed,
            };
          }
          return {
            success: true,
            model: cbResult.model,
            data: finalizeGeneratedData(type, parsed, body),
          };
        } catch {
          if (type === "custom") {
            return {
              success: true,
              model: cbResult.model,
              content: cbResult.text,
            };
          }
        }
      }
    }
  }

  // ── Cloudflare Workers AI free tier (10,000 Neurons/day) ───────────────────
  if (hasCloudflareAi() && remainingBudgetMs() >= 8_000) {
    const cfResult = await withBudgetTimeout(
      (signal) =>
        cloudflareGenerateText(plan.systemPrompt, compactPrompt, {
          json: plan.useJsonFormat,
          maxTokens: Math.min(plan.maxTokens, 4096),
          temperature: plan.temperature,
          signal,
        }),
      isExamTask ? 32_000 : 18_000,
    );

    if (cfResult?.text && cfResult.text.length >= least) {
      if (type === "lesson-notes") {
        const clean = cfResult.text
          .replace(/^```(?:json|markdown)?\s*/i, "")
          .replace(/\s*```$/i, "")
          .trim();
        if (clean.length > 100) {
          try {
            const parsed = safeParseJSON(clean);
            if (parsed.lesson_notes) {
              return {
                success: true,
                model: cfResult.model,
                data: finalizeGeneratedData(type, parsed, body),
              };
            }
          } catch {
            // Raw text is the notes
          }
          return {
            success: true,
            model: cfResult.model,
            data: finalizeGeneratedData(type, { lesson_notes: clean }, body),
          };
        }
      } else {
        try {
          const parsed = safeParseJSON(cfResult.text);
          if (type === "custom") {
            return {
              success: true,
              model: cfResult.model,
              content:
                parsed.content ||
                parsed.text ||
                parsed.answer ||
                cfResult.text,
              extra: parsed,
            };
          }
          return {
            success: true,
            model: cfResult.model,
            data: finalizeGeneratedData(type, parsed, body),
          };
        } catch {
          if (type === "custom") {
            return {
              success: true,
              model: cfResult.model,
              content: cfResult.text,
            };
          }
          // Malformed JSON from Cloudflare AI — fall through to OpenRouter queue
        }
      }
    }
  }

  // ── OpenRouter queue ───────────────────────────────────────────────────────
  const openRouterKey = process.env.OPENROUTER_API_KEY ?? "";
  // The queue may end in Hugging Face entries, which carry their own
  // credential and endpoint. Bailing purely on a missing OpenRouter key would
  // throw away a tier that is configured and working, so the giving-up
  // condition is "no paid provider at all" rather than "no OpenRouter".
  const hasPaidFallback = Boolean(openRouterKey) || hasHuggingFaceKey();
  if (!hasPaidFallback) {
    throw new Error(
      "AI generation failed: the free Gemini tier returned nothing and no OpenRouter or Hugging Face key is configured."
    );
  }

  for (const modelId of plan.modelQueue) {
    const leftMs = remainingBudgetMs();
    if (leftMs < 5_000) {
      lastError = lastError || "AI generation timed out before a model responded — please retry.";
      break;
    }
    try {
      const controller = new AbortController();
      const timeoutMs = Math.min(
        isLongTask ? 35_000 : 18_000,
        Math.max(4_000, leftMs - 1_500),
      );
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      // Resumes itself when it hits max_tokens instead of returning a body
      // cut mid-token that the parser then rejects.
      let completion: Awaited<ReturnType<typeof openRouterComplete>> | null =
        null;
      let requestFailed = false;
      let requestErrorMsg = "";
      try {
        completion = await openRouterComplete({
          apiKey: openRouterKey,
          model: modelId,
          system: plan.systemPrompt,
          user: modelId.endsWith(":free") ? compactPrompt : plan.prompt,
          maxTokens: Math.min(plan.maxTokens, OPENROUTER_MAX_OUTPUT_TOKENS),
          temperature: plan.temperature,
          json: plan.useJsonFormat,
          signal: controller.signal,
        });
      } catch (reqErr: any) {
        requestFailed = true;
        requestErrorMsg =
          reqErr?.name === "AbortError"
            ? `timed out after ${Math.round(timeoutMs / 1000)}s`
            : String(reqErr?.message || "request failed");
      }

      clearTimeout(timeoutId);

      if (!requestFailed && completion) {
        const content = completion.content;
        // Same quality gate as the streaming path: a stub that parses is not
        // content, and the queue exists so a weak reply can be improved on.
        if (content && content.length < least) {
          recordModelFailure(modelId, 502);
          console.warn(
            `Model ${modelId} returned ${content.length} chars — below the content floor, trying the next model`
          );
          lastError = `${modelId} returned too little content`;
        } else if (content) {
          // For lesson-notes: try JSON parse first, then fall back to wrapping raw text
          if (type === "lesson-notes") {
            try {
              const parsed = safeParseJSON(content);
              recordModelSuccess(modelId);
              // If parsed but lesson_notes is missing, wrap the whole content
              if (!parsed.lesson_notes && typeof content === "string") {
                return {
                  success: true,
                  model: modelId,
                  data: finalizeGeneratedData(
                    type,
                    { lesson_notes: content },
                    body
                  ),
                };
              }
              return {
                success: true,
                model: modelId,
                data: finalizeGeneratedData(type, parsed, body),
              };
            } catch {
              // JSON parse failed — use raw text as lesson_notes directly
              const cleanContent = content
                .replace(/^```(?:json|markdown)?\s*/i, "")
                .replace(/\s*```$/i, "")
                .trim();
              if (cleanContent.length > 100) {
                recordModelSuccess(modelId);
                return {
                  success: true,
                  model: modelId,
                  data: finalizeGeneratedData(
                    type,
                    { lesson_notes: cleanContent },
                    body
                  ),
                };
              }
            }
          } else {
            const parsed = safeParseJSON(content);
            recordModelSuccess(modelId);
            // Handle 'custom' type specifically to match ProtocolPage expectation
            if (type === "custom") {
              return {
                success: true,
                model: modelId,
                content:
                  parsed.content ||
                  parsed.text ||
                  parsed.answer ||
                  (typeof content === "string"
                    ? content
                    : JSON.stringify(content)),
                extra: parsed,
              };
            }
            return {
              success: true,
              model: modelId,
              data: finalizeGeneratedData(type, parsed, body),
            };
          }
        }
      } else {
        recordModelFailure(modelId, 503);
        console.warn(
          `Model ${modelId} failed (${requestErrorMsg || "empty response"}) — trying the next one`
        );
        lastError = requestErrorMsg
          ? `${modelId}: ${requestErrorMsg}`
          : `Model ${modelId} did not return a usable response`;
      }
    } catch (err: any) {
      recordModelFailure(modelId, 500);
      console.error(`Error attempting model ${modelId}:`, err.message);
      lastError = err.message;
    }
  }

  // Only allow local parser fallback in explicit align_premade mode when genuine MCQ options exist —
  // NEVER dump raw PDF/slide study-note paragraphs as fake optionless questions during `generate` mode!
  if (
    type === "cbt" &&
    normalizedBody.cbtMode === "align_premade" &&
    normalizedBody.premadeQuestionsText?.trim()
  ) {
    const parsedPremade = parsePremadeQuestionsFromText(normalizedBody.premadeQuestionsText.trim(), {
      sourceName: normalizedBody.sourceName || "Premade Script",
      defaultTrack: normalizedBody.topic,
    });
    const hasRealOptions = parsedPremade.some((q) => Array.isArray(q.options) && q.options.length >= 2);
    if (parsedPremade.length > 0 && hasRealOptions) {
      return {
        success: true,
        model: "local-parser-fallback",
        data: finalizeCbtGeneratedData(
          {
            title: normalizedBody.topic,
            questions: parsedPremade,
          },
          normalizedBody
        ),
      };
    }
  }

  throw new Error(
    `AI generation failed after trying all models. Last error: ${lastError}`
  );
}
