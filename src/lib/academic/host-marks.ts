/**
 * Central plug for compulsory school papers on the Rillcod record.
 *
 * First Test, Second Test and Examination each use the total the teacher set
 * for that paper. Those marks add together. Classwork, assignments and
 * projects sit beside that total on the same progress report — they complete
 * the picture; they are not mixed into it.
 */

import { parseScoreAuthority } from "@/lib/reports/complement";
import { isFinalCbtScore } from "@/lib/cbt/final-score";

export type HostAssessmentKind = "first_test" | "second_test" | "examination";

export const ALL_HOST_ASSESSMENT_KINDS: readonly HostAssessmentKind[] = [
  "first_test",
  "second_test",
  "examination",
] as const;

export function parseHostAssessmentKind(value: unknown): HostAssessmentKind | null {
  return value === "first_test" || value === "second_test" || value === "examination"
    ? value
    : null;
}

/**
 * Resolve which school papers were conducted for this record (e.g. all 3 papers,
 * 1st Test + Exam, Exam only, or 1st Test only). Defaults to all 3 when unset.
 */
export function parseActiveHostPapers(value: unknown): HostAssessmentKind[] {
  const rawList = Array.isArray(value)
    ? value
    : value && typeof value === "object" && !Array.isArray(value) && Array.isArray((value as Record<string, unknown>).active_papers)
      ? ((value as Record<string, unknown>).active_papers as unknown[])
      : null;
  if (!rawList) return [...ALL_HOST_ASSESSMENT_KINDS];
  const valid = new Set(
    rawList.map(parseHostAssessmentKind).filter((k): k is HostAssessmentKind => k !== null),
  );
  if (valid.size === 0) return [...ALL_HOST_ASSESSMENT_KINDS];
  return ALL_HOST_ASSESSMENT_KINDS.filter((kind) => valid.has(kind));
}

/** Infer which papers were actually recorded when at least one mark is entered. */
export function inferRecordedHostPapers(papers: HostPaperMarks): HostAssessmentKind[] {
  return ALL_HOST_ASSESSMENT_KINDS.filter((kind) => !!papers[kind]);
}

export function hostAssessmentKindFromExam(exam: {
  title?: unknown;
  metadata?: unknown;
}): HostAssessmentKind | null {
  const metadata =
    exam.metadata && typeof exam.metadata === "object" && !Array.isArray(exam.metadata)
      ? (exam.metadata as Record<string, unknown>)
      : {};
  const tagged = parseHostAssessmentKind(metadata.host_assessment);
  if (tagged) return tagged;
  const title = String(exam.title ?? "").trim();
  if (/\b(second\s*test|2nd\s*test|second\s*ca|2nd\s*ca|ca\s*2|test\s*2)\b/i.test(title)) {
    return "second_test";
  }
  if (/\b(first\s*test|1st\s*test|first\s*ca|1st\s*ca|ca\s*1|test\s*1|mid[-\s]?term)\b/i.test(title)) {
    return "first_test";
  }
  if (/\b(examination|final\s*exam|term\s*\d*\s*exam|end\s*of\s*term\s*exam|cbt\s*exam|exam)\b/i.test(title)) {
    return "examination";
  }
  const examType = String(metadata.exam_type ?? "").toLowerCase();
  if (examType === "examination" || examType === "exam") return "examination";
  if (examType === "first_test" || examType === "ca1") return "first_test";
  if (examType === "second_test" || examType === "ca2") return "second_test";
  return null;
}

/** Hint only when a new paper has no questions yet. Never a lock. */
export const SUGGESTED_HOST_PAPER_MAX: Record<HostAssessmentKind, number> = {
  first_test: 20,
  second_test: 20,
  examination: 60,
};

export interface HostPaperScalePreset {
  id: string;
  label: string;
  papers: HostAssessmentKind[];
  maxByKind: Partial<Record<HostAssessmentKind, number>>;
}

/**
 * Common Nigerian school paper splits so teachers can switch a class/report
 * between 20/20/60, 15/15/70, 30/70, 40/60, or Exam-only 100 in one tap.
 */
export const HOST_PAPER_SCALE_PRESETS: readonly HostPaperScalePreset[] = [
  {
    id: "20_20_60",
    label: "20 + 20 + 60",
    papers: ["first_test", "second_test", "examination"],
    maxByKind: { first_test: 20, second_test: 20, examination: 60 },
  },
  {
    id: "15_15_70",
    label: "15 + 15 + 70",
    papers: ["first_test", "second_test", "examination"],
    maxByKind: { first_test: 15, second_test: 15, examination: 70 },
  },
  {
    id: "30_70",
    label: "30 CA + 70 Exam",
    papers: ["first_test", "examination"],
    maxByKind: { first_test: 30, examination: 70 },
  },
  {
    id: "40_60",
    label: "40 CA + 60 Exam",
    papers: ["first_test", "examination"],
    maxByKind: { first_test: 40, examination: 60 },
  },
  {
    id: "exam_100",
    label: "Exam 100",
    papers: ["examination"],
    maxByKind: { examination: 100 },
  },
] as const;

/** @deprecated Use SUGGESTED_HOST_PAPER_MAX — paper totals are teacher-set. */
export const HOST_PAPER_MAX = SUGGESTED_HOST_PAPER_MAX;

export const HOST_TOTAL_MAX = 100;

export type HostMark = {
  earned: number;
  max: number;
  percent: number;
};

export type HostPaperMarks = Record<HostAssessmentKind, HostMark | null>;


export function hostPaperLabel(kind: HostAssessmentKind): string {
  if (kind === "examination") return "Examination";
  if (kind === "second_test") return "Second Test";
  return "First Test";
}

export function paperTotalFromQuestions(
  questions?: Array<{ points?: unknown }> | null,
): number | null {
  if (!questions?.length) return null;
  const total = questions.reduce((sum, question) => sum + (Number(question.points) || 0), 0);
  return total > 0 ? Math.round(total) : null;
}

export function hostMaxFromExam(exam: {
  metadata?: unknown;
  cbt_questions?: Array<{ points?: unknown }> | null;
}): number | null {
  const rec =
    exam.metadata && typeof exam.metadata === "object" && !Array.isArray(exam.metadata)
      ? (exam.metadata as Record<string, unknown>)
      : {};
  const tagged = Number(rec.host_max);
  if (Number.isFinite(tagged) && tagged > 0) return Math.round(tagged);
  return paperTotalFromQuestions(exam.cbt_questions);
}

export function hostMaxForKind(
  kind: HostAssessmentKind,
  metadata?: unknown,
): number | null {
  void kind;
  return hostMaxFromExam({ metadata });
}

export function markFromEarned(earned: unknown, max: unknown): HostMark | null {
  const ceiling = Number(max);
  const value = Number(earned);
  if (!Number.isFinite(ceiling) || ceiling <= 0 || !Number.isFinite(value)) return null;
  const safeMax = Math.round(ceiling);
  const safeEarned = Math.max(0, Math.min(safeMax, Math.round(value)));
  return {
    earned: safeEarned,
    max: safeMax,
    percent: Math.round((safeEarned / safeMax) * 100),
  };
}

export function markFromPercent(percent: unknown, max: unknown): HostMark | null {
  const score = Number(percent);
  const ceiling = Number(max);
  if (!Number.isFinite(score) || !Number.isFinite(ceiling) || ceiling <= 0) return null;
  const safeMax = Math.round(ceiling);
  const safePercent = Math.max(0, Math.min(100, Math.round(score)));
  return markFromEarned(Math.round((safePercent * safeMax) / 100), safeMax);
}

export function formatHostMark(mark: HostMark | null | undefined): string {
  if (!mark) return "—";
  return `${mark.earned}/${mark.max}`;
}

export function formatHostTotalWithPercent(mark: HostMark | null | undefined): string {
  if (!mark || mark.max <= 0) return "—";
  // Papers show their marks; the total is always a plain percentage.
  return `${Math.round((mark.earned / mark.max) * 100)}%`;
}

export function parsePaperMarkAnswers(answers: unknown): HostMark | null {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return null;
  const rec = answers as Record<string, unknown>;
  if (rec.capture !== "paper") return null;
  return markFromEarned(rec.earned, rec.max);
}

/**
 * Hall entry is marks against the teacher’s paper total.
 * A value above that total is treated as a leftover 0–100 percent.
 */
export function parseHallMarkInput(
  row: { earned?: unknown; score?: unknown; max?: unknown },
  defaultMax: number,
): HostMark | null {
  const rawMax = Number(row.max ?? defaultMax);
  if (!Number.isInteger(rawMax) || rawMax <= 0) return null;
  const max = rawMax;
  if (row.earned != null && row.earned !== "") {
    const earned = Number(row.earned);
    // Hall entry is an authoritative school mark. Never turn a typing error
    // such as 25/20 into 20/20 behind the teacher's back.
    if (!Number.isInteger(earned) || earned < 0 || earned > max) return null;
    return {
      earned,
      max,
      percent: Math.round((earned / max) * 100),
    };
  }
  const raw = Number(row.score);
  if (!Number.isFinite(raw)) return null;
  if (raw <= max) return markFromEarned(raw, max);
  return markFromPercent(raw, max);
}

/** Human-readable validation for a mark sheet input. Empty means not entered. */
export function hallMarkDraftError(value: unknown, max: unknown): string | null {
  if (String(value ?? "").trim() === "") return null;
  const ceiling = Number(max);
  if (!Number.isInteger(ceiling) || ceiling <= 0) return "Set a valid paper total first.";
  const earned = Number(value);
  if (!Number.isFinite(earned)) return "Enter a number.";
  if (!Number.isInteger(earned)) return "Enter a whole-number mark.";
  if (earned < 0 || earned > ceiling) return `Enter a mark from 0 to ${ceiling}.`;
  return null;
}

export function emptyHostPaperMarks(): HostPaperMarks {
  return { first_test: null, second_test: null, examination: null };
}

export type HostPaperExamIds = Record<HostAssessmentKind, string | null>;

export function emptyHostPaperExamIds(): HostPaperExamIds {
  return { first_test: null, second_test: null, examination: null };
}

export type HostPaperExamRef = {
  id?: unknown;
  title?: unknown;
  metadata?: unknown;
  class_id?: unknown;
  course_id?: unknown;
  created_at?: unknown;
  end_time?: unknown;
};

function hostPaperExamScopeRank(
  exam: HostPaperExamRef,
  classId?: string | null,
  courseId?: string | null,
): number {
  const examClass = exam.class_id ? String(exam.class_id) : "";
  const examCourse = exam.course_id ? String(exam.course_id) : "";
  if (classId && courseId && examClass === classId && examCourse === courseId) return 4;
  if (classId && examClass === classId) return 3;
  if (courseId && examCourse === courseId) return 2;
  return 1;
}

/** Pick the class/course paper for each host assessment. Newest wins at the same scope. */
export function pickHostPaperExamIds(
  exams: HostPaperExamRef[],
  scope: { classId?: string | null; courseId?: string | null } = {},
): HostPaperExamIds {
  const picked = emptyHostPaperExamIds();
  const seen = new Map<HostAssessmentKind, { id: string; rank: number; at: number }>();
  for (const exam of exams) {
    const kind = hostAssessmentKindFromExam(exam);
    const id = String(exam.id ?? "").trim();
    if (!kind || !id) continue;
    const rank = hostPaperExamScopeRank(exam, scope.classId, scope.courseId);
    const at =
      new Date(String(exam.created_at ?? exam.end_time ?? 0)).getTime() || 0;
    const previous = seen.get(kind);
    if (previous && (previous.rank > rank || (previous.rank === rank && previous.at >= at))) {
      continue;
    }
    seen.set(kind, { id, rank, at });
    picked[kind] = id;
  }
  return picked;
}

export function mergeHostPaperExamIds(
  preferred: HostPaperExamIds,
  fallback: HostPaperExamIds,
): HostPaperExamIds {
  return {
    first_test: preferred.first_test ?? fallback.first_test,
    second_test: preferred.second_test ?? fallback.second_test,
    examination: preferred.examination ?? fallback.examination,
  };
}

export function hostPapersComplete(
  papers: HostPaperMarks,
  activePapers?: readonly HostAssessmentKind[] | null,
): boolean {
  const required = activePapers && activePapers.length > 0 ? activePapers : ALL_HOST_ASSESSMENT_KINDS;
  return required.length > 0 && required.every((kind) => Boolean(papers[kind]));
}

export function hostMarksFromCbtSessions(
  rows: Array<{
    score?: unknown;
    status?: unknown;
    needs_grading?: unknown;
    answers?: unknown;
    end_time?: unknown;
    cbt_exams?: { title?: unknown; metadata?: unknown } | null;
  }>,
): HostPaperMarks {
  const picked = emptyHostPaperMarks();
  const seen = new Map<HostAssessmentKind, { mark: HostMark; at: number }>();
  for (const row of rows) {
    const kind = hostAssessmentKindFromExam(row.cbt_exams ?? {});
    if (!kind) continue;
    // Objective marks alone are not the paper's score while written answers wait.
    if (!isFinalCbtScore(row)) continue;
    const taggedMax = hostMaxFromExam({ metadata: row.cbt_exams?.metadata });
    const fromPaper = parsePaperMarkAnswers(row.answers);
    const mark =
      fromPaper ??
      (taggedMax ? markFromPercent(row.score, taggedMax) : markFromPercent(row.score, 100));
    if (!mark) continue;
    const at = new Date(String(row.end_time ?? 0)).getTime() || 0;
    const previous = seen.get(kind);
    if (
      previous &&
      (previous.mark.percent > mark.percent ||
        (previous.mark.percent === mark.percent && previous.at >= at))
    ) {
      continue;
    }
    seen.set(kind, { mark, at });
    picked[kind] = mark;
  }
  return picked;
}

export function hostSchoolTotal(
  papers: HostPaperMarks,
  activePapers?: readonly HostAssessmentKind[] | null,
): HostMark | null {
  const kinds = activePapers && activePapers.length > 0 ? activePapers : ALL_HOST_ASSESSMENT_KINDS;
  const present = kinds
    .map((kind) => papers[kind])
    .filter((mark): mark is HostMark => !!mark);
  if (present.length === 0) return null;
  const earned = present.reduce((sum, mark) => sum + mark.earned, 0);
  const max = present.reduce((sum, mark) => sum + mark.max, 0);
  return markFromEarned(earned, max);
}

export function hostTestsCombined(papers: HostPaperMarks): HostMark | null {
  return hostSchoolTotal({
    first_test: papers.first_test,
    second_test: papers.second_test,
    examination: null,
  });
}

export function hostAssessmentMetricFields(
  papers: HostPaperMarks,
  activePapers?: readonly HostAssessmentKind[] | null,
) {
  const scopedKinds = activePapers && activePapers.length > 0
    ? ALL_HOST_ASSESSMENT_KINDS.filter((kind) => activePapers.includes(kind))
    : null;
  const effectivePapers: HostPaperMarks = scopedKinds
    ? {
      first_test: scopedKinds.includes("first_test") ? papers.first_test : null,
      second_test: scopedKinds.includes("second_test") ? papers.second_test : null,
      examination: scopedKinds.includes("examination") ? papers.examination : null,
    }
    : papers;
  const total = hostSchoolTotal(effectivePapers, scopedKinds);
  return {
    ...(scopedKinds ? { active_papers: scopedKinds } : {}),
    first_test_score: effectivePapers.first_test?.percent ?? null,
    second_test_score: effectivePapers.second_test?.percent ?? null,
    examination_score: effectivePapers.examination?.percent ?? null,
    first_test_earned: effectivePapers.first_test?.earned ?? null,
    second_test_earned: effectivePapers.second_test?.earned ?? null,
    examination_earned: effectivePapers.examination?.earned ?? null,
    first_test_max: effectivePapers.first_test?.max ?? null,
    second_test_max: effectivePapers.second_test?.max ?? null,
    examination_max: effectivePapers.examination?.max ?? null,
    host_total_earned: total?.earned ?? null,
    host_total_max: total?.max ?? null,
    host_total_percent: total?.percent ?? null,
  };
}

export const HOST_PAPER_METRIC_KEYS = [
  'first_test_score',
  'second_test_score',
  'examination_score',
  'first_test_earned',
  'second_test_earned',
  'examination_earned',
  'first_test_max',
  'second_test_max',
  'examination_max',
  'host_total_earned',
  'host_total_max',
  'host_total_percent',
] as const;

function metricsRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Read stored hall marks. Empty CBT / optional-evidence saves must not invent these. */
export function hostPapersFromMetrics(metrics: unknown): HostPaperMarks {
  const rec = metricsRecord(metrics);
  return {
    first_test: markFromStored(rec, 'first_test'),
    second_test: markFromStored(rec, 'second_test'),
    examination: markFromStored(rec, 'examination'),
  };
}

/** Keep a stored paper unless the incoming save has a real mark for that paper. */
export function mergeHostPaperMarks(stored: HostPaperMarks, incoming: HostPaperMarks): HostPaperMarks {
  return {
    first_test: incoming.first_test ?? stored.first_test,
    second_test: incoming.second_test ?? stored.second_test,
    examination: incoming.examination ?? stored.examination,
  };
}

/** Everything on the report except the test and exam marks. Only for a teacher who cleared them on purpose. */
export function withoutHostPapers(stored: unknown): Record<string, unknown> {
  const rest = { ...metricsRecord(stored) };
  for (const key of HOST_PAPER_METRIC_KEYS) delete rest[key];
  delete rest.active_papers;
  return rest;
}

/**
 * Classwork, assignments and projects may change. First Test, Second Test and
 * Examination stay unless this save actually carries a mark for that paper.
 */
export function mergeHostSchoolMetrics(stored: unknown, incoming: unknown): Record<string, unknown> {
  const storedRec = metricsRecord(stored);
  const incomingRec = metricsRecord(incoming);
  const merged = { ...storedRec, ...incomingRec };

  const hasIncomingPaperKeys =
    Array.isArray(incomingRec.active_papers) ||
    HOST_PAPER_METRIC_KEYS.some((key) => key in incomingRec);
  if (parseScoreAuthority(merged) !== 'host_school' && !hasIncomingPaperKeys) return merged;

  const hasIncomingScope = Array.isArray(incomingRec.active_papers) && incomingRec.active_papers.length > 0;
  const hasStoredScope = Array.isArray(storedRec.active_papers) && storedRec.active_papers.length > 0;
  const activeKinds = hasIncomingScope
    ? parseActiveHostPapers(incomingRec)
    : hasStoredScope
      ? parseActiveHostPapers(storedRec)
      : undefined;

  const storedPapers = hostPapersFromMetrics(storedRec);
  const incomingPapers = hostPapersFromMetrics(incomingRec);
  const anyIncomingEarned = Boolean(
    incomingPapers.first_test || incomingPapers.second_test || incomingPapers.examination,
  );
  // If incoming explicitly specifies active_papers or saves paper marks with an explicit clear,
  // respect removals (e.g. switching 3-paper -> 30/70 or clearing one paper) while keeping
  // stored hall marks intact when an optional-evidence-only save carries no paper marks.
  const activeSet = activeKinds ? new Set(activeKinds) : null;
  const resolvePaper = (kind: HostAssessmentKind, earnedKey: string): HostMark | null => {
    if (activeSet && hasIncomingScope && !activeSet.has(kind)) return null;
    if (incomingPapers[kind]) return incomingPapers[kind];
    if (anyIncomingEarned) {
      if (earnedKey in incomingRec && incomingRec[earnedKey] === null) return null;
      if (hasIncomingScope) return null;
    }
    return storedPapers[kind];
  };

  const papers: HostPaperMarks = {
    first_test: resolvePaper("first_test", "first_test_earned"),
    second_test: resolvePaper("second_test", "second_test_earned"),
    examination: resolvePaper("examination", "examination_earned"),
  };

  for (const key of HOST_PAPER_METRIC_KEYS) {
    delete merged[key];
  }
  delete merged.active_papers;
  return { ...merged, ...hostAssessmentMetricFields(papers, activeKinds) };
}

function markFromStored(
  metrics: Record<string, unknown>,
  kind: HostAssessmentKind,
): HostMark | null {
  const earnedKey =
    kind === "first_test"
      ? "first_test_earned"
      : kind === "second_test"
        ? "second_test_earned"
        : "examination_earned";
  const maxKey =
    kind === "first_test"
      ? "first_test_max"
      : kind === "second_test"
        ? "second_test_max"
        : "examination_max";
  const percentKey =
    kind === "first_test"
      ? "first_test_score"
      : kind === "second_test"
        ? "second_test_score"
        : "examination_score";
  return (
    markFromEarned(metrics[earnedKey], metrics[maxKey]) ||
    markFromPercent(metrics[percentKey], metrics[maxKey])
  );
}

export type HostSchoolScoreboard = {
  papers: Array<{ kind: HostAssessmentKind; label: string; mark: HostMark | null }>;
  activeKinds: HostAssessmentKind[];
  total: HostMark | null;
  complete: boolean;
};

export function hostSchoolScoreboard(metrics: unknown): HostSchoolScoreboard | null {
  const rec =
    metrics && typeof metrics === "object" && !Array.isArray(metrics)
      ? (metrics as Record<string, unknown>)
      : {};
  const hasRecordedPapers =
    rec.first_test_earned != null ||
    rec.second_test_earned != null ||
    rec.examination_earned != null;
  if (parseScoreAuthority(metrics) !== "host_school" && !hasRecordedPapers) return null;
  const hasExplicitScope = Array.isArray(rec.active_papers) && rec.active_papers.length > 0;
  const activeKinds = parseActiveHostPapers(rec);
  const allMarks: HostPaperMarks = {
    first_test: markFromStored(rec, "first_test"),
    second_test: markFromStored(rec, "second_test"),
    examination: markFromStored(rec, "examination"),
  };
  const displayKinds = hasExplicitScope && activeKinds.length < 3
    ? activeKinds
    : [...ALL_HOST_ASSESSMENT_KINDS];
  const papers = displayKinds.map((kind) => ({
    kind,
    // With only one test beside the exam, that mark covers all the tests taken.
    label: kind === "first_test" && displayKinds.length === 2 && displayKinds.includes("examination") ? "Tests" : hostPaperLabel(kind),
    mark: allMarks[kind],
  }));
  const derivedTotal = hostSchoolTotal(allMarks, activeKinds);
  const storedTotal =
    markFromEarned(rec.host_total_earned, rec.host_total_max) ||
    markFromPercent(rec.host_total_percent, rec.host_total_max);
  // The paper rows are authoritative. A stored total is only a fallback for
  // older records that predate individual paper persistence.
  const total = derivedTotal || storedTotal;
  return {
    papers,
    activeKinds,
    total,
    complete: hostPapersComplete(allMarks, activeKinds),
  };
}

export function parentFacingOverall(input: {
  overallScore?: unknown;
  engagementMetrics?: unknown;
}): number {
  const board = hostSchoolScoreboard(input.engagementMetrics);
  if (board) return board.total?.percent ?? 0;
  const overall = Number(input.overallScore);
  return Number.isFinite(overall) ? overall : 0;
}

export function hostLearningEvidence(report: {
  practical_score?: unknown;
  attendance_score?: unknown;
  participation_score?: unknown;
  engagement_metrics?: unknown;
}) {
  const metrics =
    report.engagement_metrics &&
      typeof report.engagement_metrics === "object" &&
      !Array.isArray(report.engagement_metrics)
      ? (report.engagement_metrics as Record<string, unknown>)
      : {};
  const num = (value: unknown) => {
    const n = Number(value);
    return value == null || !Number.isFinite(n) ? null : Math.max(0, Math.min(100, Math.round(n)));
  };
  return {
    classwork: num(metrics.classwork_score),
    practical: num(report.practical_score),
    assignments: num(report.attendance_score),
    attendance: num(report.participation_score),
  };
}
