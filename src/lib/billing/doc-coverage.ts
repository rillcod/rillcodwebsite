/**
 * What a saved finance document covers, and which saved copies are duplicates.
 *
 * Rule (Finance Document Center): every term has ONE document per school + document
 * kind + section. "First Term" has its own, "Second Term" its own. A view of several
 * terms together is generated on demand ("View all as one") and is never the record.
 *
 * - Term documents (exactly one period): the most recently saved one per slot is
 *   current; older copies of the same slot are duplicates.
 * - Combined documents (several periods, e.g. a saved "T2+T3" pack): a duplicate as
 *   soon as every period it covers has its own current term document. Otherwise it is
 *   kept, labelled as combined, because it is the only copy of some term.
 *
 * Only Split & Settlement packs and SBS manual sheets are deduplicated — those are the
 * documents whose term/section coverage is recorded reliably.
 */

export type CoverageSection = 'all' | 'primary' | 'secondary' | 'junior_secondary' | 'senior_secondary';

export interface DocCoverage {
  variant: 'settlement_pack' | 'manual_sheet';
  section: CoverageSection;
  /** Register papers only: the account statement (SBS) or the collection schedule (CS). */
  role?: 'statement' | 'schedule';
  /** Sorted 'YYYY-T#' periods, e.g. ['2025-T2', '2025-T3']. Empty = unknown (never deduplicated). */
  periods: string[];
}

export interface CoverageDoc {
  id: string;
  ref: string;
  schoolId: string | null;
  /** ISO timestamp of the last save (updated_at, else created_at). */
  savedAt: string;
  archived: boolean;
  coverage: DocCoverage | null;
}

const SECTIONS: CoverageSection[] = ['all', 'primary', 'secondary', 'junior_secondary', 'senior_secondary'];

export function makePeriod(year: string | number | null | undefined, term: string | number | null | undefined): string | null {
  const y = String(year ?? '').match(/\b(20\d{2})\b/)?.[1];
  const t = String(term ?? '').trim();
  if (!y || !['1', '2', '3'].includes(t)) return null;
  return `${y}-T${t}`;
}

export function periodLabel(period: string): string {
  const m = period.match(/^(\d{4})-T([123])$/);
  if (!m) return period;
  const y = Number(m[1]);
  const name = m[2] === '1' ? 'First Term' : m[2] === '2' ? 'Second Term' : 'Third Term';
  return `${name} · ${y}/${y + 1}`;
}

function sectionFromRef(ref: string): CoverageSection {
  const r = `-${ref.toUpperCase()}-`;
  if (/-PRI-/.test(r)) return 'primary';
  if (/-(JSS|JNR)-/.test(r)) return 'junior_secondary';
  if (/-(SSS|SNR)-/.test(r)) return 'senior_secondary';
  if (/-SEC-/.test(r)) return 'secondary';
  return 'all';
}

/** An SBS and a CS for one term are two different papers, not copies of each other. */
export function registerRole(ref: string): 'statement' | 'schedule' {
  return /-COLL$/i.test(ref.trim()) ? 'schedule' : 'statement';
}

function asSection(v: unknown): CoverageSection | null {
  return typeof v === 'string' && (SECTIONS as string[]).includes(v) ? (v as CoverageSection) : null;
}

/**
 * Coverage of one archived document from its stored row. Prefers the explicit
 * `metadata.coverage` written by current saves; falls back to the saved snapshot
 * for documents created before coverage was recorded.
 */
export function deriveDocCoverage(row: {
  doc_ref: string;
  term_label?: string | null;
  metadata?: Record<string, any> | null;
}): DocCoverage | null {
  const meta = row.metadata ?? {};
  const variant = meta.variant;
  if (variant !== 'settlement_pack' && variant !== 'manual_sheet') return null;
  const role = variant === 'manual_sheet' ? { role: registerRole(row.doc_ref) } : {};

  const explicit = meta.coverage;
  if (explicit && typeof explicit === 'object' && Array.isArray(explicit.periods)) {
    const periods = (explicit.periods as unknown[]).filter((p): p is string => typeof p === 'string' && /^\d{4}-T[123]$/.test(p));
    // Older saves recorded "all" for Junior and Senior sheets; the reference is right.
    const recorded = asSection(explicit.section) ?? 'all';
    return { variant, ...role, section: recorded === 'all' && variant === 'manual_sheet' ? sectionFromRef(row.doc_ref) : recorded, periods: Array.from(new Set(periods)).sort() };
  }

  const snap = meta.entry_snapshot && typeof meta.entry_snapshot === 'object' ? meta.entry_snapshot : {};
  const year = meta.academic_year ?? snap.academicYear;

  if (variant === 'settlement_pack') {
    const cfg = snap.settlementConfig && typeof snap.settlementConfig === 'object' ? snap.settlementConfig : null;
    if (!cfg) return { variant, section: sectionFromRef(row.doc_ref), periods: [] };
    const terms: string[] = cfg.scopeMode === 'single_term'
      ? [String(cfg.activeTerm ?? '')]
      : (Array.isArray(cfg.includedTerms) ? cfg.includedTerms.map(String) : []);
    const periods = terms.map((t) => makePeriod(year, t)).filter((p): p is string => Boolean(p));
    return { variant, section: asSection(cfg.section) ?? sectionFromRef(row.doc_ref), periods: Array.from(new Set(periods)).sort() };
  }

  // manual_sheet: a "Master Register" spans several terms whose split was never recorded.
  if (/master\s+register/i.test(row.term_label || '') || /-ALL-/i.test(`-${row.doc_ref}-`)) {
    return { variant, ...role, section: 'all', periods: [] };
  }
  const period = makePeriod(year, snap.termNumber ?? meta.term_number);
  return { variant, ...role, section: sectionFromRef(row.doc_ref), periods: period ? [period] : [] };
}

export function coverageSlot(schoolId: string | null, c: DocCoverage): string {
  return `${schoolId ?? '-'}|${c.variant}|${c.role ?? ''}|${c.section}`;
}

/**
 * Which active documents are duplicates. Returns doc id → the ref(s) that replace it.
 */
export function findDuplicateDocs(docs: CoverageDoc[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const bySlot = new Map<string, CoverageDoc[]>();
  for (const d of docs) {
    if (d.archived || !d.coverage || d.coverage.periods.length === 0) continue;
    const slot = coverageSlot(d.schoolId, d.coverage);
    const list = bySlot.get(slot);
    if (list) list.push(d);
    else bySlot.set(slot, [d]);
  }

  for (const list of bySlot.values()) {
    const newestFirst = [...list].sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
    // 1. One current term document per period: the newest single-period save wins.
    const currentByPeriod = new Map<string, CoverageDoc>();
    for (const d of newestFirst) {
      if (d.coverage!.periods.length !== 1) continue;
      const p = d.coverage!.periods[0];
      const winner = currentByPeriod.get(p);
      if (!winner) currentByPeriod.set(p, d);
      else out.set(d.id, [winner.ref]);
    }
    // 2. Combined documents are duplicates once every term they cover has its own document.
    for (const d of newestFirst) {
      if (d.coverage!.periods.length < 2) continue;
      const replacements = d.coverage!.periods.map((p) => currentByPeriod.get(p));
      if (replacements.every(Boolean)) {
        out.set(d.id, Array.from(new Set(replacements.map((r) => r!.ref))));
      }
    }
  }
  return out;
}
