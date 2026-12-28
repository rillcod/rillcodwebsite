import { termOfDate } from '@/lib/finance/extract-finance-rows';
import { extractSchoolTermFromMetadata, liveSchoolTermRef } from '@/lib/finance/school-term';

/** Every bill, receipt and payment belongs to one term, so one term's money is never counted in another. A key looks like 2026-1. */
type Bill = { metadata?: unknown; created_at?: string | null };

/** The term written on the bill. An old bill with none belongs to the term it was made in. */
export function billTerm(bill: Bill): string | null {
  const said = extractSchoolTermFromMetadata(bill.metadata);
  return said ? `${said.academicYear}-${said.termNumber}` : dateTerm(bill.created_at);
}
export function dateTerm(on: string | null | undefined): string | null {
  const at = on ? termOfDate(String(on).slice(0, 10)) : null;
  return at && `${at.year}-${at.term}`;
}
export const thisTerm = (now = new Date()): string => { const live = liveSchoolTermRef(now); return `${live.academicYear}-${live.termNumber}`; };
export function termName(key: string): string {
  const [year, term] = key.split('-');
  return `${['First', 'Second', 'Third'][Number(term) - 1]} Term ${year}/${Number(year) + 1}`;
}
/** Newest first, with this term always there. */
export function termsOf(bills: readonly Bill[], now = thisTerm()): Array<{ key: string; name: string; count: number }> {
  const count = new Map<string, number>([[now, 0]]);
  for (const bill of bills) { const key = billTerm(bill); if (key) count.set(key, (count.get(key) ?? 0) + 1); }
  return [...count].sort(([a], [b]) => b.localeCompare(a)).map(([key, n]) => ({ key, name: termName(key), count: n }));
}
