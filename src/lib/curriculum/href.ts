function withQuery(
  path: string,
  args: Record<string, string | number | null | undefined>
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(args)) {
    if (value === null || value === undefined || value === "") continue;
    params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

/** Canonical link into the curriculum builder. Lives under /academic with the rest
 *  of the Academic Office flow. */
export const BUILDER_PATH = "/dashboard/academic/build";

export function buildCurriculumHref(
  args: {
    courseId?: string | null;
    programId?: string | null;
    year?: number | null;
    term?: number | null;
    week?: number | null;
    schoolId?: string | null;
    view?: string | null;
  } = {}
): string {
  return withQuery(BUILDER_PATH, {
    course: args.courseId,
    program: args.programId,
    year: args.year,
    term: args.term,
    week: args.week,
    school_id: args.schoolId,
    view: args.view,
  });
}

/**
 * Releasing sits beside the topics it releases: one course, one page.
 *
 * Certify, distribute and timing were three screens for one decision, then a page of their own.
 * The three builders keep their names because callers describe intent, and all of them open the
 * release part of the course in the builder.
 */
export type ReleasePart = "release" | "schools" | "timing";

export function buildReleaseHref(
  args: { courseId?: string | null; part?: ReleasePart } = {}
): string {
  return withQuery(BUILDER_PATH, {
    course: args.courseId,
    view: args.part ?? "release",
  });
}

/** The release part of whichever course was open last. */
export const RELEASE_PATH = buildReleaseHref();

type StageArgs = { curriculumId?: string | null; courseId?: string | null };

/** Look at what is new and release it. */
export function buildCertifyHref(args: StageArgs = {}): string {
  return buildReleaseHref({ courseId: args.courseId });
}

/** Which schools have it. */
export function buildDistributeHref(args: StageArgs = {}): string {
  return buildReleaseHref({ courseId: args.courseId, part: "schools" });
}

/** Where a school or class starts, when it is not the beginning. */
export function buildTimingHref(args: { courseId?: string | null; releaseId?: string | null } = {}): string {
  return buildReleaseHref({ courseId: args.courseId, part: "timing" });
}

/** Open a class on the teaching workspace for a course. */
export function buildClassTeachingHref(args: {
  classId: string;
  courseId?: string | null;
  /** Opens this week of the class plan. */
  week?: number | null;
  session?: number | null;
}): string {
  return withQuery(`/dashboard/classes/${args.classId}`, {
    operation: "teaching",
    course_id: args.courseId,
    week: args.week,
    session: args.week ? args.session : null,
  });
}

/** Set up a live class for one week of a class plan. */
export function buildLiveSessionHref(args: {
  title: string;
  classId: string;
  courseId?: string | null;
  schoolId?: string | null;
  lessonPlanId?: string | null;
  lessonId?: string | null;
  week: number;
  session?: number | null;
}): string {
  return withQuery("/dashboard/live-sessions", {
    create: 1,
    title: args.title,
    school_id: args.schoolId,
    notes: JSON.stringify({
      class_id: args.classId,
      course_id: args.courseId ?? null,
      lesson_plan_id: args.lessonPlanId ?? null,
      week: args.week,
      session: args.session ?? null,
      lesson_id: args.lessonId ?? null,
    }),
  });
}

/** Open the scheme of work on one class, so Back and shared links return to the same place. */
export function buildSchemeHref(args: { schoolId?: string | null; classId?: string | null; planId?: string | null; term?: string | null; book?: boolean } = {}): string {
  return withQuery("/dashboard/scheme-of-work", {
    school: args.schoolId,
    term: args.term,
    class: args.classId,
    plan: args.planId,
    open: args.book ? "book" : null,
  });
}

/** Open a class on the assessment desk. */
export function buildClassAssessmentHref(args: {
  classId: string;
  courseId?: string | null;
}): string {
  return withQuery(`/dashboard/classes/${args.classId}`, {
    operation: "assessment",
    course_id: args.courseId,
  });
}

export function buildLessonPlanHref(planId: string): string {
  return `/dashboard/lesson-plans/${planId}?view=advanced`;
}

export function buildLessonNewHref(args: {
  classId?: string | null;
  courseId?: string | null;
  programId?: string | null;
  lessonPlanId?: string | null;
  curriculumId?: string | null;
  week?: number | string | null;
  session?: number | string | null;
  topic?: string | null;
  subject?: string | null;
  description?: string | null;
  notes?: string | null;
  plan?: Record<string, unknown> | null;
}): string {
  const planJson = args.plan ? JSON.stringify(args.plan) : "";
  return withQuery("/dashboard/lessons/add", {
    source: args.curriculumId ? "curriculum" : null,
    flow_origin: "class-teaching",
    class_id: args.classId,
    course_id: args.courseId,
    program_id: args.programId,
    lesson_plan_id: args.lessonPlanId,
    curriculum_id: args.curriculumId,
    week: args.week,
    session: args.session,
    title: args.topic,
    topic: args.topic,
    subject: args.subject,
    description: args.description,
    lesson_notes: args.notes,
    lesson_plan: planJson.length <= 4500 ? planJson : null,
  });
}

export function buildLessonSlidesHref(args: {
  lessonId: string;
  returnClassId?: string | null;
}): string {
  return (
    withQuery(`/dashboard/lessons/${args.lessonId}`, {
      tab: "materials",
      return_class_id: args.returnClassId,
    }) + "#learning-slides"
  );
}

export function buildFlashcardsHref(
  args: {
    deckId?: string | null;
    classId?: string | null;
    courseId?: string | null;
    lessonId?: string | null;
    lessonPlanId?: string | null;
    topic?: string | null;
    autoGenerate?: boolean;
  } = {}
): string {
  // A deck that is there opens on its own page. Only a new deck needs the builder.
  const ready = args.deckId && !args.autoGenerate;
  return withQuery(ready ? `/dashboard/flashcards/${args.deckId}` : "/dashboard/flashcards", {
    deckId: ready ? null : args.deckId,
    return_class_id: args.classId,
    course_id: args.courseId,
    lesson_id: args.lessonId,
    lesson_plan_id: args.lessonPlanId,
    topic: args.topic,
    autoGenerate: args.autoGenerate ? "true" : null,
  });
}

export function buildAssignmentNewHref(args: {
  classId?: string | null;
  courseId?: string | null;
  lessonPlanId?: string | null;
  lessonId?: string | null;
  week?: number | string | null;
  type?: string | null;
}): string {
  return withQuery("/dashboard/assignments/new", {
    class_id: args.classId,
    course_id: args.courseId,
    lesson_plan_id: args.lessonPlanId,
    lesson_id: args.lessonId,
    week: args.week,
    type: args.type ?? "homework",
  });
}

export function buildProjectNewHref(args: {
  classId?: string | null;
  courseId?: string | null;
  schoolId?: string | null;
  lessonPlanId?: string | null;
  lessonId?: string | null;
  week?: number | string | null;
}): string {
  return withQuery("/dashboard/projects/new", {
    class_id: args.classId,
    course_id: args.courseId,
    school_id: args.schoolId,
    lesson_plan_id: args.lessonPlanId,
    lesson_id: args.lessonId,
    week: args.week,
  });
}

export function hostPaperDatasheetHref(args: {
  kind: "first_test" | "second_test" | "examination";
  classId: string;
  courseId?: string | null;
  programId?: string | null;
  schoolId?: string | null;
  studentId?: string | null;
  from?: string | null;
}): string {
  return withQuery(`/dashboard/classes/${args.classId}/papers/${args.kind}`, {
    course_id: args.courseId,
    program_id: args.programId,
    school_id: args.schoolId,
    student_id: args.studentId,
    from: args.from,
  });
}

export function hostPaperEntryHref(args: {
  kind: "first_test" | "second_test" | "examination";
  examId?: string | null;
  classId?: string | null;
  courseId?: string | null;
  programId?: string | null;
  schoolId?: string | null;
  studentId?: string | null;
  from?: string | null;
}): string {
  const classId = String(args.classId ?? "").trim();
  if (classId) {
    return hostPaperDatasheetHref({
      kind: args.kind,
      classId,
      courseId: args.courseId,
      programId: args.programId,
      schoolId: args.schoolId,
      studentId: args.studentId,
      from: args.from,
    });
  }
  const examId = String(args.examId ?? "").trim();
  if (examId) return `/dashboard/cbt/${examId}`;
  const title =
    args.kind === "examination"
      ? "Examination"
      : args.kind === "second_test"
        ? "Second Test"
        : "First Test";
  return buildCbtNewHref({
    classId: args.classId,
    courseId: args.courseId,
    programId: args.programId,
    schoolId: args.schoolId,
    hostAssessment: args.kind,
    title,
    examType: args.kind === "examination" ? "examination" : "evaluation",
  });
}

export function hostPaperEntryLabel(_examId?: string | null): string {
  return "See paper";
}

export function buildCbtNewHref(args: {
  classId?: string | null;
  courseId?: string | null;
  programId?: string | null;
  schoolId?: string | null;
  lessonPlanId?: string | null;
  lessonId?: string | null;
  curriculumId?: string | null;
  week?: number | string | null;
  topic?: string | null;
  examType?: string | null;
  source?: string | null;
  title?: string | null;
  sit?: string | null;
  hostAssessment?: string | null;
}): string {
  return withQuery("/dashboard/cbt/new", {
    class_id: args.classId,
    course_id: args.courseId,
    program_id: args.programId,
    school_id: args.schoolId,
    lesson_plan_id: args.lessonPlanId,
    lesson_id: args.lessonId,
    curriculum_id: args.curriculumId,
    week: args.week,
    topic: args.topic,
    exam_type: args.examType ?? "evaluation",
    source: args.source,
    title: args.title,
    sit: args.sit,
    host_assessment: args.hostAssessment,
  });
}

export function buildGradesHref(
  args: {
    classId?: string | null;
    courseId?: string | null;
  } = {}
): string {
  return withQuery("/dashboard/grades", {
    class_id: args.classId,
    course_id: args.courseId,
  });
}

export function buildAttendanceHref(
  args: {
    classId?: string | null;
    week?: number | null;
    session?: number | null;
    sessionId?: string | null;
    topic?: string | null;
  } = {}
): string {
  return withQuery("/dashboard/attendance", {
    class_id: args.classId,
    week: args.week,
    session: args.session,
    session_id: args.sessionId,
    topic: args.topic,
  });
}

export function buildResultsHref(
  args: {
    classId?: string | null;
    courseId?: string | null;
  } = {}
): string {
  return withQuery("/dashboard/academic/results", {
    class_id: args.classId,
    course_id: args.courseId,
  });
}

/** Mark taught — teaching coverage, not the curriculum writer. */
export function buildCoverageHref(
  args: {
    classId?: string | null;
    courseId?: string | null;
  } = {}
): string {
  return withQuery("/dashboard/learner-progress", {
    view: "delivery",
    class_id: args.classId,
    course_id: args.courseId,
  });
}

export function buildParentGradesHref(
  args: {
    studentId?: string | null;
  } = {}
): string {
  return withQuery("/dashboard/parent-grades", {
    student: args.studentId,
  });
}

export function buildParentResultsHref(
  args: {
    studentId?: string | null;
  } = {}
): string {
  return withQuery("/dashboard/parent-results", {
    student: args.studentId,
  });
}

/** Params carried across the curriculum asset lane (author → timing). */
export const ASSET_LANE_QUERY_KEYS = ["curriculum_id", "course_id"] as const;

export function pickAssetLaneQuery(
  source: URLSearchParams | string
): URLSearchParams {
  const from =
    typeof source === "string" ? new URLSearchParams(source) : source;
  const out = new URLSearchParams();
  for (const key of ASSET_LANE_QUERY_KEYS) {
    const value = from.get(key);
    if (value) out.set(key, value);
  }
  return out;
}

export function mergeAssetLaneHref(
  basePath: string,
  source: URLSearchParams | string
): string {
  const query = pickAssetLaneQuery(source).toString();
  return query ? `${basePath}?${query}` : basePath;
}
