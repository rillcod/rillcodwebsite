/**
 * Is this lesson, exam or piece of homework this term's? Its class plan says so first, then its own term.
 * A plan with no term is a holiday programme, which has no school terms to mix up.
 */
export function belongsToTerm(row: { lesson_plan_id?: string | null; term_id?: string | null }, planTerm: ReadonlyMap<string, string | null>, current: string | null): boolean {
  if (!current) return true;
  const term = row.lesson_plan_id && planTerm.has(row.lesson_plan_id) ? planTerm.get(row.lesson_plan_id) : row.term_id;
  return !term || term === current;
}
