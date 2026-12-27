/** What a school owner is shown about the school, worked out only from published results. */
export type PublishedResult = { student_id: string | null; report_term: string | null; report_period: string | null; overall_score: number | string | null };
export type TermPoint = { key: string; label: string; learners: number; average: number };

const TERMS = ['first', 'second', 'third'];
const termKey = (r: PublishedResult) => {
  const year = String(r.report_period ?? '').match(/\d{4}/)?.[0];
  const term = TERMS.findIndex((t) => String(r.report_term ?? '').toLowerCase().includes(t));
  return year && term >= 0 ? `${year}-${term + 1}` : '';
};
const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / all.length;

/** One score for each learner in each term, so a learner on two courses counts once. */
function byTerm(results: readonly PublishedResult[]): Map<string, { label: string; scores: Map<string, number> }> {
  const all = new Map<string, { label: string; marks: Map<string, number[]> }>();
  for (const r of results) {
    const key = termKey(r);
    const score = r.overall_score == null || r.overall_score === '' ? NaN : Number(r.overall_score);
    if (!key || !r.student_id || !Number.isFinite(score)) continue;
    const term = all.get(key) ?? { label: `${String(r.report_term).trim()} ${String(r.report_period).trim()}`, marks: new Map() };
    term.marks.set(r.student_id, [...(term.marks.get(r.student_id) ?? []), score]);
    all.set(key, term);
  }
  return new Map([...all].sort(([a], [b]) => a.localeCompare(b)).map(([key, t]) => [key, { label: t.label, scores: new Map([...t.marks].map(([id, m]) => [id, mean(m)])) }]));
}

export function termHistory(results: readonly PublishedResult[], most = 6): TermPoint[] {
  return [...byTerm(results)].map(([key, t]) => ({ key, label: t.label, learners: t.scores.size, average: Math.round(mean([...t.scores.values()])) })).slice(-most);
}

export type Change = { from: string; to: string; learners: number; before: number; after: number; moved: Array<{ id: string; by: number; now: number }> };

/** Last term against the one before, only for learners who have both. Fewer than five says nothing fair. */
export function fairChange(results: readonly PublishedResult[]): Change | null {
  const [before, after] = [...byTerm(results).values()].slice(-2);
  if (!before || !after) return null;
  const both = [...after.scores].filter(([id]) => before.scores.has(id));
  if (both.length < 5) return null;
  return {
    from: before.label, to: after.label, learners: both.length,
    before: Math.round(mean(both.map(([id]) => before.scores.get(id)!))), after: Math.round(mean(both.map(([, s]) => s))),
    moved: both.map(([id, s]) => ({ id, now: Math.round(s), by: Math.round(s) - Math.round(before.scores.get(id)!) })).filter((m) => m.by > 0).sort((a, b) => b.by - a.by),
  };
}

export type Band = { name: string; count: number };
export function scoreBands(scores: ReadonlyArray<number | null>): Band[] {
  const has = scores.filter((s): s is number => s != null);
  return [
    { name: 'Excellent, 75 and above', count: has.filter((s) => s >= 75).length },
    { name: 'Good, 50 to 74', count: has.filter((s) => s >= 50 && s < 75).length },
    { name: 'Needs support, below 50', count: has.filter((s) => s < 50).length },
    { name: 'No result yet', count: scores.length - has.length },
  ];
}

/** The page in one or two sentences, as you would say it to the owner. */
export function schoolHeadline(input: { learners: number; classes: number; history: readonly TermPoint[]; change: Change | null }): string {
  const { learners, classes, history, change } = input;
  const start = `${learners} ${learners === 1 ? 'learner is' : 'learners are'} learning with us in ${classes} ${classes === 1 ? 'class' : 'classes'}.`;
  const last = history.at(-1);
  if (!last) return `${start} Results will show here as soon as they are published.`;
  const result = ` In ${last.label} the average score was ${last.average}%.`;
  if (!change) return start + result;
  const by = change.after - change.before;
  return `${start}${result} The ${change.learners} learners with results in both terms ${by > 0 ? `went up by ${by}` : by < 0 ? `went down by ${-by}` : 'held steady'}.`;
}
