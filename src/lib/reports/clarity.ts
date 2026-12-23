/**
 * Shared parent-clarity helpers for Rillcod progress reports.
 *
 * Keeps the main Academic Result (out of 100) unmistakable and separates
 * non-academic habits (like Attendance & qualitative ratings) into their own
 * scannable visual strip so parents can read the report in seconds.
 */

export interface HabitBand {
  label: string;
  color: string;
  bg: string;
  dots: number; // 1–5 quick visual indicator
}

export function learningHabitBand(value: number | null | undefined): HabitBand {
  if (value == null || !Number.isFinite(Number(value))) {
    return { label: 'Recorded', color: '#475569', bg: '#f1f5f9', dots: 0 };
  }
  const v = Math.max(0, Math.min(100, Math.round(Number(value))));
  if (v >= 85) return { label: 'Excellent', color: '#047857', bg: '#d1fae5', dots: 5 };
  if (v >= 70) return { label: 'Very Good', color: '#0369a1', bg: '#e0f2fe', dots: 4 };
  if (v >= 55) return { label: 'Good', color: '#4f46e5', bg: '#eef2ff', dots: 3 };
  if (v >= 40) return { label: 'Fair', color: '#b45309', bg: '#fef3c7', dots: 2 };
  return { label: 'Needs Support', color: '#b91c1c', bg: '#fee2e2', dots: 1 };
}

export type ReportMetricKey =
  | 'theory'
  | 'classwork'
  | 'practical'
  | 'assignments'
  | 'attendance'
  | 'assessment';

export interface SplitReportMetrics<T extends { key: ReportMetricKey }> {
  /** Real academic work (Exams, Tests/CA, Practicals, Assignments, Classwork) */
  academic: T[];
  /** Habits / presence indicators kept visually distinct from academic marks */
  habits: T[];
}

/**
 * Display priority order for academic metrics so the 3 core pillars
 * (Tests/CA, Term Examination, Hands-On Practical & Projects) always lead
 * the chart before supporting coursework items.
 */
export const ACADEMIC_METRIC_PRIORITY: Record<ReportMetricKey, number> = {
  assessment: 1,
  theory: 2,
  practical: 3,
  classwork: 4,
  assignments: 5,
  attendance: 6,
};

export function isCorePriorityMetric(key: ReportMetricKey): boolean {
  return key === 'assessment' || key === 'theory' || key === 'practical';
}

/**
 * Separates academic performance bars from attendance/habit indicators and
 * orders academic rows so the 3 core priority metrics (Tests/CA, Examination,
 * Practical/Projects) always appear first in the chart.
 */
export function splitReportMetrics<T extends { key: ReportMetricKey }>(
  items: readonly T[],
): SplitReportMetrics<T> {
  const academic: T[] = [];
  const habits: T[] = [];
  for (const item of items) {
    if (item.key === 'attendance') {
      habits.push(item);
    } else {
      academic.push(item);
    }
  }
  academic.sort((a, b) => ACADEMIC_METRIC_PRIORITY[a.key] - ACADEMIC_METRIC_PRIORITY[b.key]);
  return { academic, habits };
}

export interface ConsolidatedHabitPill {
  label: string;
  value: string;
  badge?: string;
  color: string;
  bg: string;
}

/**
 * Consolidates attendance + any recorded teacher habit notes (Projects,
 * Homework, Class Focus) into one compact, noise-free strip so the report
 * never stacks duplicate habit boxes.
 */
export function buildConsolidatedHabits(input: {
  attendancePercent?: number | null;
  /** "17 of 18 lessons", when the figure came from the class register. */
  attendanceRecord?: string | null;
  projectsNote?: string | null;
  homeworkNote?: string | null;
  focusNote?: string | null;
}): ConsolidatedHabitPill[] {
  const pills: ConsolidatedHabitPill[] = [];
  if (input.attendancePercent != null && Number.isFinite(Number(input.attendancePercent))) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(input.attendancePercent))));
    const band = learningHabitBand(pct);
    pills.push({
      label: 'Attendance',
      value: `${pct}%`,
      badge: input.attendanceRecord || band.label,
      color: band.color,
      bg: band.bg,
    });
  }
  const cleanNote = (v?: string | null) => {
    const s = String(v ?? '').trim();
    return s && s !== '—' && s !== '-' ? s : null;
  };
  const proj = cleanNote(input.projectsNote);
  if (proj) pills.push({ label: 'Projects', value: proj, color: '#4f46e5', bg: '#eef2ff' });
  const hw = cleanNote(input.homeworkNote);
  if (hw) pills.push({ label: 'Homework', value: hw, color: '#0369a1', bg: '#e0f2fe' });
  const focus = cleanNote(input.focusNote);
  if (focus) pills.push({ label: 'Class Focus', value: focus, color: '#047857', bg: '#d1fae5' });
  return pills;
}

export interface BalancedAcademicRow<T> {
  item: T;
  earned: number;
  maxMarks: number;
  percent: number;
}

/**
 * Allocates clean whole-number denominators (`maxMarks`, summing to 100) and
 * clean whole-number earned scores (`earned`, summing to `targetTotal`) using
 * Largest-Remainder apportionment so the printed fractions always add up
 * transparently to the final /100 result with zero awkward decimals or drift.
 */
export function allocateBalancedAcademicScores<
  T extends { value: number; weight: number },
>(items: readonly T[], targetTotal: number): BalancedAcademicRow<T>[] {
  if (items.length === 0) return [];
  const totalTarget = Math.max(0, Math.min(100, Math.round(Number(targetTotal) || 0)));

  // 1. Normalize raw weights to whole-number denominators summing to exactly 100
  const rawWeights = items.map((it) => Math.max(0, Number(it.weight) || 0));
  const rawSum = rawWeights.reduce((a, b) => a + b, 0);
  const exactCaps = rawWeights.map((w) =>
    rawSum > 0 ? (w / rawSum) * 100 : 100 / items.length,
  );
  const caps = exactCaps.map((c) => Math.floor(c));
  const capRem = 100 - caps.reduce((a, b) => a + b, 0);
  const capOrder = exactCaps
    .map((c, idx) => ({ idx, frac: c - Math.floor(c) }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < capRem && i < capOrder.length; i++) {
    caps[capOrder[i].idx] += 1;
  }

  // 2. Compute proportional earned scores capped at each component's maxMarks
  const clampedPcts = items.map((it) => Math.max(0, Math.min(100, Number(it.value) || 0)));
  const rawEarned = items.map((_, i) => (clampedPcts[i] / 100) * caps[i]);
  const rawEarnedSum = rawEarned.reduce((a, b) => a + b, 0);

  // Scale gently to match targetTotal so the whole-number fractions sum exactly to overall
  const scaled = rawEarned.map((e, i) => {
    if (totalTarget === 0) return 0;
    if (rawEarnedSum <= 0) return (caps[i] / 100) * totalTarget;
    return Math.min(caps[i], (e / rawEarnedSum) * totalTarget);
  });

  const earned = scaled.map((s, i) => Math.min(caps[i], Math.floor(s)));
  let diff = totalTarget - earned.reduce((a, b) => a + b, 0);

  if (diff > 0) {
    const order = scaled
      .map((s, idx) => ({ idx, frac: s - Math.floor(s), headroom: caps[idx] - earned[idx] }))
      .sort((a, b) => b.frac - a.frac || b.headroom - a.headroom);
    let guard = 0;
    while (diff > 0 && guard < 200) {
      let progressed = false;
      for (const entry of order) {
        if (diff <= 0) break;
        if (earned[entry.idx] < caps[entry.idx]) {
          earned[entry.idx] += 1;
          diff -= 1;
          progressed = true;
        }
      }
      if (!progressed) break;
      guard++;
    }
  } else if (diff < 0) {
    const order = scaled
      .map((s, idx) => ({ idx, frac: s - Math.floor(s) }))
      .sort((a, b) => a.frac - b.frac);
    let guard = 0;
    while (diff < 0 && guard < 200) {
      let progressed = false;
      for (const entry of order) {
        if (diff >= 0) break;
        if (earned[entry.idx] > 0) {
          earned[entry.idx] -= 1;
          diff += 1;
          progressed = true;
        }
      }
      if (!progressed) break;
      guard++;
    }
  }

  return items.map((item, i) => ({
    item,
    earned: earned[i],
    maxMarks: caps[i],
    percent: caps[i] > 0 ? Math.round((earned[i] / caps[i]) * 100) : 0,
  }));
}

/** Removes a score in brackets, e.g. "strong recall (72%)" becomes "strong recall". */
export function stripBracketedScores(value: string): string {
  return value
    .replace(/\s*\(\s*\d+(?:\.\d+)?\s*(?:%|\/\s*\d+)\s*\)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Lessons attended, in words, when the printed percentage came from the class
 * register. A percentage somebody typed has no lesson count, so none is shown.
 */
export function attendanceRecordText(metrics: unknown): string | null {
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics)) return null;
  const record = metrics as Record<string, unknown>;
  const attended = Number(record.attendance_attended);
  const counted = Number(record.attendance_counted);
  if (record.attendance_attended == null || !Number.isInteger(attended) || !Number.isInteger(counted) || counted < 1 || attended < 0 || attended > counted) return null;
  return `${attended} of ${counted} lesson${counted === 1 ? '' : 's'}`;
}

/** The same two headings on every card style and in the builder. */
export const COMMENT_HEADINGS = { strengths: 'Key Strengths', growth: 'Areas for Growth' } as const;

/**
 * A comment as printed on a card. An empty comment says so: the card must never
 * print praise or advice that no teacher wrote.
 */
export function cardComment(value: string | null | undefined): string {
  return stripBracketedScores(String(value ?? '')) || 'No comment written yet.';
}

/** Slightly smaller words for a long comment, so both comments always fit on one page. */
export function cardCommentFontSize(base: number, ...comments: Array<string | null | undefined>): number {
  const longest = Math.max(0, ...comments.map((text) => String(text ?? '').length));
  if (longest <= 240) return base;
  if (longest <= 340) return base - 0.5;
  if (longest <= 440) return base - 1.5;
  return base - 2.25;
}
