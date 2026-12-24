/**
 * Weeks recorded as taught carry a term number but no school year, so last year's First Term
 * would be counted in this year's report. The class plan each row belongs to knows the year.
 */
export const TAUGHT_ROW_YEAR =
  "lesson_plans!curriculum_week_tracking_lesson_plan_id_fkey(academic_terms(academic_year))";

const one = (value: any) => (Array.isArray(value) ? value[0] : value);

export function inSchoolYear(row: any, academicYear: string | null | undefined): boolean {
  const year = one(one(row?.lesson_plans)?.academic_terms)?.academic_year;
  return !year || !academicYear || year === academicYear;
}

/**
 * One line per week for the main curriculum, which every school shares: a week counts as taught
 * once any class has done it, and says how many have.
 */
export function weeksAcrossClasses(rows: readonly any[], academicYear: string | null | undefined): any[] {
  const rank = ['completed', 'in_progress', 'skipped', 'pending'];
  const byWeek = new Map<string, any>();
  for (const { lesson_plans: plan, ...row } of rows) {
    if (!inSchoolYear({ lesson_plans: plan }, academicYear)) continue;
    const key = `${row.term_number}:${row.week_number}`;
    const kept = byWeek.get(key);
    const taught = (kept?.classes_taught ?? 0) + (row.status === 'completed' ? 1 : 0);
    const best = !kept || rank.indexOf(row.status) < rank.indexOf(kept.status) ? row : kept;
    byWeek.set(key, { ...best, teacher_notes: null, classes_taught: taught });
  }
  return [...byWeek.values()];
}

/** How many different weeks have this status, however many classes reached them. */
export function weeksWithStatus(rows: readonly any[], status: string): number {
  return new Set(rows.filter((row) => row.status === status).map((row) => `${row.term_number}:${row.week_number}`)).size;
}
