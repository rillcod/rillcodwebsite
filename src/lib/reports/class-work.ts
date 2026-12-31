import { isUnsetScore } from '@/lib/reports/score';

/** A teacher's own judgement in one tap, when there is no exact mark to type. */
export const QUICK_MARKS = [['Strong', 90], ['Good', 75], ['Fair', 60]] as const;

/** Class work a teacher gives. Attendance is not here: the register gives it. */
export type ClassWork = { classwork: unknown; practical: unknown; homework: unknown };

/** How many are still empty. Nought is a mark; empty is not. Homework counts only when it is asked for. */
export const emptyClassWork = (work: ClassWork, askHomework = true) => [work.classwork, work.practical, ...(askHomework ? [work.homework] : [])].filter((mark) => isUnsetScore(mark) || String(mark).trim() === '').length;

/** The same three, read from a saved report. Homework is kept under attendance_score. */
export const classWorkOf = (report: { practical_score?: unknown; attendance_score?: unknown; engagement_metrics?: unknown }): ClassWork => ({
  classwork: (report.engagement_metrics as { classwork_score?: unknown } | null | undefined)?.classwork_score,
  practical: report.practical_score, homework: report.attendance_score,
});
