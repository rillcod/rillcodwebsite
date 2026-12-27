import { normalizeCollectionClass, smartTitleCaseName } from '@/lib/billing/class-grouping';
import { inSection, readRegister } from '@/lib/billing/document-set';
import type { ManualSheetEntry, StatementSection, StatementTerm, StatementTermBucket } from '@/lib/billing/statement-html';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { nameTokenKey, termOfDate } from './extract-finance-rows';
import { financeStore } from './workspace-sync';

/**
 * The learner list: who paid, for one school in one term. Typing, pasting, importing and the portal all
 * write to it, and every paper is made from it. This is the only place that reads or changes it.
 */

export const LIST_CHANGED = 'rillcod-manual-sheet-updated';
export const LIST_TERMS: StatementTerm[] = ['1', '2', '3'];
export const TERM_NAMES: Record<StatementTerm, string> = { '1': '1st Term', '2': '2nd Term', '3': '3rd Term' };

export type SavedList = StatementTermBucket;

const PREFIX = 'rillcod_manual_collection_sheet_';
export const listKey = (schoolId: string, year: string, term: string) => `${PREFIX}${schoolId}_${year}_T${term}`;
export const sessionName = (year: string) => `${year}/${Number(year) + 1}`;
export const listName = (year: string, term: StatementTerm) => `${sessionName(year)} · ${TERM_NAMES[term]}`;
export const addUp = (rows: ManualSheetEntry[]) => rows.reduce((n, r) => n + (Number(r.amount) || 0), 0);

export const newRowId = () => `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** Every open finance screen shows the change at once. */
export function announceListChange(): void {
  window.dispatchEvent(new Event(LIST_CHANGED));
}

export function writeList(schoolId: string, year: string, term: string, rows: ManualSheetEntry[]): void {
  financeStore.setItem(listKey(schoolId, year, term), JSON.stringify(rows));
  announceListChange();
}

export function deleteList(schoolId: string, year: string, term: string): void {
  financeStore.removeItem(listKey(schoolId, year, term));
  // An older copy of the same list would come back in its place.
  financeStore.removeItem(`rillcod_manual_sheet_v1_${schoolId}_${year}_${term}`);
  announceListChange();
}

/** Every saved list of a school that has learners, oldest first. */
export function savedLists(schoolId: string): SavedList[] {
  if (!schoolId || typeof window === 'undefined') return [];
  const out: SavedList[] = [];
  const start = `${PREFIX}${schoolId}_`;
  for (let i = 0; i < localStorage.length; i++) {
    const place = localStorage.key(i)?.startsWith(start) ? localStorage.key(i)!.slice(start.length).match(/^(\d{4})_T([123])$/) : null;
    if (!place) continue;
    const [, year] = place;
    const term = place[2] as StatementTerm;
    const rows = readRegister(schoolId, year, term);
    if (rows.length > 0) out.push({ key: `${year}|${term}`, year, term, label: listName(year, term), rows, totalAmount: addUp(rows) });
  }
  return out.sort((a, b) => a.key.localeCompare(b.key));
}

/** The same lists with only the rows asked for. A list left empty is dropped. */
export function narrowLists(lists: SavedList[], section: StatementSection, search = ''): SavedList[] {
  return lists
    .map((l) => {
      const rows = l.rows.filter((r) => inSection(r.class_label, section) && matchesRow(r, search));
      return { ...l, rows, totalAmount: addUp(rows) };
    })
    .filter((l) => l.rows.length > 0);
}

export function matchesRow(row: ManualSheetEntry, search: string): boolean {
  const q = search.trim().toLowerCase();
  return !q || `${row.full_name} ${row.class_label} ${row.receipt_no} ${row.payment_date ?? ''}`.toLowerCase().includes(q);
}

/** Today for a list of the present term. A past term is left blank, so no wrong date is saved. */
export function usualPaymentDate(year: string, term: string, today = new Date().toISOString().slice(0, 10)): string {
  const now = termOfDate(today);
  return now && now.year === year && now.term === term ? today : '';
}

/** A learner as the portal knows them for one term. */
export interface PortalLearner {
  id: string;
  portal_user_id?: string | null;
  full_name: string;
  grade: string | null;
  section_class: string | null;
  historical_grade?: string | null;
  historical_section?: string | null;
  has_term_report?: boolean;
  /** Paid on the portal in this term */
  existing_receipt_no?: string | null;
  existing_amount?: number | null;
  existing_paid_on?: string | null;
}

export const portalId = (s: PortalLearner) => s.portal_user_id || s.id;

export function portalClass(s: PortalLearner): string {
  const place = resolveReportClassIdentity({
    studentGrade: s.historical_grade || s.grade,
    sectionClass: s.historical_section || s.section_class,
  });
  return normalizeCollectionClass(place.classLabel || place.rawSection || '');
}

/** The one portal learner with this name, or nobody when two learners share it. */
export function portalMatcher(learners: PortalLearner[]): (name: string) => PortalLearner | null {
  const byName = new Map<string, PortalLearner | null>();
  for (const s of learners) {
    const key = nameTokenKey(s.full_name);
    if (!key) continue;
    const had = byName.get(key);
    byName.set(key, had === undefined || (had && portalId(had) === portalId(s)) ? s : null);
  }
  return (name) => byName.get(nameTokenKey(name)) ?? null;
}

export function rowFromPortal(s: PortalLearner, fee: (cls: string) => number, fallbackClass = ''): ManualSheetEntry {
  const cls = portalClass(s) || fallbackClass;
  return {
    uid: newRowId(),
    student_id: portalId(s),
    full_name: s.full_name,
    class_label: cls || '—',
    amount: Number(s.existing_amount) > 0 ? Number(s.existing_amount) : fee(cls),
    receipt_no: s.existing_receipt_no || '',
    payment_date: s.existing_paid_on || '',
    on_system: true,
  };
}

/** Portal learners who are not on the list yet, by their account or their name. */
export function notOnList(rows: ManualSheetEntry[], learners: PortalLearner[]): PortalLearner[] {
  const ids = new Set(rows.map((r) => r.student_id).filter(Boolean));
  const names = new Set(rows.map((r) => nameTokenKey(r.full_name)));
  return learners.filter((s) => !ids.has(portalId(s)) && !ids.has(s.id) && !names.has(nameTokenKey(s.full_name)));
}

/** What the portal's payments of this term would add: new learners, and receipt numbers still blank. */
export function portalPayments(rows: ManualSheetEntry[], learners: PortalLearner[], fee: (cls: string) => number): { rows: ManualSheetEntry[]; added: number; filled: number } {
  const paid = learners.filter((s) => s.existing_receipt_no);
  const match = portalMatcher(paid);
  const byId = new Map(paid.map((s) => [portalId(s), s]));
  let filled = 0;
  const next = rows.map((r) => {
    if (r.receipt_no.trim()) return r;
    const s = (r.student_id && byId.get(r.student_id)) || (r.student_id ? null : match(r.full_name));
    if (!s) return r;
    filled++;
    return {
      ...r,
      student_id: portalId(s),
      on_system: true,
      receipt_no: s.existing_receipt_no!,
      amount: r.amount > 0 ? r.amount : Number(s.existing_amount) || r.amount,
      payment_date: r.payment_date || s.existing_paid_on || '',
    };
  });
  const more = notOnList(rows, paid).map((s) => rowFromPortal(s, fee));
  return { rows: [...next, ...more], added: more.length, filled };
}

/** Neat names and classes, learners joined to their accounts, exact repeats removed. */
export function tidyList(rows: ManualSheetEntry[], learners: PortalLearner[], date: (raw: string) => string): { rows: ManualSheetEntry[]; changed: number; linked: number; removed: number } {
  const match = portalMatcher(learners);
  const seen = new Set<string>();
  const out: ManualSheetEntry[] = [];
  let changed = 0;
  let linked = 0;
  let removed = 0;
  for (const r of rows) {
    const next = {
      ...r,
      full_name: smartTitleCaseName(r.full_name) || r.full_name.trim(),
      class_label: normalizeCollectionClass(r.class_label) || r.class_label || '—',
      receipt_no: (r.receipt_no || '').trim(),
      payment_date: date(r.payment_date || '') || r.payment_date || '',
    };
    const person = r.on_system ? null : match(next.full_name);
    if (person) {
      next.student_id = portalId(person);
      next.full_name = person.full_name;
      next.on_system = true;
      if (next.class_label === '—') next.class_label = portalClass(person) || '—';
      linked++;
    }
    const name = nameTokenKey(next.full_name);
    const same = next.receipt_no ? `${name}|${next.receipt_no.toLowerCase()}` : `${name}|${next.class_label.toLowerCase()}|${Number(next.amount) || 0}|${next.payment_date}`;
    if (name && seen.has(same)) {
      removed++;
      continue;
    }
    seen.add(same);
    if (JSON.stringify(next) !== JSON.stringify({ ...r, payment_date: r.payment_date || '' })) changed++;
    out.push(next);
  }
  return { rows: out, changed, linked, removed };
}
