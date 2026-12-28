import { termRank } from './academic-period';

type ScoreReport = {
  report_term?: string | null;
  report_period?: string | null;
  overall_score?: number | string | null;
  theory_score?: number | string | null;
  practical_score?: number | string | null;
};
export type TermAverage = { term: string; Overall: number | null; Theory: number | null; Practical: number | null };


/** Many learners' results as one average for each term, oldest term first. A blank score is left out, not counted as 0. */
export function termAverages(reports: ScoreReport[]): TermAverage[] {
  const terms = new Map<string, { session: string; term: string; rows: ScoreReport[] }>();
  for (const report of reports) {
    const session = (report.report_period ?? '').trim();
    const term = (report.report_term ?? '').trim();
    if (!session && !term) continue;
    const key = `${session}|${term}`;
    const found = terms.get(key) ?? { session, term, rows: [] };
    found.rows.push(report);
    terms.set(key, found);
  }
  const average = (rows: ScoreReport[], field: 'overall_score' | 'theory_score' | 'practical_score') => {
    const scores = rows.map((row) => row[field]).filter((score) => score != null && score !== '').map(Number).filter(Number.isFinite);
    return scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null;
  };
  return [...terms.values()]
    .sort((a, b) => a.session.localeCompare(b.session) || termRank(a.term) - termRank(b.term))
    .map(({ session, term, rows }) => ({
      term: [term, session].filter(Boolean).join(' · '),
      Overall: average(rows, 'overall_score'),
      Theory: average(rows, 'theory_score'),
      Practical: average(rows, 'practical_score'),
    }));
}
