/** What a learner really practised in one round, from the saved cards. The phone only says "I am done". */
export type Reviewed = { card_id: string; confidence_level: number | null; last_reviewed_at: string | null };
const ROUND = 60 * 60_000;

export function roundFrom(rows: readonly Reviewed[], cardsInDeck: number, now: number) {
  const times = rows.flatMap((row) => { const at = Date.parse(row.last_reviewed_at ?? ''); return now - at <= ROUND ? [{ at, known: (row.confidence_level ?? 0) >= 3 }] : []; });
  const seconds = times.length ? Math.round((Math.max(...times.map((one) => one.at)) - Math.min(...times.map((one) => one.at))) / 1000) : 0;
  const known = times.filter((one) => one.known).length;
  // Points are for reading, not tapping: enough cards, and time to think about each one.
  const earns = times.length >= Math.min(5, cardsInDeck) && times.length > 0 && seconds >= (times.length - 1) * 2;
  return { studied: times.length, known, seconds, earns };
}
