/**
 * The project mark of one learner for one term. Only two facts count: the marks a teacher gave their
 * projects, and the steps their team has finished out of those that go with lessons already taught.
 * Work nobody marked, and work from another term, never becomes a mark.
 */
export type ProjectFacts = {
  /** Marks out of 100 for the projects a teacher marked this term. */
  marked: readonly number[];
  team?: { done: readonly string[]; /** Steps of the weeks already taught. */ due: readonly string[] } | null;
};
export type ProjectMark = { mark: number; words: string };

const average = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0) / list.length;

export function projectMark({ marked, team }: ProjectFacts): ProjectMark | null {
  const parts: number[] = [], words: string[] = [];
  if (marked.length) {
    parts.push(average(marked));
    words.push(marked.length === 1 ? `Marked project: ${Math.round(parts[0])}%` : `${marked.length} marked projects: ${Math.round(parts[0])}%`);
  }
  if (team?.due.length) {
    const finished = team.due.filter((step) => team.done.includes(step)).length;
    parts.push((finished / team.due.length) * 100);
    words.push(`Team finished ${finished} of ${team.due.length} step${team.due.length === 1 ? '' : 's'}`);
  }
  return parts.length ? { mark: Math.round(average(parts)), words: words.join('. ') } : null;
}
