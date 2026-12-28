import { classifyBillingSection } from '@/lib/billing/class-grouping';
import { financeStore } from '@/lib/finance/workspace-sync';
import { joinPrintableDocuments } from '@/lib/billing/join-documents';
import {
  buildStatementHtml,
  type ManualSheetEntry,
  type SheetBankAccount,
  type StatementInput,
  type StatementSection,
  type StatementTerm,
  type StatementTermBucket,
} from '@/lib/billing/statement-html';

/**
 * The three papers a school gets for a term, made from the same register rows:
 *   SBS — account statement, CS — collection schedule (learner list), SET — settlement.
 * They are shown, printed and saved together; each is still saved as its own document.
 */

export type SetRole = 'statement' | 'schedule';

export interface SetSource {
  schoolId: string;
  schoolName: string;
  academicYear: string;
  terms: StatementTerm[];
  section: StatementSection;
  currency: string;
  preparedBy: string;
  logoSrc: string;
  bankAccounts: SheetBankAccount[];
}

const TERM_WORDS: Record<StatementTerm, string> = { '1': 'First Term', '2': 'Second Term', '3': 'Third Term' };
const registerKey = (schoolId: string, year: string, term: string) => `rillcod_manual_collection_sheet_${schoolId}_${year}_T${term}`;
const sum = (rows: ManualSheetEntry[]) => rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);

export function inSection(classLabel: string, section: StatementSection): boolean {
  if (section === 'all') return true;
  const own = classifyBillingSection(classLabel || '');
  return section === 'secondary' ? own !== 'primary' : own === section;
}

/** Every saved register row of one term, all sections. */
export function readRegister(schoolId: string, year: string, term: string): ManualSheetEntry[] {
  try {
    const rows = JSON.parse(localStorage.getItem(registerKey(schoolId, year, term)) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export function readTermBuckets(src: Pick<SetSource, 'schoolId' | 'academicYear' | 'terms' | 'section'>): StatementTermBucket[] {
  const y = Number(src.academicYear);
  return src.terms
    .map((term) => {
      const rows = readRegister(src.schoolId, src.academicYear, term).filter((r) => inSection(r.class_label, src.section));
      return { key: `${src.academicYear}|${term}`, year: src.academicYear, term, label: `${y}/${y + 1} · ${TERM_WORDS[term]}`, rows, totalAmount: sum(rows) };
    })
    .filter((b) => b.rows.length > 0);
}

function readPrices(schoolId: string): { unitPrice?: string; rillcodPct?: string; showSplit?: boolean; keep?: number } {
  try {
    return JSON.parse(localStorage.getItem(`rillcod_manual_sheet_pricing_${schoolId}`) || '{}') ?? {};
  } catch {
    return {};
  }
}

/** How the school's money is shared, as the office saved it under Who has paid → Price and sharing. Null until it is saved there. */
export function schoolSplit(schoolId: string): { pct: number; keep: number } | null {
  const { keep, rillcodPct } = readPrices(schoolId);
  return keep == null || rillcodPct == null ? null : { keep: Number(keep) || 0, pct: Number(rillcodPct) || 0 };
}

/** Keeps the school's one price in step when the split of all its terms is changed on the papers. */
export function saveSchoolSplit(schoolId: string, { pct, keep }: { pct: number; keep: number }): void {
  const now = schoolSplit(schoolId);
  if (now?.pct === pct && now.keep === keep) return;
  financeStore.setItem(`rillcod_manual_sheet_pricing_${schoolId}`, JSON.stringify({ ...readPrices(schoolId), keep, rillcodPct: String(pct) }));
}

/** Rillcod's part of saved lists, with the split each sheet uses. Null when a sheet has no split yet. */
export function rillcodPartOf(schoolId: string, lists: ReadonlyArray<{ year: string; term: string; rows: ReadonlyArray<Pick<ManualSheetEntry, 'class_label' | 'amount'>> }>): number | null {
  const read = (key: string): Record<string, unknown> | null => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
  const price = schoolSplit(schoolId), usual = read(`rillcod_special_settlement_template_${schoolId}`);
  let part = 0;
  for (const l of lists) for (const section of ['primary', 'junior_secondary', 'senior_secondary'] as const) {
    const rows = l.rows.filter((r) => inSection(r.class_label, section));
    if (!rows.length) continue;
    const sheet = read(`rillcod_special_settlement_${schoolId}_${l.year}_${section === 'primary' ? 'primary' : 'secondary'}`) ?? usual ?? {};
    const pct = sheet.rillcodPct ?? price?.pct, kept = (section === 'senior_secondary' ? sheet.sssFacilitiesPerPupil : null) ?? sheet.facilitiesPerPupil ?? price?.keep;
    if (pct == null || kept == null) return null;
    const keep = sheet.enableDeduction === false ? 0 : Number(kept) || 0;
    part += Math.round((Math.max(0, rows.reduce((n, r) => n + (Number(r.amount) || 0), 0) - keep * rows.length) * (Number(pct) || 0)) / 100);
  }
  return part;
}

/** How this school likes its papers. The usual look stays until somebody changes it. */
export interface PaperLayout {
  totals: StatementInput['summaryPlacement'];
  order: StatementInput['groupOrder'];
  pagePerTerm: boolean;
  bySection: boolean;
  showSplit: boolean;
  rillcodPct: string;
}

const layoutKey = (schoolId: string) => `rillcod_paper_layout_${schoolId}`;

export function readLayout(schoolId: string): PaperLayout {
  let own: Partial<PaperLayout> = {};
  try { own = JSON.parse(localStorage.getItem(layoutKey(schoolId)) || '{}') ?? {}; } catch { /* the usual look */ }
  const prices = readPrices(schoolId);
  return {
    totals: 'embedded', order: 'term_section', pagePerTerm: false, bySection: true, ...own,
    showSplit: prices.showSplit === true, rillcodPct: String(prices.rillcodPct ?? '70'),
  };
}

export function writeLayout(schoolId: string, { showSplit, rillcodPct, ...look }: PaperLayout): void {
  localStorage.setItem(layoutKey(schoolId), JSON.stringify(look));
  const before = readPrices(schoolId);
  // The share is part of the school's fees, so it goes with them to the other computers.
  if (Boolean(before.showSplit) !== showSplit || String(before.rillcodPct ?? '70') !== rillcodPct) {
    financeStore.setItem(`rillcod_manual_sheet_pricing_${schoolId}`, JSON.stringify({ ...before, showSplit, rillcodPct }));
  }
}

/** One SBS or CS covering the given terms. `short` leaves the learner list out; `whole` is the full copy that is saved. */
export function buildSetStatement(src: SetSource, buckets: StatementTermBucket[], role: SetRole, short: boolean, whole = false) {
  const several = buckets.length > 1;
  const first = buckets[0];
  const prices = readPrices(src.schoolId);
  const look = readLayout(src.schoolId);
  const input: StatementInput = {
    schoolName: src.schoolName,
    academicYear: src.academicYear,
    termNumber: first.term,
    termLabel: first.label,
    currency: src.currency,
    preparedBy: src.preparedBy,
    logoSrc: src.logoSrc,
    // Where to pay belongs on the statement; the schedule is only the list.
    bankAccounts: role === 'statement' ? src.bankAccounts : [],
    entries: first.rows,
    visibleEntries: first.rows,
    allTermsMode: several,
    selectedTermBuckets: several ? buckets : [],
    sectionScope: src.section,
    activeClassFilter: '',
    docRole: role === 'statement' ? 'billing_statement' : 'collection_schedule',
    docRefInput: '',
    sheetNote: '',
    unitPrice: String(prices.unitPrice ?? ''),
    classInput: '',
    resolveFeeForClass: () => 0,
    showSplit: role === 'statement' && prices.showSplit === true,
    rillcodPct: String(prices.rillcodPct ?? '70'),
    pdfDisplayMode: short ? 'executive' : 'detailed',
    sortBy: 'class_name',
    groupByClass: false,
    segregateByTerm: true,
    segregateByYear: true,
    segregateBySection: look.bySection,
    groupOrder: look.order,
    splitTermsByPage: look.pagePerTerm && several,
    summaryPlacement: role !== 'statement' ? 'none' : whole ? 'embedded' : look.totals,
    effectiveShowBottomSummary: true,
    blankRowCount: 0,
  };
  return buildStatementHtml(input, 'filled', false, false);
}

export interface SetSelection { statement: boolean; schedule: boolean }

/** SBS, CS, then the settlement pages: the papers of one section in one session. */
export function documentSetPages(src: SetSource, buckets: StatementTermBucket[], pick: SetSelection, settlementHtml: string | null): string[] {
  const htmls: string[] = [];
  if (buckets.length > 0 && pick.statement) htmls.push(buildSetStatement(src, buckets, 'statement', pick.schedule).html);
  if (buckets.length > 0 && pick.schedule) htmls.push(buildSetStatement(src, buckets, 'schedule', false).html);
  if (settlementHtml) htmls.push(settlementHtml);
  return htmls;
}

/** The same papers as one printable document. */
export function buildDocumentSet(title: string, src: SetSource, buckets: StatementTermBucket[], pick: SetSelection, settlementHtml: string | null): string {
  const htmls = documentSetPages(src, buckets, pick, settlementHtml);
  return htmls.length === 1 ? htmls[0] : joinPrintableDocuments(title, htmls);
}

export interface SetSaveItem {
  ref: string;
  role: SetRole;
  academicYear: string;
  termNumber: StatementTerm;
  termLabel: string;
  amount: number;
  studentCount: number;
  html: string;
  /** The whole term register, so reopening the saved paper never drops another section. */
  entries: ManualSheetEntry[];
}

/** What to save: one SBS and one CS for each term, always complete, never a combined copy. */
export function setDocumentsToSave(src: SetSource, buckets: StatementTermBucket[], pick: SetSelection): SetSaveItem[] {
  const roles: SetRole[] = [...(pick.statement ? ['statement' as const] : []), ...(pick.schedule ? ['schedule' as const] : [])];
  return buckets.flatMap((b) => roles.map((role) => {
    const built = buildSetStatement(src, [b], role, false, true);
    return {
      ref: built.docRef,
      role,
      academicYear: b.year,
      termNumber: b.term,
      termLabel: b.label,
      amount: built.amount,
      studentCount: built.studentCount,
      html: built.html,
      entries: readRegister(src.schoolId, b.year, b.term),
    };
  }));
}
