import {
  buildWeekVisibility,
  generatedLessonIsUsable,
  indexFirstByWeekSession,
  weekClassroomAction,
  weekPackageStatus,
  weekSessionLookupKey,
  weekVisibilitySummary,
} from "./week-package";
import {
  planMeetingLookupKey,
  canonicalMeetingSession,
  parseRequestSession,
  teachingMeetingLabel,
} from "./session-identity";
import {
  calendarRoleLabel,
  classifyCalendarWeek,
  recommendTeachingAction,
  type ProgrammeStanding,
  type WeekCalendarRole,
} from "./school-programme-standing";

type Row = Record<string, any>;

/** How this class got the week package. Empty weeks have no origin yet. */
export type WeekContentOrigin = "generated" | "copied" | "edited";

export const WEEK_CONTENT_ORIGIN_LABEL: Record<WeekContentOrigin, string> = {
  generated: "Generated for this class",
  copied: "Copied from another class",
  edited: "Edited for this class",
};

export function weekContentOrigin(input: {
  hasContent: boolean;
  shared: boolean;
  customized: boolean;
}): WeekContentOrigin | null {
  if (!input.hasContent) return null;
  if (input.customized) return "edited";
  if (input.shared) return "copied";
  return "generated";
}

export function weekAlreadyGeneratedStatus(
  week: number,
  session?: number | null,
  meetingsInWeek = 1,
): string {
  return `Skipped ${teachingMeetingLabel(week, session, meetingsInWeek)} — already generated for this class`;
}

export function weekCopiedFromClassStatus(
  week: number,
  item?: string,
  session?: number | null,
  meetingsInWeek = 1,
): string {
  const piece = item ? ` ${item}` : "";
  return `${teachingMeetingLabel(week, session, meetingsInWeek)}${piece} copied from another class (no AI needed)`;
}

export type TeachingWeekRow = {
  weekMeta: Row;
  week: number;
  session: number;
  rowKey: string;
  term: number | null;
  lesson: Row | null;
  assignment: Row | null;
  project: Row | null;
  slideDeck: Row | null;
  flashcardDeck: Row | null;
  evaluation: Row | null;
  topic: string;
  objectives: string;
  activities: string;
  packageStatus: ReturnType<typeof weekPackageStatus>;
  visibility: ReturnType<typeof buildWeekVisibility>;
  visibilitySummary: ReturnType<typeof weekVisibilitySummary>;
  classroomAction: ReturnType<typeof weekClassroomAction>;
  delivery: Row | null;
  taught: boolean;
  provenance: {
    shared: boolean;
    customized: boolean;
    staleDerived: boolean;
    origin: WeekContentOrigin | null;
  };
  evaluationStatus: "missing" | "held" | "live";
  calendarRole: WeekCalendarRole;
  calendarLabel: string | null;
  recommendedAction:
    | "prepare"
    | "refresh"
    | "release"
    | "teach"
    | "assess"
    | "review_assessment"
    | "none";
};

export type TeachingWorkspaceRowsInput = {
  planWeeks?: Row[] | null;
  lessons?: Row[] | null;
  assignments?: Row[] | null;
  projects?: Row[] | null;
  slideDecks?: Row[] | null;
  flashcardDecks?: Row[] | null;
  exams?: Row[] | null;
  deliveries?: Row[] | null;
  standing?: ProgrammeStanding;
  usesHostEvaluation?: boolean;
  examCapture?: "physical" | "cbt";
  testCapture?: "physical" | "cbt";
  termStart?: string | null;
  activities?: Parameters<typeof classifyCalendarWeek>[0]["activities"];
};

export type TeachingTarget = { week: number; session: number };

/**
 * Week+meeting targets for bulk release and delivery.
 * Body: `{ targets: [{ week_number, session }] }`. Session defaults to Session 1.
 */
export function parseTeachingTargets(
  body: Record<string, unknown>
): TeachingTarget[] {
  const rawTargets: Array<Record<string, unknown>> = Array.isArray(body.targets)
    ? body.targets
    : [];
  const unique = new Map<string, TeachingTarget>();
  for (const raw of rawTargets) {
    const week = Number(raw?.week_number);
    if (!Number.isInteger(week) || week <= 0 || week > 53) continue;
    const session =
      parseRequestSession((raw ?? {}) as Record<string, unknown>) ?? 1;
    unique.set(`${week}:s${session}`, { week, session });
  }
  return [...unique.values()];
}

/** Slots that still need a teacher decision — the workspace exception queue. */
export function teachingSlotNeedsAttention(
  row: Pick<TeachingWeekRow, "recommendedAction">
): boolean {
  return row.recommendedAction !== "none";
}

function textList(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(String).join("\n");
  return "";
}

function isCustomized(row: Row | null): boolean {
  return Boolean(
    row?.customized_at ||
      row?.metadata?.is_customized === true ||
      row?.metadata?.customized_at
  );
}

function isShared(row: Row | null): boolean {
  return Boolean(
    row?.shared_master_id ||
      row?.metadata?.copied_from_content_id ||
      row?.metadata?.shared_master_id
  );
}

/**
 * One server/client-neutral week-row assembler for the class workspace.
 * Every surface receives the same session identity, five-asset readiness,
 * visibility, delivery and provenance verdicts.
 */
export function buildTeachingWeekRows(
  input: TeachingWorkspaceRowsInput
): TeachingWeekRow[] {
  const lessons = input.lessons ?? [];
  const planWeeks: Row[] =
    input.planWeeks?.length
      ? input.planWeeks
      : lessons.map((lesson, index) => ({
          week: Number(lesson.curriculum_week_number) || index + 1,
          topic: lesson.title,
        }));

  const lessonsBySlot = indexFirstByWeekSession(lessons);
  const assignmentsBySlot = indexFirstByWeekSession(input.assignments);
  const projectsBySlot = indexFirstByWeekSession(input.projects);
  const slidesBySlot = indexFirstByWeekSession(input.slideDecks);
  const flashcardsBySlot = indexFirstByWeekSession(input.flashcardDecks);
  const examsBySlot = indexFirstByWeekSession(input.exams);
  const deliveryBySlot = new Map<string, Row>();

  for (const delivery of input.deliveries ?? []) {
    const week = Number(delivery.week_number);
    if (!Number.isInteger(week) || week <= 0) continue;
    const session = canonicalMeetingSession(delivery.session_number);
    const key = planMeetingLookupKey(week, session);
    const existing = deliveryBySlot.get(key);
    if (!existing || delivery.status === "delivered") {
      deliveryBySlot.set(key, delivery);
    }
  }

  return planWeeks.map((weekMeta, index) => {
    const week = Number(
      weekMeta.week || weekMeta.curriculum_week_number || index + 1
    );
    const session = canonicalMeetingSession(
      weekMeta.session ?? weekMeta.session_number
    );
    const rowKey = weekSessionLookupKey(week, session);
    const lesson = lessonsBySlot.get(rowKey) ?? null;
    const assignment = assignmentsBySlot.get(rowKey) ?? null;
    const project = projectsBySlot.get(rowKey) ?? null;
    const slideDeck =
      slidesBySlot.get(rowKey) ??
      (lesson
        ? (input.slideDecks ?? []).find((row) => row.lesson_id === lesson.id) ??
          null
        : null);
    const flashcardDeck =
      flashcardsBySlot.get(rowKey) ??
      (lesson
        ? (input.flashcardDecks ?? []).find(
            (row) => row.lesson_id === lesson.id
          ) ?? null
        : null);
    const evaluation =
      examsBySlot.get(rowKey) ??
      (lesson
        ? (input.exams ?? []).find((row) => row.lesson_id === lesson.id) ?? null
        : null);
    const delivery =
      deliveryBySlot.get(planMeetingLookupKey(week, session)) ?? null;
    const taught = delivery?.status === "delivered";
    const presence = {
      lesson: generatedLessonIsUsable(lesson),
      slides: Boolean(slideDeck),
      flashcards: Boolean(flashcardDeck),
      assignment: Boolean(assignment),
      project: Boolean(project),
    };
    const visibility = buildWeekVisibility({
      lesson,
      slides: slideDeck,
      flashcards: flashcardDeck,
      assignment,
      project,
    });
    const rows = [lesson, assignment, project, slideDeck, flashcardDeck];

    const packageStatus = weekPackageStatus(presence);
    const visibilitySummary = weekVisibilitySummary(visibility);
    const shared = rows.some(isShared);
    const customized = rows.some(isCustomized);
    const provenance = {
      shared,
      customized,
      staleDerived: Boolean(
        slideDeck?.content_stale_at || flashcardDeck?.content_stale_at
      ),
      origin: weekContentOrigin({
        hasContent: rows.some(Boolean),
        shared,
        customized,
      }),
    };
    const evaluationStatus = !evaluation
      ? "missing"
      : evaluation.is_active === true
        ? "live"
        : "held";
    const calendarRole = classifyCalendarWeek({
      standing: input.standing ?? "optional",
      termStart: input.termStart,
      weekNumber: week,
      activities: input.activities,
    });
    // A week that was taught is done, even from the printed book. What can still wait on it:
    // sharing what is ready, a test that is written but not open, or the test an exam week is for.
    const testWeek = calendarRole === "examination" || calendarRole === "school_test";
    const baseAction = taught
      ? visibilitySummary.needsRelease
        ? "release"
        : evaluationStatus === "held"
          ? "review_assessment"
          : testWeek && evaluationStatus === "missing"
            ? "assess"
            : "none"
      : provenance.staleDerived
        ? "refresh"
        : !packageStatus.complete
          ? "prepare"
          : visibilitySummary.needsRelease
            ? "release"
            : "teach";
    const recommendedAction = recommendTeachingAction({
      base: baseAction,
      calendarRole,
      usesHostEvaluation: Boolean(input.usesHostEvaluation),
      examCapture: input.examCapture,
      testCapture: input.testCapture,
    });

    return {
      weekMeta,
      week,
      session,
      rowKey,
      term: Number(weekMeta.official_position?.programme_term) || null,
      lesson,
      assignment,
      project,
      slideDeck,
      flashcardDeck,
      evaluation,
      topic:
        String(weekMeta.topic || lesson?.title || "").trim() ||
        teachingMeetingLabel(week, session),
      objectives: textList(weekMeta.objectives),
      activities: textList(weekMeta.activities),
      packageStatus,
      visibility,
      visibilitySummary,
      classroomAction: weekClassroomAction({ presence, visibility, taught }),
      delivery,
      taught,
      provenance,
      evaluationStatus,
      calendarRole,
      calendarLabel: calendarRoleLabel(calendarRole),
      recommendedAction,
    };
  });
}
