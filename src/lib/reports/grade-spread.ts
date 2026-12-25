import { automaticResultHasNoEvidence } from "./score";
import { hostSchoolScoreboard } from "@/lib/academic/host-marks";

/** The grade bars on the Publish page, best first. */
export const GRADE_BANDS = [
  { key: "A1", codes: ["A1"], range: "75 and above", passed: true },
  { key: "B2-B3", codes: ["B2", "B3"], range: "65 to 74", passed: true },
  { key: "C4-C6", codes: ["C4", "C5", "C6"], range: "50 to 64", passed: true },
  { key: "D7", codes: ["D7"], range: "45 to 49", passed: false },
  { key: "E8", codes: ["E8"], range: "40 to 44", passed: false },
  { key: "F9", codes: ["F9"], range: "below 40", passed: false },
] as const;

export type GradeBand = (typeof GRADE_BANDS)[number]["key"];

// Older reports carry a single letter.
const SINGLE_LETTER: Record<string, GradeBand> = { A: "A1", B: "B2-B3", C: "C4-C6", D: "D7", E: "E8", F: "F9" };

function scoreOf(report: any): number | null {
  const school = hostSchoolScoreboard(report?.engagement_metrics)?.total?.percent;
  const value = school ?? report?.overall_score;
  return value != null && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
}

/** The bar a report belongs to, or null while it has no real grade yet. */
export function gradeBandOf(report: any): GradeBand | null {
  if (!report?.overall_grade) return null;
  const papers = hostSchoolScoreboard(report.engagement_metrics);
  if (papers && !papers.complete) return null;
  // Same rule as the badge beside the learner's name: a draft filled in with no marks behind it is not a grade.
  // Neither is a draft still at zero, which is a report somebody opened and has not finished.
  if (!report.is_published && (automaticResultHasNoEvidence(report) || !(scoreOf(report)! > 0))) return null;
  const grade = String(report.overall_grade).toUpperCase().trim();
  return GRADE_BANDS.find((band) => (band.codes as readonly string[]).includes(grade))?.key ?? SINGLE_LETTER[grade] ?? null;
}

export type GradeSpread = {
  bars: { key: GradeBand; range: string; count: number }[];
  graded: number;
  waiting: number;
  passed: number;
  average: number | null;
};

/** How the learners in view did, counted once each. */
export function gradeSpread(learnerIds: readonly string[], reports: Readonly<Record<string, any>>): GradeSpread {
  const counts = new Map<GradeBand, number>();
  const scores: number[] = [];
  let graded = 0;
  for (const id of new Set(learnerIds)) {
    const band = gradeBandOf(reports[id]);
    if (!band) continue;
    graded += 1;
    counts.set(band, (counts.get(band) ?? 0) + 1);
    const score = scoreOf(reports[id]);
    if (score != null) scores.push(score);
  }
  return {
    bars: GRADE_BANDS.map(({ key, range }) => ({ key, range, count: counts.get(key) ?? 0 })),
    graded,
    waiting: new Set(learnerIds).size - graded,
    passed: GRADE_BANDS.reduce((sum, band) => sum + (band.passed ? counts.get(band.key) ?? 0 : 0), 0),
    average: scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null,
  };
}
