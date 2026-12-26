/**
 * One rule for "is this exam score finished?".
 * A paper with written answers still to mark carries only its objective marks, so it must
 * never reach a result as if it were the whole score.
 */
const FINISHED = new Set(['completed', 'passed', 'failed', 'graded', 'submitted', 'auto_submitted', 'timed_out']);

type Sitting = { status?: unknown; needs_grading?: unknown } | null | undefined;

export function waitsForMarking(sitting: Sitting): boolean {
  return sitting?.needs_grading === true || String(sitting?.status ?? '').toLowerCase() === 'pending_grading';
}

export function isFinalCbtScore(sitting: Sitting): boolean {
  return !waitsForMarking(sitting) && FINISHED.has(String(sitting?.status ?? '').toLowerCase());
}

/** Work belongs to a term by its own label, or by its date when it was never labelled. */
export function isInTerm(
  work: { term_id?: unknown; metadata?: unknown } | null | undefined,
  at: unknown,
  term: { id: string; start_date?: string | null; end_date?: string | null } | null,
): boolean {
  if (!term) return true;
  const meta = work?.metadata && typeof work.metadata === 'object' ? (work.metadata as Record<string, unknown>) : {};
  const label = work?.term_id || meta.term_id;
  if (label) return label === term.id;
  const day = String(at ?? '').slice(0, 10);
  if (!day || !term.start_date || !term.end_date) return false;
  return day >= term.start_date.slice(0, 10) && day <= term.end_date.slice(0, 10);
}
