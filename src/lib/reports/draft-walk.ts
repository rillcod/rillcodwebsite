/** Going through waiting drafts one after another. The list is kept as it was at the start, so publishing one never loses your place. */
export type DraftStop = { studentId: string; reportId: string; name: string };

export function draftStops(learners: readonly { id: string; full_name?: string | null }[], draftsOf: (id: string) => readonly { id?: string | null }[]): DraftStop[] {
  return learners.flatMap((one) => draftsOf(one.id).flatMap((report) => (report.id ? [{ studentId: one.id, reportId: report.id, name: one.full_name ?? 'Learner' }] : [])));
}

/** The next one still waiting after this place, going back to skipped ones at the end. */
export function nextWaiting(stops: readonly DraftStop[], at: string | null, isWaiting: (reportId: string) => boolean): DraftStop | null {
  const here = stops.findIndex((stop) => stop.reportId === at);
  const later = [...stops.slice(here + 1), ...stops.slice(0, Math.max(0, here))];
  return later.find((stop) => isWaiting(stop.reportId)) ?? null;
}

/** Drafts left in other terms, most first. */
export function draftsElsewhere(rows: readonly { report_term: string | null; report_period: string | null }[], shown: { term: string; year: string } | null): Array<{ term: string; year: string; count: number }> {
  const terms = new Map<string, { term: string; year: string; count: number }>();
  for (const row of rows) {
    const term = row.report_term?.trim(), year = row.report_period?.trim();
    if (!term || !year || (term === shown?.term && year === shown?.year)) continue;
    const found = terms.get(`${term}|${year}`) ?? { term, year, count: 0 };
    found.count += 1; terms.set(`${term}|${year}`, found);
  }
  return [...terms.values()].sort((a, b) => b.count - a.count || b.year.localeCompare(a.year));
}
