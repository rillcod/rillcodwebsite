import { fetchActionJson } from '@/lib/async-timeout';
import type { Watched } from '@/lib/finance/who-paid';

const AT_ONCE = 6;
export type WatchStart = { schools: Array<{ id: string; name: string }>; now: string; terms: Array<{ key: string; label: string }> };
/** The last answer, kept while the app is open, so coming back shows it at once and it is checked quietly. */
export const lastWatch: { start: WatchStart | null; rows: Map<string, Watched[]> } = { start: null, rows: new Map() };

async function get(params: Record<string, string>) {
  const { response, data } = await fetchActionJson<{ data?: any; error?: string }>(`/api/finance/who-paid?${new URLSearchParams(params)}`, {}, undefined, 45_000);
  if (!response.ok || !data.data) throw new Error(data.error || 'The payments could not be opened. Please try again.');
  return data.data;
}

/** What every school has paid in a term. The Fees page and the Overview both read it here, so they never disagree. */
export async function readWatched(term = ''): Promise<{ start: WatchStart; term: string; rows: Watched[] }> {
  const start: WatchStart = await get({ schools: '1' });
  const wanted = term || start.now;
  lastWatch.start = start;
  // All the schools are asked for together and shown together, so a total on the page is always the whole total.
  const parts: string[] = [];
  for (let i = 0; i < start.schools.length; i += AT_ONCE) parts.push(start.schools.slice(i, i + AT_ONCE).map((s) => s.id).join(','));
  const rows = (await Promise.all(parts.map((watch) => get({ watch, term: wanted })))).flatMap((part) => part.rows as Watched[]);
  lastWatch.rows.set(wanted, rows);
  return { start, term: wanted, rows };
}

/** Schools with somebody to pay, or money already in. The one with most still to hand over comes first. */
export const withMoney = (rows: readonly Watched[]) => rows.filter((r) => r.payers > 0 || r.received > 0)
  .sort((a, b) => b.withSchool - a.withSchool || (b.payers - b.paid) - (a.payers - a.paid) || a.name.localeCompare(b.name));
