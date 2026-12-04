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
 * Separates academic performance bars from attendance/habit indicators so
 * parents immediately see the /100 academic breakdown without over-splitting.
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
  return { academic, habits };
}
