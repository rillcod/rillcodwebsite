'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { financeStore, flushFinanceWorkspace } from '@/lib/finance/workspace-sync';
import { nameTokenKey, termOfDate, type FinanceRowFlag } from '@/lib/finance/extract-finance-rows';
import { fillFromKnown, type KnownLearner } from '@/lib/finance/fill-from-known';
import { mergeRegisterRows } from '@/lib/finance/merge-register';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { SparklesIcon, TrashIcon, XMarkIcon, CheckCircleIcon, ArrowPathIcon } from '@/lib/icons';
import { extractDocumentText, prepareFinanceFilePayload } from '@/lib/files/extract-document-text';
import {
  classifyBillingSection,
  collectionGradeRank,
  compareReceiptNumbers,
  normalizeCollectionClass,
  smartTitleCaseName,
} from '@/lib/billing/class-grouping';
import { deleteList, newRowId, writeList } from '@/lib/finance/learner-list';
import type { ManualSheetEntry } from '@/lib/billing/statement-html';
import { readRegister } from '@/lib/billing/document-set';
import type { SettlementTermKey } from './SpecialSettlementSheetPanel';

type ExtractedSection = 'primary' | 'junior_secondary' | 'senior_secondary';

interface ReviewRow {
  uid: string;
  student_name: string;
  class_label: string;
  section: ExtractedSection;
  term_number: SettlementTermKey;
  academic_year: string;
  amount: number;
  receipt_no: string;
  payment_date: string;
  source_file: string;
  /** Why this row should be looked at before saving */
  flags?: FinanceRowFlag[];
  /** Preserved when a saved register is re-opened for review so the system-student link is never lost on save */
  orig_uid?: string;
  student_id?: string | null;
  on_system?: boolean;
  /** Someone the school has with almost the same name */
  near?: { id: string | null; name: string; class_label: string };
}

/** One saved register row handed from SBS into Review (round trip) */
export interface AiPreloadRow {
  uid?: string;
  student_id?: string | null;
  on_system?: boolean;
  student_name: string;
  class_label: string;
  term_number: SettlementTermKey;
  academic_year: string;
  amount: number;
  receipt_no: string;
  payment_date: string;
}

interface AiFinanceBatchImportModalProps {
  open: boolean;
  onClose: () => void;
  schoolId: string;
  schoolName: string;
  schools?: Array<{ id: string; name: string }>;
  onSelectSchool?: (schoolId: string) => void;
  academicYear: string;
  termNumber: string;
  defaultRate: string;
  currency: string;
  /** Saved SBS rows to re-open in Review (round trip). Loaded once per preloadNonce. */
  preloadRows?: AiPreloadRow[] | null;
  preloadNonce?: number;
  onImportApplied: (info: {
    targetTerm: SettlementTermKey;
    targetYear: string;
    totalAdded: number;
    savedTermCount?: number;
    inferredRate?: number;
    openDestination?: 'register' | 'settlement';
    affectedTerms: SettlementTermKey[];
    /** Terms saved in other sessions, so every imported term opens together. */
    otherTerms: Record<number, SettlementTermKey[]>;
    affectedSections: ExtractedSection[];
    importedRows: Array<{
      student_name: string;
      class_label: string;
      term_number: SettlementTermKey;
      amount: number;
      receipt_no: string;
      payment_date: string;
    }>;
  }) => void;
}

const AI_GRADE_GROUPS = [
  { label: 'Nursery (Primary Section)', classes: ['Creche', 'Nursery 1', 'Nursery 2', 'Nursery 3', 'Reception'] },
  { label: 'Primary (Basic 1–6)', classes: ['Basic 1', 'Basic 2', 'Basic 3', 'Basic 4', 'Basic 5', 'Basic 6'] },
  { label: 'Junior Secondary (JSS 1–3)', classes: ['JSS 1', 'JSS 2', 'JSS 3'] },
  { label: 'Senior Secondary (SS 1–3)', classes: ['SS 1', 'SS 2', 'SS 3'] },
];

function inferSectionFromClass(cls: string): ExtractedSection {
  return classifyBillingSection(cls);
}

const decipherTermAndYearFromDate = termOfDate;

/** What to check on this row, in plain words. Empty when nothing is wrong. */
function rowWarnings(r: ReviewRow, wantsReceipt: boolean): string[] {
  const out: string[] = [];
  if (!r.student_name.trim()) out.push('No name');
  if (!r.class_label.trim()) out.push('No class');
  if (!r.amount || r.amount <= 0) out.push('No fee');
  else if (r.flags?.includes('fee_guessed')) out.push('Fee was blank, usual fee filled in');
  if (wantsReceipt && !r.receipt_no.trim()) out.push('No receipt number');
  if (r.near) out.push('Name to confirm');
  if (r.flags?.includes('date_other_term')) out.push('Date is not in this term');
  return out;
}

function fmtDmy(iso?: string): string {
  if (!iso) return '—';
  const raw = iso.trim();
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00` : raw);
  if (Number.isNaN(d.getTime())) return raw;
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

function sectionLabel(sec: ExtractedSection): string {
  return sec === 'junior_secondary' ? 'Junior Sec (JNR)' : sec === 'senior_secondary' ? 'Senior Sec (SNR)' : 'Primary';
}

function classRankScore(cls: string): number {
  return collectionGradeRank(cls);
}

const SESSION_YEAR_OPTIONS = ['2023', '2024', '2025', '2026', '2027', '2028'];

function termLabel(t: SettlementTermKey): string {
  return t === '1' ? '1st Term' : t === '2' ? '2nd Term' : '3rd Term';
}

export function AiFinanceBatchImportModal({
  open,
  onClose,
  schoolId,
  schoolName,
  schools = [],
  onSelectSchool,
  academicYear,
  termNumber,
  defaultRate,
  currency,
  preloadRows,
  preloadNonce = 0,
  onImportApplied,
}: AiFinanceBatchImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [rows, setRows] = useState<ReviewRow[]>([]);
  // New files are added to what is saved. Only a saved list re-opened here replaces itself.
  const [mergeMode, setMergeMode] = useState<'append' | 'replace'>('append');
  const [unreadLines, setUnreadLines] = useState<Array<{ file: string; line: string }>>([]);
  const [failedFiles, setFailedFiles] = useState<Array<{ name: string; reason: string }>>([]);
  const directoryRef = useRef(new Map<string, Promise<KnownLearner[]>>());
  // A paper with no receipt numbers at all is not wrong on every line. Only a gap among them is.
  const papersWithReceipts = useMemo(() => {
    const seen = new Map<string, { all: number; receipts: number }>();
    for (const r of rows) {
      const n = seen.get(r.source_file) ?? { all: 0, receipts: 0 };
      seen.set(r.source_file, { all: n.all + 1, receipts: n.receipts + (r.receipt_no.trim() ? 1 : 0) });
    }
    return new Set([...seen].filter(([, n]) => n.receipts * 2 >= n.all).map(([file]) => file));
  }, [rows]);
  const warn = useCallback((r: ReviewRow) => rowWarnings(r, papersWithReceipts.has(r.source_file)), [papersWithReceipts]);
  const [aiUsed, setAiUsed] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [forcedTermMode, setForcedTermMode] = useState<'auto' | SettlementTermKey>('auto');
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);
  const [groupMode, setGroupMode] = useState<'term_year' | 'term_section'>('term_year');
  const [sortMode, setSortMode] = useState<'class_name' | 'section_class' | 'name_asc' | 'date_desc' | 'date_asc' | 'amount_desc' | 'receipt_asc'>('class_name');
  const [activeTermYearFilter, setActiveTermYearFilter] = useState<string>('all');
  const [excludedTermYearKeys, setExcludedTermYearKeys] = useState<string[]>([]);
  const [activeFileFilter, setActiveFileFilter] = useState<string>('all');
  const [reviewSearch, setReviewSearch] = useState('');
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [loadedScopeKeys, setLoadedScopeKeys] = useState<string[]>([]);
  const [draftInfo, setDraftInfo] = useState<{ count: number; savedAt: string } | null>(null);
  const handledPreloadRef = useRef(0);
  const [aiPrefsReady, setAiPrefsReady] = useState(false);
  useEffect(() => {
    try {
      const raw = typeof window !== 'undefined' ? localStorage.getItem('rillcod_ai_import_prefs') : null;
      if (raw) {
        const p = JSON.parse(raw) as { groupMode?: string; sortMode?: string };
        if (p.groupMode === 'term_year' || p.groupMode === 'term_section') setGroupMode(p.groupMode);
        if (typeof p.sortMode === 'string') setSortMode(p.sortMode as typeof sortMode);
      }
    } catch { /* ignore */ }
    setAiPrefsReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!aiPrefsReady || typeof window === 'undefined') return;
    try { financeStore.setItem('rillcod_ai_import_prefs', JSON.stringify({ groupMode, sortMode })); } catch { /* ignore */ }
  }, [aiPrefsReady, groupMode, sortMode]);
  const draftKey = schoolId ? `rillcod_ai_import_draft_${schoolId}` : '';

  // Round trip: SBS → Review. Re-open saved registers here with every grouping / sort / bulk tool available.
  useEffect(() => {
    if (!open || !preloadRows || preloadRows.length === 0) return;
    if (preloadNonce === 0 || handledPreloadRef.current === preloadNonce) return;
    handledPreloadRef.current = preloadNonce;
    setRows(
      preloadRows.map((r, idx) => {
        const cls = normalizeCollectionClass(r.class_label || '') || r.class_label || '';
        return {
          uid: `rv-${preloadNonce}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          orig_uid: r.uid,
          student_id: r.student_id ?? null,
          on_system: Boolean(r.on_system),
          student_name: r.student_name,
          class_label: cls,
          section: cls ? classifyBillingSection(cls) : 'primary',
          term_number: r.term_number,
          academic_year: r.academic_year,
          amount: Number(r.amount) || 0,
          receipt_no: r.receipt_no || '',
          payment_date: r.payment_date || '',
          source_file: 'Saved Register',
        } as ReviewRow;
      }),
    );
    setLoadedScopeKeys(Array.from(new Set(preloadRows.map((r) => `${r.academic_year}|${r.term_number}`))));
    setMergeMode('replace');
    setActiveTermYearFilter('all');
    setExcludedTermYearKeys([]);
    setWizardStep(2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, preloadRows, preloadNonce]);

  // Draft safety net: unsaved Review work is kept per school so closing the window never loses it
  useEffect(() => {
    if (!open || !draftKey || typeof window === 'undefined' || rows.length > 0) return;
    try {
      const raw = localStorage.getItem(draftKey);
      if (!raw) { setDraftInfo(null); return; }
      const d = JSON.parse(raw) as { rows?: unknown[]; savedAt?: string };
      setDraftInfo(Array.isArray(d.rows) && d.rows.length > 0
        ? { count: d.rows.length, savedAt: d.savedAt || '' }
        : null);
    } catch { setDraftInfo(null); }
  }, [open, draftKey, rows.length]);
  useEffect(() => {
    if (!draftKey || typeof window === 'undefined' || rows.length === 0) return;
    const t = setTimeout(() => {
      try {
        financeStore.setItem(draftKey, JSON.stringify({ rows, scope: loadedScopeKeys, savedAt: new Date().toISOString() }));
      } catch { /* ignore */ }
    }, 500);
    return () => clearTimeout(t);
  }, [rows, loadedScopeKeys, draftKey]);
  const resumeDraft = () => {
    if (!draftKey) return;
    try {
      const d = JSON.parse(localStorage.getItem(draftKey) || '{}') as { rows?: ReviewRow[]; scope?: string[] };
      if (Array.isArray(d.rows) && d.rows.length > 0) {
        setRows(d.rows);
        setLoadedScopeKeys(Array.isArray(d.scope) ? d.scope : []);
        setMergeMode(Array.isArray(d.scope) && d.scope.length > 0 ? 'replace' : 'append');
        setDraftInfo(null);
        setWizardStep(2);
        toast.success(`Resumed your unsaved Review (${d.rows.length} rows).`);
      }
    } catch { /* ignore */ }
  };
  const discardDraft = () => {
    if (draftKey) { try { financeStore.removeItem(draftKey); } catch { /* ignore */ } }
    setDraftInfo(null);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !extracting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, extracting, onClose]);

  const curSym = currency === 'USD' ? '$' : '₦';

  const sourceFileStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rows) {
      const f = r.source_file || 'Upload';
      map.set(f, (map.get(f) ?? 0) + 1);
    }
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [rows]);

  const termYearTabs = useMemo(() => {
    const map = new Map<string, { key: string; year: string; term: SettlementTermKey; count: number; total: number }>();
    for (const r of rows) {
      const key = `${r.academic_year}|${r.term_number}`;
      const hit = map.get(key);
      if (hit) {
        hit.count++;
        hit.total += r.amount;
      } else {
        map.set(key, { key, year: r.academic_year, term: r.term_number, count: 1, total: r.amount });
      }
    }
    return Array.from(map.values()).sort((a, b) => `${a.year}-${a.term}`.localeCompare(`${b.year}-${b.term}`));
  }, [rows]);

  const selectedRowsToSave = useMemo(
    () => rows.filter((r) => !excludedTermYearKeys.includes(`${r.academic_year}|${r.term_number}`)),
    [rows, excludedTermYearKeys],
  );
  const selectedTermCount = useMemo(
    () => termYearTabs.filter((t) => !excludedTermYearKeys.includes(t.key)).length,
    [termYearTabs, excludedTermYearKeys],
  );

  const toggleSaveTermKey = (key: string) => {
    setExcludedTermYearKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleAutoClassifyByDates = () => {
    let moved = 0;
    setRows((prev) =>
      prev.map((r) => {
        const hit = decipherTermAndYearFromDate(r.payment_date);
        if (!hit) return r;
        if (hit.term !== r.term_number || hit.year !== r.academic_year) {
          moved++;
          return { ...r, term_number: hit.term, academic_year: hit.year };
        }
        return r;
      }),
    );
    if (moved > 0) {
      toast.success(`Auto-sorted ${moved} student${moved === 1 ? '' : 's'} into the right Term & Year using payment dates.`);
    } else {
      toast.info('All dated rows are already in their matching Term & Year.');
    }
  };

  const duplicateUids = useMemo(() => {
    const seen = new Map<string, string>();
    const dups = new Set<string>();
    for (const r of rows) {
      const rec = (r.receipt_no || '').trim().toLowerCase();
      const key = rec ? `${nameTokenKey(r.student_name)}|${rec}` : `${nameTokenKey(r.student_name)}|${r.academic_year}|${r.term_number}|${r.class_label.toLowerCase()}`;
      if (seen.has(key)) dups.add(r.uid);
      else seen.set(key, r.uid);
    }
    return dups;
  }, [rows]);

  const needsCheck = useMemo(() => rows.filter((r) => warn(r).length > 0).length, [rows, warn]);

  // How many learners each of these terms already has saved, so adding or replacing is a clear choice
  const savedCounts = useMemo(() => {
    const out = new Map<string, number>();
    if (!open || !schoolId || typeof window === 'undefined') return out;
    for (const t of termYearTabs) {
      try {
        const list = JSON.parse(localStorage.getItem(`rillcod_manual_collection_sheet_${schoolId}_${t.year}_T${t.term}`) || '[]');
        if (Array.isArray(list) && list.length > 0) out.set(t.key, list.length);
      } catch { /* ignore */ }
    }
    return out;
  }, [open, schoolId, termYearTabs]);

  // New learners against ones already in the saved list, worked out the same way as saving does it
  const already = useMemo(() => {
    let count = 0;
    if (!open || !schoolId || mergeMode !== 'append') return count;
    for (const t of termYearTabs) {
      if (!savedCounts.has(t.key)) continue;
      const saved = JSON.parse(localStorage.getItem(`rillcod_manual_collection_sheet_${schoolId}_${t.year}_T${t.term}`) || '[]') as ManualSheetEntry[];
      const mine = rows.filter((r) => r.student_name.trim() && `${r.academic_year}|${r.term_number}` === t.key);
      count += mergeRegisterRows(saved, mine, () => 'x').updated;
    }
    return count;
  }, [open, schoolId, mergeMode, termYearTabs, savedCounts, rows]);

  const buckets = useMemo(() => {
    const sortRows = (list: ReviewRow[]) => {
      const secOrder: Record<ExtractedSection, number> = {
        primary: 0,
        junior_secondary: 1,
        senior_secondary: 2,
      };
      const copy = [...list];
      copy.sort((a, b) => {
        if (sortMode === 'name_asc') return a.student_name.localeCompare(b.student_name, undefined, { sensitivity: 'base' });
        if (sortMode === 'date_desc' || sortMode === 'date_asc') {
          const da = (a.payment_date || '').trim();
          const db = (b.payment_date || '').trim();
          if (da && !db) return -1;
          if (!da && db) return 1;
          if (da !== db) return sortMode === 'date_desc' ? db.localeCompare(da) : da.localeCompare(db);
          return a.student_name.localeCompare(b.student_name, undefined, { sensitivity: 'base' });
        }
        if (sortMode === 'amount_desc') {
          const diff = (Number(b.amount) || 0) - (Number(a.amount) || 0);
          return diff !== 0 ? diff : a.student_name.localeCompare(b.student_name, undefined, { sensitivity: 'base' });
        }
        if (sortMode === 'receipt_asc') {
          const rc = compareReceiptNumbers(a.receipt_no, b.receipt_no);
          return rc !== 0 ? rc : a.student_name.localeCompare(b.student_name, undefined, { sensitivity: 'base' });
        }
        if (sortMode === 'section_class') {
          const sa = secOrder[classifyBillingSection(a.class_label)];
          const sb = secOrder[classifyBillingSection(b.class_label)];
          if (sa !== sb) return sa - sb;
        }
        // Default: Class rank → normalized class arm → Student Name
        const rankDiff = classRankScore(a.class_label) - classRankScore(b.class_label);
        if (rankDiff !== 0) return rankDiff;
        const clsDiff = normalizeCollectionClass(a.class_label).localeCompare(
          normalizeCollectionClass(b.class_label),
          undefined,
          { numeric: true, sensitivity: 'base' },
        );
        if (clsDiff !== 0) return clsDiff;
        return a.student_name.localeCompare(b.student_name, undefined, { sensitivity: 'base' });
      });
      return copy;
    };

    const q = reviewSearch.trim().toLowerCase();
    const filteredRows = rows.filter((r) => {
      if (activeFileFilter !== 'all' && (r.source_file || 'Upload') !== activeFileFilter) return false;
      if (activeTermYearFilter !== 'all' && `${r.academic_year}|${r.term_number}` !== activeTermYearFilter) return false;
      if (onlyIssues && warn(r).length === 0) return false;
      if (q) {
        const hay = `${r.student_name} ${r.class_label} ${r.receipt_no} ${r.payment_date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const map = new Map<string, { year: string; term: SettlementTermKey; section: ExtractedSection | 'all'; rows: ReviewRow[]; total: number }>();
    for (const r of filteredRows) {
      const key = groupMode === 'term_year'
        ? `${r.academic_year}|${r.term_number}|all`
        : `${r.academic_year}|${r.term_number}|${r.section}`;
      const existing = map.get(key);
      if (existing) {
        existing.rows.push(r);
        existing.total += r.amount;
      } else {
        map.set(key, {
          year: r.academic_year,
          term: r.term_number,
          section: groupMode === 'term_year' ? 'all' : r.section,
          rows: [r],
          total: r.amount,
        });
      }
    }
    return Array.from(map.values())
      .map((b) => ({ ...b, rows: sortRows(b.rows) }))
      .sort((a, b) => `${a.year}-${a.term}-${a.section}`.localeCompare(`${b.year}-${b.term}-${b.section}`));
  }, [rows, groupMode, sortMode, activeFileFilter, activeTermYearFilter, reviewSearch, onlyIssues, warn]);

  if (!open || typeof document === 'undefined') return null;

  /** Learners of one session: the portal's own list, and the lists saved here before. */
  const knownLearners = (year: string, term: string): Promise<KnownLearner[]> => {
    const key = `${schoolId}|${year}`;
    const had = directoryRef.current.get(key);
    if (had) return had;
    const load = (async () => {
      const known: KnownLearner[] = [];
      for (const t of ['1', '2', '3']) {
        try {
          const list = JSON.parse(localStorage.getItem(`rillcod_manual_collection_sheet_${schoolId}_${year}_T${t}`) || '[]') as ManualSheetEntry[];
          for (const e of list) known.push({ id: e.student_id ?? null, name: e.full_name, class_label: normalizeCollectionClass(e.class_label), year });
        } catch { /* this list cannot be read, the others still help */ }
      }
      const qs = new URLSearchParams({ mode: 'collection_directory', schoolId, academicYear: year, termNumber: term });
      const res = await fetch(`/api/billing/docs/data?${qs}`, { cache: 'no-store' }).catch(() => null);
      if (!res?.ok) {
        directoryRef.current.delete(key);
        return known;
      }
      const json = await res.json().catch(() => ({}));
      for (const s of json.data?.students ?? []) {
        // A class kept for that session, or today's class when today's session is the one on the paper.
        const own = s.historical_grade || s.historical_section || year === academicYear;
        const place = own ? resolveReportClassIdentity({ studentGrade: s.historical_grade || s.grade, sectionClass: s.historical_section || s.section_class }) : null;
        known.push({ id: s.portal_user_id ?? s.id, name: s.full_name ?? '', class_label: place ? normalizeCollectionClass(place.classLabel || place.rawSection || '') : '', year });
      }
      return known;
    })();
    directoryRef.current.set(key, load);
    return load;
  };

  /** Joins what was read to the school's own learners. */
  const joinToSchool = async (found: ReviewRow[]): Promise<ReviewRow[]> => {
    const out: ReviewRow[] = [];
    for (const year of [...new Set(found.map((r) => r.academic_year))]) {
      const mine = found.filter((r) => r.academic_year === year);
      const known = await knownLearners(year, mine[0].term_number).catch(() => []);
      out.push(...fillFromKnown(mine, known).rows.map((r) => ({ ...r, section: r.class_label ? classifyBillingSection(r.class_label) : r.section })));
    }
    return out;
  };

  const answerNear = (row: ReviewRow, yes: boolean) =>
    setRows((prev) => prev.map((x) => {
      if (x.uid !== row.uid || !x.near) return x;
      const { near, ...rest } = x;
      if (!yes) return rest;
      const cls = rest.class_label || near.class_label;
      return { ...rest, student_name: near.name, student_id: near.id, on_system: Boolean(near.id), class_label: cls, section: cls ? classifyBillingSection(cls) : rest.section };
    }));
  const askNear = (r: ReviewRow) => r.near && (
    <span className="flex flex-wrap items-center gap-2 px-1 py-1 text-xs text-foreground">
      Same person as <strong>{r.near.name}</strong>{r.near.class_label ? `, ${r.near.class_label}` : ''}?
      <button type="button" onClick={() => answerNear(r, true)} className="min-h-9 rounded-lg border border-primary bg-primary/10 px-3 font-bold text-primary">Yes</button>
      <button type="button" onClick={() => answerNear(r, false)} className="min-h-9 rounded-lg border border-border bg-card px-3 font-bold">No</button>
    </span>
  );

  /** One request to the reader. Files, scanned pages, photos and pasted text all come through here. */
  const readPayload = async (payload: { name: string; text: string; imageDataUrl?: string }) => {
    const res = await fetch('/api/ai/finance-extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schoolName,
        defaultAcademicYear: academicYear,
        defaultTerm: termNumber,
        forcedTerm: forcedTermMode === 'auto' ? '' : forcedTermMode,
        defaultRate: parseFloat(defaultRate) || 0,
        files: [payload],
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'The reader did not answer. Please try again.');
    if (json.aiUsed) setAiUsed(true);
    if (json.cutShort) toast.warning(`${payload.name} is long and the answer was cut short. Check that the last learners are here.`);
    const found: ReviewRow[] = (Array.isArray(json.rows) ? json.rows : []).map((r: any, idx: number) => {
      const cls = normalizeCollectionClass(String(r.class_label || ''));
      return {
        uid: `ai-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
        student_name: smartTitleCaseName(String(r.student_name || '')),
        class_label: cls,
        section: cls
          ? classifyBillingSection(cls)
          : (r.section === 'junior_secondary' || r.section === 'senior_secondary' ? r.section : 'primary'),
        term_number: r.term_number === '2' || r.term_number === '3' ? r.term_number : '1',
        academic_year: String(r.academic_year || academicYear),
        amount: Number(r.amount) || 0,
        receipt_no: String(r.receipt_no || '').trim(),
        payment_date: String(r.payment_date || '').trim(),
        source_file: payload.name,
        ...(Array.isArray(r.flags) && r.flags.length > 0 ? { flags: r.flags } : {}),
      };
    });
    const missed: string[] = Array.isArray(json.unread) ? json.unread.map(String) : [];
    if (missed.length > 0) setUnreadLines((prev) => [...prev, ...missed.map((line) => ({ file: payload.name, line }))]);
    return found;
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    if (!schoolId) {
      toast.error('Please select a partner school first.');
      return;
    }
    const files = Array.from(fileList).slice(0, 12);
    if (fileList.length > files.length) toast.info('Reading the first 12 files. Add the rest after.');
    setExtracting(true);
    setFailedFiles([]);

    let total = 0;
    let readFiles = 0;
    const failed: Array<{ name: string; reason: string }> = [];

    try {
      // One file at a time, so a bad file never affects the others
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const say = (msg: string) => setStatusText(`File ${i + 1} of ${files.length}: ${msg}`);
        say(`Opening ${f.name}…`);
        try {
          const prepared = await prepareFinanceFilePayload(f, say);
          const found: ReviewRow[] = [];
          if (prepared.pageImages) {
            const badPages: number[] = [];
            const pages = prepared.pageImages;
            for (let p = 0; p < pages.length; p += 2) {
              const pair = pages.slice(p, p + 2);
              say(`Reading page ${p + 1}${pair.length > 1 ? ` and ${p + 2}` : ''} of ${pages.length}…`);
              const read = await Promise.allSettled(pair.map((image) => readPayload({ name: f.name, text: '', imageDataUrl: image })));
              read.forEach((r, i) => (r.status === 'fulfilled' ? found.push(...r.value) : badPages.push(p + i + 1)));
            }
            if (badPages.length > 0 && found.length > 0) {
              failed.push({ name: f.name, reason: `Page ${badPages.join(', ')} could not be read. The other pages are here.` });
            }
          } else {
            if (prepared.text.length < 5 && !prepared.imageDataUrl) throw new Error('The file looks empty.');
            say(`Reading learners in ${f.name}…`);
            found.push(...await readPayload(prepared));
          }

          // A photo the picture reader could not make out: try plain text reading once
          if (found.length === 0 && prepared.imageDataUrl) {
            say(`Trying another way to read ${f.name}…`);
            const ocr = await extractDocumentText(f, 32_000, say, { preserveLines: true });
            if (ocr.text.trim().length >= 5) found.push(...await readPayload({ name: f.name, text: ocr.text }));
          }

          if (found.length === 0) throw new Error('No learners were found in it. Try a clearer copy.');
          say('Matching the names with the school…');
          const joined = await joinToSchool(found);
          setRows((prev) => [...prev, ...joined]);
          total += found.length;
          readFiles++;
        } catch (err) {
          failed.push({ name: f.name, reason: err instanceof Error ? err.message : 'It could not be read.' });
        }
      }

      setFailedFiles(failed);
      if (total === 0) {
        toast.error(failed[0]?.reason || 'No learners could be read.');
        return;
      }
      toast.success(`Read ${total} learner${total === 1 ? '' : 's'} from ${readFiles} file${readFiles === 1 ? '' : 's'}. Check them, then save.`);
      setActiveFileFilter('all');
      setActiveTermYearFilter('all');
      setWizardStep(2);
    } finally {
      setExtracting(false);
      setStatusText('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExtractPastedText = async () => {
    const cleaned = pasteText.trim();
    if (cleaned.length < 5) {
      toast.error('Paste some names, amounts or receipts first.');
      return;
    }
    if (!schoolId) {
      toast.error('Please select a partner school first.');
      return;
    }
    setExtracting(true);
    setStatusText('Reading the pasted list…');
    try {
      const found = await readPayload({ name: 'Pasted list', text: cleaned });
      if (found.length === 0) {
        toast.info('No learners were found in that text.');
        return;
      }
      const joined = await joinToSchool(found);
      setRows((prev) => [...prev, ...joined]);
      setPasteText('');
      setShowPasteBox(false);
      setWizardStep(2);
      toast.success(`Read ${found.length} learner${found.length === 1 ? '' : 's'}. Check them, then save.`);
    } catch (err: any) {
      toast.error(err?.message || 'Could not read the pasted text.');
    } finally {
      setExtracting(false);
      setStatusText('');
    }
  };

  const updateBucket = (
    matchYear: string,
    matchTerm: SettlementTermKey,
    matchSection: ExtractedSection | 'all',
    patch: Partial<{ term_number: SettlementTermKey; section: ExtractedSection; academic_year: string }>,
  ) => {
    setRows((prev) =>
      prev.map((r) =>
        r.academic_year === matchYear &&
          r.term_number === matchTerm &&
          (matchSection === 'all' || r.section === matchSection)
          ? { ...r, ...patch }
          : r,
      ),
    );
  };

  const handleRouteAndApply = (destination: 'register' | 'settlement' = 'settlement') => {
    if (selectedRowsToSave.length === 0 || !schoolId || typeof window === 'undefined') {
      toast.error('Select at least one term to save.');
      return;
    }

    // 1. Group selected rows by Year + Term for Fee Collection Register storage
    const byYearTerm = new Map<string, { year: string; term: SettlementTermKey; incoming: ReviewRow[] }>();
    for (const r of selectedRowsToSave) {
      if (!r.student_name.trim()) continue;
      const k = `${r.academic_year}|${r.term_number}`;
      const slot = byYearTerm.get(k);
      if (slot) slot.incoming.push(r);
      else byYearTerm.set(k, { year: r.academic_year, term: r.term_number, incoming: [r] });
    }

    if (byYearTerm.size === 0) {
      toast.error('Give the learners their names first.');
      return;
    }

    let totalAdded = 0;
    const affectedTerms = new Set<SettlementTermKey>();
    const affectedSections = new Set<ExtractedSection>();

    // A re-opened list whose learners were all moved to another term leaves its old term empty.
    // Terms the user unticked, and terms not opened here, are never touched.
    if (mergeMode === 'replace') {
      for (const k of loadedScopeKeys) {
        if (byYearTerm.has(k) || excludedTermYearKeys.includes(k)) continue;
        const [yr, tm] = k.split('|');
        if (!yr || !tm) continue;
        deleteList(schoolId, yr, tm);
      }
    }

    let repeated = 0;
    for (const { year, term, incoming } of byYearTerm.values()) {
      affectedTerms.add(term);
      const existing = mergeMode === 'append' ? readRegister(schoolId, year, term) : [];
      const merged = mergeRegisterRows(existing, incoming, newRowId);
      totalAdded += merged.added + merged.updated;
      repeated += merged.repeated;
      for (const r of incoming) affectedSections.add(classifyBillingSection(r.class_label));
      writeList(schoolId, year, term, merged.rows);
    }

    const sortedTerms = (['1', '2', '3'] as const).filter((t) => affectedTerms.has(t));
    const savedTabs = Array.from(byYearTerm.values()).sort((a, b) =>
      `${a.year}-${a.term}`.localeCompare(`${b.year}-${b.term}`),
    );
    let targetYear = savedTabs[0]?.year || academicYear;
    let targetTerm: SettlementTermKey = savedTabs[0]?.term || (termNumber === '2' || termNumber === '3' ? termNumber : '1');
    if (activeTermYearFilter !== 'all' && activeTermYearFilter.includes('|')) {
      const [fYr, fTm] = activeTermYearFilter.split('|');
      if (fYr && (fTm === '1' || fTm === '2' || fTm === '3') && byYearTerm.has(`${fYr}|${fTm}`)) {
        targetYear = fYr;
        targetTerm = fTm;
      }
    }

    // Send it to the database now instead of waiting for the next quiet moment
    void flushFinanceWorkspace();

    const noClass = selectedRowsToSave.filter((r) => r.student_name.trim() && !r.class_label.trim()).length;
    if (noClass > 0) {
      toast.warning(`${noClass} learner${noClass === 1 ? ' has' : 's have'} no class yet and will count as Primary until you choose one.`);
    }
    toast.success(
      `Saved ${totalAdded} student${totalAdded === 1 ? '' : 's'} across ${byYearTerm.size} term${byYearTerm.size === 1 ? '' : 's'}${repeated > 0 ? ` · ${repeated} repeated row${repeated === 1 ? '' : 's'} joined` : ''}.`,
    );
    const snapshotRows = selectedRowsToSave.map((r) => ({
      student_name: r.student_name.trim(),
      class_label: r.class_label.trim(),
      term_number: r.term_number,
      amount: r.amount,
      receipt_no: r.receipt_no.trim(),
      payment_date: r.payment_date.trim(),
    }));
    setRows([]);
    setUnreadLines([]);
    setFailedFiles([]);
    setMergeMode('append');
    setExcludedTermYearKeys([]);
    setActiveTermYearFilter('all');
    setActiveFileFilter('all');
    setLoadedScopeKeys([]);
    discardDraft();
    setWizardStep(1);
    const positiveAmounts = selectedRowsToSave.map((r) => r.amount).filter((a) => a > 0);
    const inferredRate = positiveAmounts.length > 0 ? positiveAmounts[0] : undefined;
    onImportApplied({
      targetTerm,
      targetYear,
      totalAdded,
      savedTermCount: byYearTerm.size,
      inferredRate,
      openDestination: destination,
      // Only the terms of the session being opened
      affectedTerms: sortedTerms.filter((t) => byYearTerm.has(`${targetYear}|${t}`)),
      otherTerms: Object.fromEntries([...new Set(savedTabs.map((s) => s.year))].filter((yr) => yr !== targetYear).map((yr) => [Number(yr), savedTabs.filter((s) => s.year === yr).map((s) => s.term)])),
      affectedSections: Array.from(affectedSections),
      importedRows: snapshotRows,
    });
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10060] flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-6xl h-[94dvh] sm:h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
        {/* Mobile Native Sheet Grabber + 2-Step Header */}
        <div className="border-b border-border bg-primary/10 px-4 pt-2 pb-3 space-y-2.5 shrink-0">
          <div className="sm:hidden mx-auto h-1 w-10 rounded-full bg-foreground/20" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex items-center gap-1.5">
              <SparklesIcon className="h-4 w-4 text-primary shrink-0" />
              <h3 className="text-sm font-black text-foreground truncate">
                Import a list
              </h3>
            </div>
            {schools.length > 0 && onSelectSchool ? (
              <div className="flex items-center gap-1.5 flex-1 sm:flex-initial sm:min-w-[240px] max-w-xs">
                <select
                  aria-label="Target partner school for AI import"
                  value={schoolId}
                  onChange={(e) => onSelectSchool(e.target.value)}
                  className={`w-full min-h-9 rounded-lg border px-2.5 py-1 text-xs font-black bg-card text-foreground focus:outline-none focus:border-primary ${!schoolId || /\bonline\s*school\b/i.test(schoolName) ? 'border-amber-500 ring-1 ring-amber-500/40' : 'border-border'}`}
                >
                  <option value="">— Select Partner School —</option>
                  {schools.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            ) : schoolName ? (
              <span className="rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-black text-foreground truncate max-w-[220px]">
                {schoolName}
              </span>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close the import"
              className="min-h-9 min-w-9 flex items-center justify-center rounded-xl border border-border bg-card text-foreground hover:bg-muted shrink-0"
            >
              <XMarkIcon className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {([
              { id: 1 as const, label: '1. Choose the file' },
              { id: 2 as const, label: `2. Check and save${rows.length > 0 ? ` (${rows.length})` : ''}` },
            ]).map((s) => {
              const active = wizardStep === s.id;
              const disabled = s.id > 1 && rows.length === 0;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={disabled || extracting}
                  onClick={() => setWizardStep(s.id)}
                  className={`min-h-10 rounded-xl px-3 py-2 text-xs font-black text-center transition-colors disabled:opacity-40 ${active
                    ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground shadow-sm'
                    : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                    }`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {failedFiles.length > 0 && (
            <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-3 text-sm text-foreground space-y-1">
              {failedFiles.map((f) => (
                <p key={`${f.name}-${f.reason}`}><strong>{f.name}:</strong> {f.reason}</p>
              ))}
            </div>
          )}
          {unreadLines.length > 0 && (
            <details className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-sm text-foreground">
              <summary className="cursor-pointer font-black">
                {unreadLines.length} line{unreadLines.length === 1 ? '' : 's'} could not be read. Tap to see and add them.
              </summary>
              <ul className="mt-2 space-y-1.5 max-h-56 overflow-y-auto">
                {unreadLines.map((u, i) => (
                  <li key={`${u.file}-${i}`} className="flex items-start justify-between gap-2">
                    <span className="min-w-0 break-words">{u.line}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const near = rows.find((r) => r.source_file === u.file);
                        setRows((prev) => [...prev, {
                          uid: `ai-unread-${Date.now()}-${i}`,
                          student_name: u.line.replace(/[^A-Za-z'’.\-\s]/g, ' ').replace(/\s+/g, ' ').trim(),
                          class_label: '',
                          section: 'primary',
                          term_number: near?.term_number ?? (termNumber === '2' || termNumber === '3' ? termNumber : '1'),
                          academic_year: near?.academic_year ?? academicYear,
                          amount: 0,
                          receipt_no: '',
                          payment_date: '',
                          source_file: u.file,
                        }]);
                        setUnreadLines((prev) => prev.filter((_, x) => x !== i));
                        setWizardStep(2);
                      }}
                      className="shrink-0 min-h-9 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-black text-foreground hover:bg-muted"
                    >
                      Add as row
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {/* STEP 1: Upload Files (Multi-Document Safe!) */}
          {wizardStep === 1 && (
            <div className="space-y-3">
              {draftInfo && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-foreground">
                    You have an unsaved Review with {draftInfo.count} rows{draftInfo.savedAt ? ` (${new Date(draftInfo.savedAt).toLocaleString()})` : ''}.
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={resumeDraft} className="min-h-10 rounded-lg bg-primary px-3.5 py-1.5 text-sm font-black text-primary-foreground hover:bg-primary/90">
                      Resume
                    </button>
                    <button type="button" onClick={discardDraft} className="min-h-10 rounded-lg border border-border bg-card px-3.5 py-1.5 text-sm font-black text-foreground hover:bg-muted">
                      Discard
                    </button>
                  </div>
                </div>
              )}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (!extracting && e.dataTransfer?.files?.length) {
                    void handleFilesSelected(e.dataTransfer.files);
                  }
                }}
                className={`rounded-xl border-2 border-dashed p-4 text-center space-y-2.5 transition-colors ${isDragging
                  ? 'border-emerald-600 bg-emerald-500/15'
                  : 'border-emerald-600/40 bg-emerald-500/5'
                  }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.tsv,.txt,image/*"
                  onChange={(e) => void handleFilesSelected(e.target.files)}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
                  <span className="font-black uppercase tracking-wider text-muted-foreground mr-0.5">Which term?</span>
                  {([
                    { id: 'auto' as const, label: 'Read it from the file' },
                    { id: '1' as const, label: '1st Term' },
                    { id: '2' as const, label: '2nd Term' },
                    { id: '3' as const, label: '3rd Term' },
                  ]).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setForcedTermMode(t.id)}
                      className={`px-2.5 py-1 rounded-lg border font-bold transition-colors ${forcedTermMode === t.id
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-primary dark:text-primary-foreground dark:border-primary'
                        : 'bg-card text-foreground border-border hover:bg-muted'
                        }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={extracting}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary hover:bg-primary/90 px-4 py-2 text-xs font-black text-primary-foreground shadow-sm transition-colors disabled:opacity-50"
                  >
                    {extracting ? (
                      <ArrowPathIcon className="h-4 w-4 animate-spin" />
                    ) : (
                      <SparklesIcon className="h-4 w-4" />
                    )}
                    <span>{rows.length > 0 ? 'Add more files' : 'Choose files or photos'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={extracting}
                    onClick={() => setShowPasteBox((v) => !v)}
                    className="inline-flex min-h-11 items-center rounded-xl border border-emerald-600/40 bg-card hover:bg-muted px-3.5 py-2 text-xs font-black text-emerald-800 dark:text-emerald-300 transition-colors disabled:opacity-50"
                  >
                    {showPasteBox ? 'Hide the paste box' : 'Or paste text'}
                  </button>
                </div>
                {showPasteBox && (
                  <div className="pt-2 text-left space-y-2">
                    <textarea
                      rows={4}
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder="Paste any WhatsApp message, Excel rows, or typed list (e.g. John Doe | Basic 4 | 20000 | 00142 | 8/12/2025)…"
                      className="w-full rounded-xl border border-border bg-card p-2.5 text-xs font-medium text-foreground focus:border-emerald-600 focus:outline-none"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={extracting || !pasteText.trim()}
                        onClick={() => void handleExtractPastedText()}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 px-3.5 py-1.5 text-xs font-black text-white disabled:opacity-40"
                      >
                        <SparklesIcon className="h-3.5 w-3.5" />
                        <span>Read the pasted list</span>
                      </button>
                    </div>
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground">
                  {extracting
                    ? statusText
                    : 'PDF, scanned PDF, Excel, Word, CSV or photos. You can choose several at once.'}
                </p>
              </div>

              {sourceFileStats.length > 0 && (
                <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-foreground">
                      Loaded Files ({sourceFileStats.length}) · {rows.length} total students
                    </span>
                    <button
                      type="button"
                      onClick={() => { setRows([]); setUnreadLines([]); setFailedFiles([]); setLoadedScopeKeys([]); setMergeMode('append'); }}
                      className="text-[11px] font-black text-rose-600 dark:text-rose-400 hover:underline"
                    >
                      Clear All
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {sourceFileStats.map((sf) => (
                      <span
                        key={sf.name}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold text-foreground"
                      >
                        <span className="truncate max-w-[180px]">{sf.name}</span>
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-black text-emerald-800 dark:text-emerald-300">
                          {sf.count}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove rows from ${sf.name}`}
                          onClick={() => setRows((prev) => prev.filter((r) => (r.source_file || 'Upload') !== sf.name))}
                          className="text-rose-600 hover:text-rose-700"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: Review & Align */}
          {wizardStep === 2 && rows.length > 0 && (
            <div className="space-y-3">
              <div role="status" className={`rounded-xl border px-3.5 py-3 text-sm ${needsCheck > 0 ? 'border-amber-500/40 bg-amber-500/10' : 'border-emerald-500/40 bg-emerald-500/10'}`}>
                <p className="font-bold text-foreground">
                  {rows.length} learner{rows.length === 1 ? '' : 's'}, {curSym}{Math.round(rows.reduce((n, r) => n + r.amount, 0)).toLocaleString()}, {termYearTabs.length} term{termYearTabs.length === 1 ? '' : 's'}
                </p>
                <p className="text-foreground">
                  {needsCheck > 0 ? `${needsCheck} need${needsCheck === 1 ? 's' : ''} a look.` : 'Everything was read clearly.'}
                  {already > 0 ? ` ${already} ${already === 1 ? 'is' : 'are'} already in the saved list and will not be repeated.` : ''}
                </p>
                {(needsCheck > 0 || onlyIssues) && (
                  <button type="button" aria-pressed={onlyIssues} onClick={() => setOnlyIssues((v) => !v)} className="mt-2 min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-bold text-foreground">
                    {onlyIssues ? 'Show everyone' : 'Show only those'}
                  </button>
                )}
              </div>
              {/* Per-File Filter Chips when 2+ Documents Uploaded */}
              {sourceFileStats.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Files:</span>
                  <button
                    type="button"
                    onClick={() => setActiveFileFilter('all')}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-black ${activeFileFilter === 'all' ? 'bg-emerald-800 text-white border-emerald-800' : 'bg-card text-foreground border-border'}`}
                  >
                    All Files ({rows.length})
                  </button>
                  {sourceFileStats.map((sf) => (
                    <button
                      key={sf.name}
                      type="button"
                      onClick={() => setActiveFileFilter(activeFileFilter === sf.name ? 'all' : sf.name)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${activeFileFilter === sf.name ? 'bg-emerald-800 text-white border-emerald-800' : 'bg-card text-foreground border-border'}`}
                    >
                      <span className="truncate max-w-[140px]">{sf.name}</span>
                      <span>({sf.count})</span>
                    </button>
                  ))}
                </div>
              )}
              {/* Term × Year Filter Tabs */}
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-muted/25 p-2">
                <button
                  type="button"
                  onClick={() => setActiveTermYearFilter('all')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-black transition-colors ${activeTermYearFilter === 'all'
                    ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground shadow-sm'
                    : 'bg-card border border-border text-foreground hover:bg-muted'
                    }`}
                >
                  All ({rows.length})
                </button>
                {termYearTabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTermYearFilter(tab.key)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-black transition-colors ${activeTermYearFilter === tab.key
                      ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground shadow-sm'
                      : 'bg-card border border-border text-foreground hover:bg-muted'
                      }`}
                  >
                    {tab.year}/{parseInt(tab.year, 10) + 1} · {termLabel(tab.term)} ({tab.count})
                  </button>
                ))}
                {duplicateUids.size > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const count = duplicateUids.size;
                      setRows((prev) => prev.filter((r) => !duplicateUids.has(r.uid)));
                      toast.success(`Removed ${count} duplicate student entr${count === 1 ? 'y' : 'ies'}.`);
                    }}
                    className="ml-auto px-2.5 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-900 dark:text-amber-200 text-xs font-black transition-colors"
                  >
                    Remove {duplicateUids.size} Duplicate{duplicateUids.size === 1 ? '' : 's'}
                  </button>
                )}
              </div>

              <details>
                <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-primary">Search, sort and add rows</summary>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg border border-border bg-card p-0.5">
                    <button
                      type="button"
                      onClick={() => setGroupMode('term_year')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-black transition-colors ${groupMode === 'term_year' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                    >
                      By Term &amp; Year
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroupMode('term_section')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-black transition-colors ${groupMode === 'term_section' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                    >
                      Split by Section
                    </button>
                  </div>
                  <select
                    aria-label="Sort extracted students"
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as typeof sortMode)}
                    className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-black text-foreground"
                  >
                    <option value="class_name">Sort: Class → Name</option>
                    <option value="section_class">Sort: Section → Class</option>
                    <option value="name_asc">Sort: Name (A–Z)</option>
                    <option value="date_desc">Sort: Date (Newest)</option>
                    <option value="date_asc">Sort: Date (Oldest)</option>
                    <option value="amount_desc">Sort: Amount (High–Low)</option>
                    <option value="receipt_asc">Sort: Receipt #</option>
                  </select>
                  <input
                    type="text"
                    aria-label="Search extracted students"
                    value={reviewSearch}
                    onChange={(e) => setReviewSearch(e.target.value)}
                    placeholder="Filter name, class, receipt…"
                    className="w-40 sm:w-48 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:border-emerald-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const usedTerms = new Set(rows.filter((r) => r.academic_year === academicYear).map((r) => r.term_number));
                      const nextTerm: SettlementTermKey = !usedTerms.has('1') ? '1' : !usedTerms.has('2') ? '2' : !usedTerms.has('3') ? '3' : '1';
                      setRows((prev) => [
                        ...prev,
                        {
                          uid: `ai-newterm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                          student_name: '',
                          class_label: 'Basic 1',
                          section: 'primary',
                          term_number: nextTerm,
                          academic_year: academicYear,
                          amount: parseFloat(defaultRate) || 0,
                          receipt_no: '',
                          payment_date: '',
                          source_file: 'Manual Add',
                        },
                      ]);
                      setActiveTermYearFilter('all');
                      toast.success(`Added a new ${academicYear}/${parseInt(academicYear, 10) + 1} · ${termLabel(nextTerm)} row.`);
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-[11px] font-black transition-colors"
                    title="Start a new term bucket or add a blank student row"
                  >
                    Add a row in a new term
                  </button>
                  {rows.some((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.payment_date)) && (
                    <button
                      type="button"
                      onClick={handleAutoClassifyByDates}
                      className="px-2.5 py-1.5 rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/15 text-primary text-[11px] font-black transition-colors"
                      title="Automatically move dated rows into their exact Academic Year & Term (Sep–Dec = 1st, Jan–Apr = 2nd, May–Aug = 3rd)"
                    >
                      Sort into terms by date
                    </button>
                  )}
                  {aiUsed && (
                    <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black text-emerald-800 dark:text-emerald-300">
                      Read with AI
                    </span>
                  )}
                </div>
              </div>
              </details>

              {buckets.map((bucket) => {
                const priCount = bucket.rows.filter((x) => x.section === 'primary').length;
                const jssCount = bucket.rows.filter((x) => x.section === 'junior_secondary').length;
                const sssCount = bucket.rows.filter((x) => x.section === 'senior_secondary').length;
                const bucketTermKey = `${bucket.year}|${bucket.term}`;
                const isIncluded = !excludedTermYearKeys.includes(bucketTermKey);
                return (
                  <div key={`${bucket.year}-${bucket.term}-${bucket.section}`} className={`rounded-xl border bg-background overflow-hidden transition-opacity ${isIncluded ? 'border-border' : 'border-dashed border-border opacity-60'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/40 border-b border-border px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5" title="Include or exclude this term when saving">
                          <input
                            type="checkbox"
                            checked={isIncluded}
                            onChange={() => toggleSaveTermKey(bucketTermKey)}
                            className="h-4 w-4 accent-primary"
                          />
                          <span className="rounded-lg bg-primary text-primary-foreground px-2.5 py-0.5 text-[11px] font-black">
                            {bucket.year}/{parseInt(bucket.year, 10) + 1} · {termLabel(bucket.term)}
                          </span>
                        </label>
                        {bucket.section !== 'all' ? (
                          <span className="rounded-lg border border-border bg-card px-2 py-0.5 text-[11px] font-black text-foreground">
                            {sectionLabel(bucket.section)}
                          </span>
                        ) : (
                          <span className="text-[11px] font-bold text-muted-foreground">
                            {[priCount > 0 ? `Primary: ${priCount}` : '', jssCount > 0 ? `JSS: ${jssCount}` : '', sssCount > 0 ? `SSS: ${sssCount}` : ''].filter(Boolean).join(' · ')}
                          </span>
                        )}
                        {(savedCounts.get(bucketTermKey) ?? 0) > 0 && (
                          <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                            {savedCounts.get(bucketTermKey)} already saved, {mergeMode === 'append' ? 'these will be added' : 'these will replace them'}
                          </span>
                        )}
                        <span className="text-xs font-bold text-muted-foreground">
                          {bucket.rows.length} student{bucket.rows.length === 1 ? '' : 's'} ·{' '}
                          <strong className="text-foreground">
                            {curSym}{Math.round(bucket.total).toLocaleString()}
                          </strong>
                          {(() => {
                            const dates = bucket.rows.map((x) => x.payment_date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
                            if (dates.length === 0) return null;
                            const span = dates[0] === dates[dates.length - 1]
                              ? fmtDmy(dates[0])
                              : `${fmtDmy(dates[0])} – ${fmtDmy(dates[dates.length - 1])}`;
                            return <span className="ml-1.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">· {span}</span>;
                          })()}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {bucket.rows.some((r) => !r.amount || r.amount <= 0) && (
                          <button
                            type="button"
                            onClick={() => {
                              const fillFee = parseFloat(defaultRate) || 20000;
                              setRows((prev) =>
                                prev.map((r) =>
                                  r.academic_year === bucket.year &&
                                    r.term_number === bucket.term &&
                                    (bucket.section === 'all' || r.section === bucket.section) &&
                                    (!r.amount || r.amount <= 0)
                                    ? { ...r, amount: fillFee }
                                    : r,
                                ),
                              );
                              toast.success(`Filled missing fees with ${curSym}${fillFee.toLocaleString()}.`);
                            }}
                            className="rounded-lg border border-emerald-600/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-2 py-1 text-[10px] font-black text-emerald-800 dark:text-emerald-300"
                          >
                            Fill Missing ({curSym}{(parseFloat(defaultRate) || 20000).toLocaleString()})
                          </button>
                        )}
                        <select
                          aria-label="Reassign bucket academic year"
                          value={bucket.year}
                          onChange={(e) =>
                            updateBucket(bucket.year, bucket.term, bucket.section, {
                              academic_year: e.target.value,
                            })
                          }
                          className="rounded-lg border border-border bg-card px-2 py-1 text-[11px] font-bold text-foreground"
                        >
                          {Array.from(new Set([...SESSION_YEAR_OPTIONS, bucket.year])).sort().map((y) => (
                            <option key={y} value={y}>{y}/{parseInt(y, 10) + 1}</option>
                          ))}
                        </select>
                        <select
                          aria-label="Reassign bucket term"
                          value={bucket.term}
                          onChange={(e) =>
                            updateBucket(bucket.year, bucket.term, bucket.section, {
                              term_number: e.target.value as SettlementTermKey,
                            })
                          }
                          className="rounded-lg border border-border bg-card px-2 py-1 text-[11px] font-bold text-foreground"
                        >
                          <option value="1">1st Term</option>
                          <option value="2">2nd Term</option>
                          <option value="3">3rd Term</option>
                        </select>
                        {bucket.section !== 'all' && (
                          <select
                            aria-label="Reassign bucket section"
                            value={bucket.section}
                            onChange={(e) =>
                              updateBucket(bucket.year, bucket.term, bucket.section, {
                                section: e.target.value as ExtractedSection,
                              })
                            }
                            className="rounded-lg border border-border bg-card px-2 py-1 text-[11px] font-bold text-foreground"
                          >
                            <option value="primary">Primary</option>
                            <option value="junior_secondary">Junior Sec (JNR)</option>
                            <option value="senior_secondary">Senior Sec (SNR)</option>
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setRows((prev) => [
                              ...prev,
                              {
                                uid: `ai-add-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                student_name: '',
                                class_label: bucket.section === 'junior_secondary' ? 'JSS 1' : bucket.section === 'senior_secondary' ? 'SS 1' : 'Basic 1',
                                section: bucket.section === 'all' ? 'primary' : bucket.section,
                                term_number: bucket.term,
                                academic_year: bucket.year,
                                amount: parseFloat(defaultRate) || 0,
                                receipt_no: '',
                                payment_date: '',
                                source_file: 'Manual Add',
                              },
                            ]);
                          }}
                          className="rounded-lg border border-border bg-card hover:bg-muted px-2 py-1 text-[10px] font-black text-foreground"
                          title="Add a missing student directly into this term"
                        >
                          + Row
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRows((prev) =>
                              prev.filter(
                                (r) =>
                                  !(
                                    r.academic_year === bucket.year &&
                                    r.term_number === bucket.term &&
                                    (bucket.section === 'all' || r.section === bucket.section)
                                  ),
                              ),
                            );
                            toast.info(`Removed ${bucket.year}/${parseInt(bucket.year, 10) + 1} · ${termLabel(bucket.term)} from import.`);
                          }}
                          className="rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2 py-1 text-[10px] font-black text-rose-700 dark:text-rose-300"
                          title="Remove this term bucket from the import"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                    {/* Mobile-First Thumb-Friendly Editable Cards */}
                    <div className="sm:hidden divide-y divide-border/70">
                      {bucket.rows.map((r, i) => (
                        <div key={r.uid} className={`p-2.5 space-y-2 ${warn(r).length > 0 ? 'bg-amber-500/5' : ''}`}>
                          {warn(r).length > 0 && (
                            <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300">{warn(r).join(' · ')}</p>
                          )}
                          {askNear(r)}
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono font-black text-muted-foreground w-5 shrink-0">#{i + 1}</span>
                            <input
                              type="text"
                              aria-label={`Edit name for row ${i + 1}`}
                              value={r.student_name}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((x) => (x.uid === r.uid ? { ...x, student_name: e.target.value } : x)),
                                )
                              }
                              placeholder="Student Name"
                              className="flex-1 min-h-9 rounded-lg border border-border bg-card px-2.5 py-1 text-sm font-bold text-foreground focus:border-emerald-600 focus:outline-none"
                            />
                            <select
                              aria-label={`Move ${r.student_name} to another term`}
                              value={r.term_number}
                              onChange={(e) => {
                                const nextT = e.target.value as SettlementTermKey;
                                setRows((prev) => prev.map((x) => (x.uid === r.uid ? { ...x, term_number: nextT } : x)));
                              }}
                              className="min-h-9 rounded-lg border border-border bg-card px-1.5 py-1 text-[11px] font-black text-foreground shrink-0"
                            >
                              <option value="1">T1</option>
                              <option value="2">T2</option>
                              <option value="3">T3</option>
                            </select>
                            <button
                              type="button"
                              aria-label={`Remove ${r.student_name}`}
                              onClick={() => setRows((prev) => prev.filter((x) => x.uid !== r.uid))}
                              className="p-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 shrink-0"
                            >
                              <TrashIcon className="h-4 w-4" />
                            </button>
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <select
                              aria-label={`Class for ${r.student_name}`}
                              value={r.class_label}
                              onChange={(e) => {
                                const nextCls = e.target.value;
                                setRows((prev) =>
                                  prev.map((x) =>
                                    x.uid === r.uid
                                      ? { ...x, class_label: nextCls, section: inferSectionFromClass(nextCls) }
                                      : x,
                                  ),
                                );
                              }}
                              className="min-h-9 rounded-lg border border-border bg-card px-2 py-1 text-xs font-bold text-foreground focus:border-emerald-600 focus:outline-none"
                            >
                              <option value="">Select Class…</option>
                              {r.class_label && !AI_GRADE_GROUPS.some((g) => g.classes.includes(r.class_label)) && (
                                <option value={r.class_label}>{r.class_label}</option>
                              )}
                              {AI_GRADE_GROUPS.map((g) => (
                                <optgroup key={g.label} label={g.label}>
                                  {g.classes.map((c) => (
                                    <option key={c} value={c}>{c}</option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                            <input
                              type="number"
                              inputMode="numeric"
                              min={0}
                              aria-label={`Amount for ${r.student_name}`}
                              value={r.amount || ''}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((x) => (x.uid === r.uid ? { ...x, amount: Number(e.target.value) || 0, flags: x.flags?.filter((f) => f !== 'fee_guessed') } : x)),
                                )
                              }
                              placeholder="Amount"
                              className="min-h-9 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold tabular-nums text-foreground focus:border-emerald-600 focus:outline-none"
                            />
                            <input
                              type="text"
                              aria-label={`Receipt for ${r.student_name}`}
                              value={r.receipt_no}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((x) => (x.uid === r.uid ? { ...x, receipt_no: e.target.value } : x)),
                                )
                              }
                              placeholder="Receipt #"
                              className="min-h-9 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-mono font-bold text-foreground focus:border-emerald-600 focus:outline-none"
                            />
                            <input
                              type="date"
                              aria-label={`Payment date for ${r.student_name}`}
                              value={r.payment_date}
                              onChange={(e) => {
                                const nextDate = e.target.value;
                                const derived = forcedTermMode === 'auto' ? decipherTermAndYearFromDate(nextDate) : null;
                                setRows((prev) =>
                                  prev.map((x) =>
                                    x.uid === r.uid
                                      ? {
                                        ...x,
                                        payment_date: nextDate,
                                        ...(derived ? { term_number: derived.term, academic_year: derived.year } : {}),
                                      }
                                      : x,
                                  ),
                                );
                              }}
                              className="min-h-9 rounded-lg border border-border bg-card px-2 py-1 text-xs font-semibold text-foreground focus:border-emerald-600 focus:outline-none"
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop Editable Table */}
                    <div className="hidden sm:block overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-border bg-muted/20 text-[10px] font-black uppercase text-muted-foreground">
                            <th className="px-2.5 py-1.5">#</th>
                            <th className="px-2.5 py-1.5">Student Name</th>
                            <th className="px-2.5 py-1.5">Class</th>
                            <th className="px-2.5 py-1.5 text-right">Amount</th>
                            <th className="px-2.5 py-1.5">Receipt #</th>
                            <th className="px-2.5 py-1.5">Date</th>
                            <th className="px-2 py-1.5"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {bucket.rows.map((r, i) => (
                            <tr key={r.uid} className="hover:bg-muted/20">
                              <td className="px-2 py-1 text-muted-foreground font-mono">{i + 1}</td>
                              <td className="px-2 py-1">
                                <input
                                  type="text"
                                  aria-label={`Edit name for row ${i + 1}`}
                                  value={r.student_name}
                                  onChange={(e) =>
                                    setRows((prev) =>
                                      prev.map((x) => (x.uid === r.uid ? { ...x, student_name: e.target.value } : x)),
                                    )
                                  }
                                  title={warn(r).join(' · ') || undefined}
                                  className="w-full min-w-[140px] rounded border border-transparent hover:border-border focus:border-emerald-600 bg-transparent px-1.5 py-0.5 text-xs font-bold text-foreground focus:outline-none"
                                />
                                {askNear(r)}
                              </td>
                              <td className="px-2 py-1">
                                {warn(r).some((w) => w !== 'No receipt number' && w !== 'Name to confirm') && (
                                  <p className="px-1 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                    {warn(r).filter((w) => w !== 'No receipt number' && w !== 'Name to confirm').join(' · ')}
                                  </p>
                                )}
                                <select
                                  aria-label={`Edit class for ${r.student_name}`}
                                  value={r.class_label}
                                  onChange={(e) => {
                                    const nextCls = e.target.value;
                                    setRows((prev) =>
                                      prev.map((x) =>
                                        x.uid === r.uid
                                          ? { ...x, class_label: nextCls, section: inferSectionFromClass(nextCls) }
                                          : x,
                                      ),
                                    );
                                  }}
                                  className="w-28 rounded border border-transparent hover:border-border focus:border-emerald-600 bg-transparent px-1 py-0.5 text-xs font-bold text-foreground focus:outline-none"
                                >
                                  <option value="">Class…</option>
                                  {r.class_label && !AI_GRADE_GROUPS.some((g) => g.classes.includes(r.class_label)) && (
                                    <option value={r.class_label}>{r.class_label}</option>
                                  )}
                                  {AI_GRADE_GROUPS.map((g) => (
                                    <optgroup key={g.label} label={g.label}>
                                      {g.classes.map((c) => (
                                        <option key={c} value={c}>{c}</option>
                                      ))}
                                    </optgroup>
                                  ))}
                                </select>
                              </td>
                              <td className="px-2 py-1 text-right">
                                <input
                                  type="number"
                                  min={0}
                                  aria-label={`Edit amount for ${r.student_name}`}
                                  value={r.amount || ''}
                                  onChange={(e) =>
                                    setRows((prev) =>
                                      prev.map((x) => (x.uid === r.uid ? { ...x, amount: Number(e.target.value) || 0, flags: x.flags?.filter((f) => f !== 'fee_guessed') } : x)),
                                    )
                                  }
                                  className="w-24 text-right rounded border border-transparent hover:border-border focus:border-emerald-600 bg-transparent px-1.5 py-0.5 text-xs font-bold tabular-nums text-foreground focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1">
                                <input
                                  type="text"
                                  aria-label={`Edit receipt for ${r.student_name}`}
                                  value={r.receipt_no}
                                  onChange={(e) =>
                                    setRows((prev) =>
                                      prev.map((x) => (x.uid === r.uid ? { ...x, receipt_no: e.target.value } : x)),
                                    )
                                  }
                                  placeholder="Receipt #"
                                  className="w-24 rounded border border-transparent hover:border-border focus:border-emerald-600 bg-transparent px-1.5 py-0.5 text-xs font-mono font-bold text-foreground focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1 whitespace-nowrap">
                                <input
                                  type="date"
                                  aria-label={`Edit date for ${r.student_name}`}
                                  value={r.payment_date}
                                  onChange={(e) => {
                                    const nextDate = e.target.value;
                                    setRows((prev) =>
                                      prev.map((x) => (x.uid === r.uid ? { ...x, payment_date: nextDate } : x)),
                                    );
                                  }}
                                  className="rounded border border-transparent hover:border-border focus:border-primary bg-transparent px-1 py-0.5 text-xs font-semibold text-foreground focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <select
                                    aria-label={`Move ${r.student_name} to another term`}
                                    value={r.term_number}
                                    onChange={(e) => {
                                      const nextT = e.target.value as SettlementTermKey;
                                      setRows((prev) => prev.map((x) => (x.uid === r.uid ? { ...x, term_number: nextT } : x)));
                                    }}
                                    title="Move this student to another term"
                                    className="rounded border border-border bg-card px-1 py-0.5 text-[10px] font-black text-foreground"
                                  >
                                    <option value="1">T1</option>
                                    <option value="2">T2</option>
                                    <option value="3">T3</option>
                                  </select>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${r.student_name}`}
                                    onClick={() => setRows((prev) => prev.filter((x) => x.uid !== r.uid))}
                                    className="p-1 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                                  >
                                    <TrashIcon className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {/* Fast Bottom Add Rows Footer (Mobile & Desktop) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-muted/20 px-3 py-2">
                      <span className="text-[11px] font-bold text-muted-foreground">
                        Need more students in {bucket.year}/{parseInt(bucket.year, 10) + 1} · {termLabel(bucket.term)}?
                      </span>
                      <div className="flex items-center gap-1.5">
                        {([1, 5] as const).map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => {
                              const baseCls = bucket.section === 'junior_secondary' ? 'JSS 1' : bucket.section === 'senior_secondary' ? 'SS 1' : 'Basic 1';
                              const baseSec: ExtractedSection = bucket.section === 'all' ? 'primary' : bucket.section;
                              const baseAmt = parseFloat(defaultRate) || 0;
                              const created: ReviewRow[] = Array.from({ length: cnt }).map((_, k) => ({
                                uid: `ai-add-${Date.now()}-${k}-${Math.random().toString(36).slice(2, 6)}`,
                                student_name: '',
                                class_label: baseCls,
                                section: baseSec,
                                term_number: bucket.term,
                                academic_year: bucket.year,
                                amount: baseAmt,
                                receipt_no: '',
                                payment_date: '',
                                source_file: 'Manual Add',
                              }));
                              setRows((prev) => [...prev, ...created]);
                              toast.success(`Added ${cnt} blank row${cnt === 1 ? '' : 's'} to ${termLabel(bucket.term)}.`);
                            }}
                            className="min-h-8 rounded-lg border border-primary/35 bg-primary/10 hover:bg-primary/15 px-2.5 py-1 text-[11px] font-black text-primary transition-colors"
                          >
                            + Add {cnt} Row{cnt === 1 ? '' : 's'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Mobile-Native Safe-Area Sticky Footer (2 Steps) */}
        <div className="shrink-0 border-t border-border bg-card px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2">
          {wizardStep === 2 && savedCounts.size > 0 && (
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={mergeMode === 'append'}
                onChange={(e) => setMergeMode(e.target.checked ? 'append' : 'replace')}
                className="h-5 w-5 accent-primary"
              />
              <span>Keep the learners already saved. Untick to put this list in their place.</span>
            </label>
          )}
          <div className="flex items-center gap-2">
            {wizardStep === 1 ? (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-12 rounded-xl border border-border bg-background hover:bg-muted px-4 py-2 text-xs font-bold text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={rows.length === 0 || extracting}
                  onClick={() => setWizardStep(2)}
                  className="flex-1 inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary/90 px-4 py-2 text-xs font-black text-primary-foreground shadow-sm transition-colors disabled:opacity-40"
                >
                  <span>Check {rows.length} learner{rows.length === 1 ? '' : 's'}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setWizardStep(1)}
                  className="min-h-12 rounded-xl border border-border bg-background hover:bg-muted px-3.5 py-2 text-xs font-bold text-foreground shrink-0"
                >
                  ← Add Files
                </button>
                <button
                  type="button"
                  disabled={selectedRowsToSave.length === 0 || extracting}
                  onClick={() => handleRouteAndApply('register')}
                  className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border bg-background hover:bg-muted px-3 py-2 text-xs font-black text-foreground disabled:opacity-40 shrink-0"
                  title="Save, then open the learner list to edit it"
                >
                  Save and edit
                </button>
                <button
                  type="button"
                  disabled={selectedRowsToSave.length === 0 || extracting}
                  onClick={() => handleRouteAndApply('settlement')}
                  className="flex-1 inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary/90 px-3.5 py-2 text-xs font-black text-primary-foreground shadow-sm transition-colors disabled:opacity-40"
                  title="Save, then see the account statement, learner list and settlement together"
                >
                  <CheckCircleIcon className="h-4 w-4 shrink-0" />
                  <span>
                    Save and see the papers ({selectedRowsToSave.length})
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
