'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { financeStore } from '@/lib/finance/workspace-sync';
import { SparklesIcon, TrashIcon, XMarkIcon, CheckCircleIcon, ArrowPathIcon } from '@/lib/icons';
import { extractDocumentText, prepareFinanceFilePayload } from '@/lib/files/extract-document-text';
import {
  classifyBillingSection,
  collectionGradeRank,
  compareReceiptNumbers,
  normalizeCollectionClass,
  smartTitleCaseName,
} from '@/lib/billing/class-grouping';
import type { ManualSheetEntry } from './ManualCollectionSheetPanel';
import type { SettlementConfig, SettlementSection, SettlementSourceAudit, SettlementTermKey } from './SpecialSettlementSheetPanel';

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
  /** Preserved when a saved register is re-opened for review so the system-student link is never lost on save */
  orig_uid?: string;
  student_id?: string | null;
  on_system?: boolean;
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
  { label: 'Senior Secondary (SSS 1–3)', classes: ['SSS 1', 'SSS 2', 'SSS 3'] },
];

function inferSectionFromClass(cls: string): ExtractedSection {
  return classifyBillingSection(cls);
}

function decipherTermAndYearFromDate(iso: string): { term: SettlementTermKey; year: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const yr = parseInt(iso.slice(0, 4), 10);
  const mo = parseInt(iso.slice(5, 7), 10);
  const term: SettlementTermKey = mo >= 9 ? '1' : mo <= 4 ? '2' : '3';
  const year = String(mo <= 8 ? yr - 1 : yr);
  return { term, year };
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

function nameTokenKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1)
    .sort()
    .join(' ');
}

function computeAuditChecksum(schoolId: string, year: string, term: SettlementTermKey, rows: ManualSheetEntry[]): string {
  const receipts = rows.map((r) => (r.receipt_no || '').trim()).filter(Boolean).sort();
  const totalAmount = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const src = `${schoolId}|${year}|${term}|${rows.length}|${totalAmount}|${receipts.join(',')}`;
  let h = 2166136261;
  for (let i = 0; i < src.length; i++) {
    h ^= src.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `AUD-${(h >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

function buildSourceAudit(schoolId: string, year: string, term: SettlementTermKey, rows: ManualSheetEntry[]): SettlementSourceAudit {
  const receipts = rows.map((r) => (r.receipt_no || '').trim()).filter(Boolean).sort();
  const dates = rows.map((r) => (r.payment_date || '').trim()).filter(Boolean).sort();
  const receiptRange =
    receipts.length === 0
      ? undefined
      : receipts.length === 1
        ? receipts[0]
        : `${receipts[0]} – ${receipts[receipts.length - 1]}`;
  const paymentPeriod =
    dates.length === 0
      ? undefined
      : dates[0] === dates[dates.length - 1]
        ? fmtDmy(dates[0])
        : `${fmtDmy(dates[0])} – ${fmtDmy(dates[dates.length - 1])}`;

  return {
    termNumber: term,
    receiptedCount: rows.length,
    totalAmount: rows.reduce((s, r) => s + (Number(r.amount) || 0), 0),
    receiptRange,
    paymentPeriod,
    checksum: computeAuditChecksum(schoolId, year, term, rows),
    linkedAt: new Date().toISOString(),
  };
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
  const [mergeMode, setMergeMode] = useState<'append' | 'replace'>('replace');
  const [syncSettlement, setSyncSettlement] = useState(true);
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
    setSyncSettlement(true);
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

  const issueStats = useMemo(() => {
    let missingClass = 0;
    let missingReceipt = 0;
    let missingFee = 0;
    for (const r of rows) {
      if (!r.class_label.trim()) missingClass++;
      if (!r.receipt_no.trim()) missingReceipt++;
      if (!r.amount || r.amount <= 0) missingFee++;
    }
    return { missingClass, missingReceipt, missingFee, total: missingClass + missingReceipt + missingFee };
  }, [rows]);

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
      if (onlyIssues && r.class_label.trim() && r.receipt_no.trim() && r.amount > 0) return false;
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
  }, [rows, groupMode, sortMode, activeFileFilter, activeTermYearFilter, reviewSearch, onlyIssues]);

  if (!open || typeof document === 'undefined') return null;

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    if (!schoolId) {
      toast.error('Please select a partner school first.');
      return;
    }
    const files = Array.from(fileList).slice(0, 12);
    setExtracting(true);
    setStatusText(`Reading ${files.length} file${files.length === 1 ? '' : 's'}…`);

    let totalExtracted = 0;
    let succeededFiles = 0;
    const failedNames: string[] = [];

    try {
      // Process each file sequentially so multi-document uploads are isolated, reliable, and never time out together
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setStatusText(`File ${i + 1}/${files.length}: Reading ${f.name}…`);
        try {
          const prepared = await prepareFinanceFilePayload(f, (msg) => setStatusText(`File ${i + 1}/${files.length}: ${msg}`));
          if (prepared.text.length < 5 && !prepared.imageDataUrl) {
            failedNames.push(f.name);
            continue;
          }

          setStatusText(`File ${i + 1}/${files.length}: Extracting rows from ${f.name}…`);
          const res = await fetch('/api/ai/finance-extract', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              schoolName,
              defaultAcademicYear: academicYear,
              defaultTerm: termNumber,
              forcedTerm: forcedTermMode === 'auto' ? '' : forcedTermMode,
              defaultRate: parseFloat(defaultRate) || 0,
              files: [prepared],
            }),
          });
          let json = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(json.error || `Failed on ${f.name}`);

          // 2nd-pass OCR safety net if Vision AI returned 0 rows on an uploaded photo
          if ((!Array.isArray(json.rows) || json.rows.length === 0) && prepared.imageDataUrl) {
            setStatusText(`File ${i + 1}/${files.length}: Running backup OCR on ${f.name}…`);
            const ocr = await extractDocumentText(f, 32_000, (m) => setStatusText(m), { preserveLines: true });
            if (ocr.text.trim().length >= 5) {
              const retryRes = await fetch('/api/ai/finance-extract', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  schoolName,
                  defaultAcademicYear: academicYear,
                  defaultTerm: termNumber,
                  forcedTerm: forcedTermMode === 'auto' ? '' : forcedTermMode,
                  defaultRate: parseFloat(defaultRate) || 0,
                  files: [{ name: f.name, text: ocr.text }],
                }),
              });
              if (retryRes.ok) json = await retryRes.json().catch(() => json);
            }
          }

          const incoming: ReviewRow[] = (Array.isArray(json.rows) ? json.rows : []).map((r: any, idx: number) => {
            const normClass = normalizeCollectionClass(String(r.class_label || ''));
            return {
              uid: `ai-${Date.now()}-${i}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
              student_name: smartTitleCaseName(String(r.student_name || '')),
              class_label: normClass,
              section: normClass
                ? classifyBillingSection(normClass)
                : (r.section === 'junior_secondary' || r.section === 'senior_secondary' ? r.section : 'primary'),
              term_number: r.term_number === '2' || r.term_number === '3' ? r.term_number : '1',
              academic_year: String(r.academic_year || academicYear),
              amount: Number(r.amount) || 0,
              receipt_no: String(r.receipt_no || '').trim(),
              payment_date: String(r.payment_date || '').trim(),
              source_file: f.name,
            };
          });

          if (incoming.length > 0) {
            if (json.aiUsed) setAiUsed(true);
            setRows((prev) => [...prev, ...incoming]);
            totalExtracted += incoming.length;
            succeededFiles++;
          } else {
            failedNames.push(f.name);
          }
        } catch {
          failedNames.push(f.name);
        }
      }

      if (totalExtracted === 0) {
        toast.error('No student rows could be extracted. Try a clearer PDF, Excel, Word, CSV, or photo.');
        return;
      }

      if (failedNames.length > 0) {
        toast.warning(`Extracted ${totalExtracted} rows from ${succeededFiles} file(s). Could not read: ${failedNames.join(', ')}.`);
      } else {
        toast.success(`Extracted ${totalExtracted} student row${totalExtracted === 1 ? '' : 's'} from ${succeededFiles} file${succeededFiles === 1 ? '' : 's'}.`);
      }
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
      toast.error('Paste some student names, amounts, or receipt rows first.');
      return;
    }
    if (!schoolId) {
      toast.error('Please select a partner school first.');
      return;
    }
    setExtracting(true);
    setStatusText('AI is extracting names, classes, amounts, receipts & dates from pasted text…');
    try {
      const res = await fetch('/api/ai/finance-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolName,
          defaultAcademicYear: academicYear,
          defaultTerm: termNumber,
          forcedTerm: forcedTermMode === 'auto' ? '' : forcedTermMode,
          defaultRate: parseFloat(defaultRate) || 0,
          files: [{ name: 'Pasted List', text: cleaned }],
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'AI extraction failed');
      const incoming: ReviewRow[] = (Array.isArray(json.rows) ? json.rows : []).map((r: any, idx: number) => ({
        uid: `ai-paste-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        student_name: String(r.student_name || ''),
        class_label: String(r.class_label || ''),
        section: r.section === 'junior_secondary' || r.section === 'senior_secondary' ? r.section : 'primary',
        term_number: r.term_number === '2' || r.term_number === '3' ? r.term_number : '1',
        academic_year: String(r.academic_year || academicYear),
        amount: Number(r.amount) || 0,
        receipt_no: String(r.receipt_no || ''),
        payment_date: String(r.payment_date || ''),
        source_file: 'Pasted List',
      }));
      if (incoming.length === 0) {
        toast.info('No student rows could be detected in that pasted text.');
        return;
      }
      setAiUsed(Boolean(json.aiUsed));
      setRows((prev) => [...prev, ...incoming]);
      setPasteText('');
      setShowPasteBox(false);
      setWizardStep(2);
      toast.success(`Extracted ${incoming.length} student row${incoming.length === 1 ? '' : 's'} from pasted text.`);
    } catch (err: any) {
      toast.error(err?.message || 'Could not extract pasted text.');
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

  const handleRouteAndApply = (destination: 'register' | 'settlement' = 'register') => {
    if (selectedRowsToSave.length === 0 || !schoolId || typeof window === 'undefined') {
      toast.error('Select at least one term to save.');
      return;
    }
    const shouldSyncSettlement = syncSettlement || destination === 'settlement';

    // 1. Group selected rows by Year + Term for Fee Collection Register storage
    const byYearTerm = new Map<string, { year: string; term: SettlementTermKey; incoming: ReviewRow[] }>();
    for (const r of selectedRowsToSave) {
      const k = `${r.academic_year}|${r.term_number}`;
      const slot = byYearTerm.get(k);
      if (slot) slot.incoming.push(r);
      else byYearTerm.set(k, { year: r.academic_year, term: r.term_number, incoming: [r] });
    }

    let totalAdded = 0;
    const affectedTerms = new Set<SettlementTermKey>();
    const affectedSections = new Set<ExtractedSection>();
    const mergedByYearTerm = new Map<string, ManualSheetEntry[]>();

    // Replace mode only rewrites the Year · Term buckets this Review covers (loaded from SBS or being saved).
    // Other saved terms/years are NEVER touched, so importing one term can't erase another.
    if (mergeMode === 'replace' && typeof window !== 'undefined') {
      try {
        const scope = new Set<string>([...loadedScopeKeys, ...Array.from(byYearTerm.keys())]);
        scope.forEach((k) => {
          const [yr, tm] = k.split('|');
          if (!yr || !tm) return;
          financeStore.removeItem(`rillcod_manual_collection_sheet_${schoolId}_${yr}_T${tm}`);
          financeStore.removeItem(`rillcod_manual_sheet_v1_${schoolId}_${yr}_${tm}`);
        });
      } catch { /* ignore */ }
    }

    for (const { year, term, incoming } of byYearTerm.values()) {
      affectedTerms.add(term);
      const storageKey = `rillcod_manual_collection_sheet_${schoolId}_${year}_T${term}`;
      let existing: ManualSheetEntry[] = [];
      if (mergeMode === 'append') {
        try {
          const raw = localStorage.getItem(storageKey);
          if (raw) existing = JSON.parse(raw) as ManualSheetEntry[];
        } catch { /* ignore */ }
      }
      // Smart Upsert: enrich existing student rows in-place (fixing blank receipts/dates/classes) instead of creating duplicates
      const existingByName = new Map<string, number>();
      const working: ManualSheetEntry[] = existing.map((e, idx) => {
        existingByName.set(nameTokenKey(e.full_name), idx);
        return { ...e };
      });
      const incomingSeen = new Set<string>();
      for (const r of incoming) {
        if (!r.student_name.trim()) continue;
        affectedSections.add(r.section);
        const tk = nameTokenKey(r.student_name);
        const normCls = normalizeCollectionClass(r.class_label) || r.class_label.trim() || (r.section === 'junior_secondary' ? 'JSS 1' : r.section === 'senior_secondary' ? 'SS 1' : 'Basic 1');
        const cleanRcpt = r.receipt_no.trim();
        const cleanDate = r.payment_date.trim();
        const dedupKey = `${tk}|${cleanRcpt.toLowerCase()}`;
        if (incomingSeen.has(dedupKey)) continue;
        incomingSeen.add(dedupKey);

        const existingIdx = existingByName.get(tk);
        if (existingIdx !== undefined) {
          const prevRow = working[existingIdx];
          working[existingIdx] = {
            ...prevRow,
            full_name: smartTitleCaseName(r.student_name) || prevRow.full_name,
            class_label: normCls || prevRow.class_label,
            amount: r.amount > 0 ? r.amount : prevRow.amount,
            receipt_no: cleanRcpt || prevRow.receipt_no,
            payment_date: cleanDate || prevRow.payment_date,
          };
          totalAdded++;
        } else {
          existingByName.set(tk, working.length);
          working.push({
            uid: r.orig_uid || `ai-routed-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            student_id: r.student_id ?? null,
            full_name: smartTitleCaseName(r.student_name) || r.student_name.trim(),
            class_label: normCls,
            amount: r.amount,
            receipt_no: cleanRcpt,
            payment_date: cleanDate,
            on_system: Boolean(r.on_system),
          });
          totalAdded++;
        }
      }
      const merged = working.sort((a, b) => {
        const ra = collectionGradeRank(a.class_label);
        const rb = collectionGradeRank(b.class_label);
        if (ra !== rb) return ra - rb;
        const clsCmp = normalizeCollectionClass(a.class_label).localeCompare(
          normalizeCollectionClass(b.class_label),
          undefined,
          { numeric: true, sensitivity: 'base' },
        );
        if (clsCmp !== 0) return clsCmp;
        return a.full_name.localeCompare(b.full_name, undefined, { sensitivity: 'base' });
      });
      try {
        financeStore.setItem(storageKey, JSON.stringify(merged));
      } catch { /* ignore */ }
      mergedByYearTerm.set(`${year}|${term}`, merged);
    }

    // 2. Automatically sync Split & Settlement counts + activeTerms + Verified Source Audits per section
    if (shouldSyncSettlement) {
      const years = Array.from(new Set([
        ...selectedRowsToSave.map((r) => r.academic_year),
        ...loadedScopeKeys.map((k) => k.split('|')[0]).filter(Boolean),
      ]));
      const classifyRowSection = (cls: string): ExtractedSection => classifyBillingSection(cls);

      for (const yr of years) {
        const startYr = parseInt(yr, 10) || parseInt(academicYear, 10) || new Date().getFullYear();
        const termEntries: Record<SettlementTermKey, ManualSheetEntry[]> = { '1': [], '2': [], '3': [] };
        (['1', '2', '3'] as const).forEach((t) => {
          const fromMem = mergedByYearTerm.get(`${yr}|${t}`);
          if (fromMem) {
            termEntries[t] = fromMem;
          } else {
            try {
              const raw = localStorage.getItem(`rillcod_manual_collection_sheet_${schoolId}_${yr}_T${t}`);
              if (raw) termEntries[t] = JSON.parse(raw) as ManualSheetEntry[];
            } catch { /* ignore */ }
          }
        });

        const updateSettlementSection = (sec: SettlementSection) => {
          const key = `rillcod_special_settlement_${schoolId}_${startYr}_${sec}`;
          let prev: Partial<SettlementConfig> = {};
          let hadPrev = false;
          try {
            const raw = localStorage.getItem(key);
            if (raw) { prev = JSON.parse(raw) as Partial<SettlementConfig>; hadPrev = true; }
          } catch { /* ignore */ }

          // Start fresh for pupils/sssPupils/sourceAudits so stale/deleted old terms are dropped cleanly
          const pupils = { t1: '', t2: '', t3: '' };
          const sssPupils = { t1: '', t2: '', t3: '' };
          const sourceAudits: Partial<Record<SettlementTermKey, SettlementSourceAudit>> = {};
          const filledTerms: SettlementTermKey[] = [];

          (['1', '2', '3'] as const).forEach((t) => {
            const pKey = t === '1' ? 't1' : t === '2' ? 't2' : 't3';
            const allT = termEntries[t];
            if (sec === 'secondary') {
              const jssRows = allT.filter((e) => classifyRowSection(e.class_label) === 'junior_secondary');
              const sssRows = allT.filter((e) => classifyRowSection(e.class_label) === 'senior_secondary');
              if (jssRows.length + sssRows.length > 0) {
                pupils[pKey] = String(jssRows.length);
                sssPupils[pKey] = String(sssRows.length);
                filledTerms.push(t);
                sourceAudits[t] = {
                  ...buildSourceAudit(schoolId, yr, t, [...jssRows, ...sssRows]),
                  jssCount: jssRows.length,
                  sssCount: sssRows.length,
                };
              }
            } else {
              const secRows = allT.filter((e) => classifyRowSection(e.class_label) === sec);
              if (secRows.length > 0) {
                pupils[pKey] = String(secRows.length);
                filledTerms.push(t);
                sourceAudits[t] = buildSourceAudit(schoolId, yr, t, secRows);
              }
            }
          });

          if (filledTerms.length === 0) {
            // Nothing left for this section: clear stale counts instead of leaving old numbers behind
            if (hadPrev) {
              try {
                financeStore.setItem(key, JSON.stringify({ ...prev, pupils, sssPupils, sourceAudits: {} }));
              } catch { /* ignore */ }
            }
            return;
          }

          const nextCfg: Partial<SettlementConfig> = {
            ...prev,
            section: sec,
            pupils,
            sssPupils,
            includedTerms: filledTerms,
            scopeMode: filledTerms.length === 1 ? 'single_term' : 'full_session',
            activeTerm: filledTerms[0],
            sourceAudits,
          };
          try {
            financeStore.setItem(key, JSON.stringify(nextCfg));
          } catch { /* ignore */ }
        };

        updateSettlementSection('primary');
        updateSettlementSection('junior_secondary');
        updateSettlementSection('senior_secondary');
        updateSettlementSection('secondary');
      }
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

    // Notify every mounted Finance panel (Manual Entry, Statement, Split & Settlement) immediately
    window.dispatchEvent(new CustomEvent('rillcod-manual-sheet-updated', {
      detail: { openAllTerms: byYearTerm.size > 1 },
    }));

    toast.success(
      `Saved ${totalAdded} student${totalAdded === 1 ? '' : 's'} across ${byYearTerm.size} term${byYearTerm.size === 1 ? '' : 's'}${shouldSyncSettlement ? ' · Settlement synced' : ''}.`,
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
      affectedTerms: sortedTerms,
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
                AI Smart Import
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
              aria-label="Close AI Smart Import"
              className="min-h-9 min-w-9 flex items-center justify-center rounded-xl border border-border bg-card text-foreground hover:bg-muted shrink-0"
            >
              <XMarkIcon className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {([
              { id: 1 as const, label: '1. Upload Files' },
              { id: 2 as const, label: `2. Review & Save${rows.length > 0 ? ` (${rows.length})` : ''}` },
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
                  <span className="font-black uppercase tracking-wider text-muted-foreground mr-0.5">Target Term:</span>
                  {([
                    { id: 'auto' as const, label: 'Auto-Detect' },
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
                    <span>{rows.length > 0 ? 'Add More Files' : 'Select Files / Photos'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={extracting}
                    onClick={() => setShowPasteBox((v) => !v)}
                    className="inline-flex min-h-11 items-center rounded-xl border border-emerald-600/40 bg-card hover:bg-muted px-3.5 py-2 text-xs font-black text-emerald-800 dark:text-emerald-300 transition-colors disabled:opacity-50"
                  >
                    {showPasteBox ? 'Hide Paste Box' : 'Or Paste Text'}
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
                        <span>Extract Pasted Rows</span>
                      </button>
                    </div>
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground">
                  {extracting
                    ? statusText
                    : 'Select 1 or multiple PDFs, Excel, Word, CSV, or photos — each file is processed individually so nothing gets cut off.'}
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
                      onClick={() => setRows([])}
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

              {/* Grouping, Sorting, Search & Smart Audit Bar */}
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
                  {issueStats.total > 0 && (
                    <button
                      type="button"
                      onClick={() => setOnlyIssues((v) => !v)}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-black transition-colors ${onlyIssues
                        ? 'border-amber-600 bg-amber-600 text-white'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200 hover:bg-amber-500/20'
                        }`}
                      title="Show only rows missing class, receipt, or fee"
                    >
                      {onlyIssues ? 'Showing Needs Review' : `Needs Review (${issueStats.missingClass + issueStats.missingReceipt + issueStats.missingFee})`}
                    </button>
                  )}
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
                    + New Term / Row
                  </button>
                  {rows.some((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.payment_date)) && (
                    <button
                      type="button"
                      onClick={handleAutoClassifyByDates}
                      className="px-2.5 py-1.5 rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/15 text-primary text-[11px] font-black transition-colors"
                      title="Automatically move dated rows into their exact Academic Year & Term (Sep–Dec = 1st, Jan–Apr = 2nd, May–Aug = 3rd)"
                    >
                      Auto-Sort by Date
                    </button>
                  )}
                  {aiUsed && (
                    <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black text-emerald-800 dark:text-emerald-300">
                      AI Verified
                    </span>
                  )}
                </div>
              </div>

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
                        <div key={r.uid} className="p-2.5 space-y-2">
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
                                  prev.map((x) => (x.uid === r.uid ? { ...x, amount: Number(e.target.value) || 0 } : x)),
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
                                  className="w-full min-w-[140px] rounded border border-transparent hover:border-border focus:border-emerald-600 bg-transparent px-1.5 py-0.5 text-xs font-bold text-foreground focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1">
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
                                      prev.map((x) => (x.uid === r.uid ? { ...x, amount: Number(e.target.value) || 0 } : x)),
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
          {wizardStep === 2 && rows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <label className="inline-flex items-center gap-1.5 font-bold text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={mergeMode === 'append'}
                  onChange={(e) => setMergeMode(e.target.checked ? 'append' : 'replace')}
                  className="h-3.5 w-3.5 accent-emerald-700"
                />
                <span>Merge with existing saved rows (off = replace only the terms shown here)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-bold text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncSettlement}
                  onChange={(e) => setSyncSettlement(e.target.checked)}
                  className="h-3.5 w-3.5 accent-emerald-700"
                />
                <span>Also update Settlement</span>
              </label>
            </div>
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
                  <span>Review {rows.length} Student{rows.length === 1 ? '' : 's'} →</span>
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
                  className="flex-1 inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary/90 px-3.5 py-2 text-xs font-black text-primary-foreground shadow-sm transition-colors disabled:opacity-40"
                >
                  <CheckCircleIcon className="h-4 w-4 shrink-0" />
                  <span>
                    Save &amp; Open ({selectedRowsToSave.length}
                    {selectedTermCount > 1 ? ` · ${selectedTermCount} Terms` : ''})
                  </span>
                </button>
                <button
                  type="button"
                  disabled={selectedRowsToSave.length === 0 || extracting}
                  onClick={() => handleRouteAndApply('settlement')}
                  className="inline-flex min-h-12 items-center justify-center gap-1 rounded-xl border border-primary/40 bg-primary/10 hover:bg-primary/15 px-3 py-2 text-xs font-black text-primary transition-colors disabled:opacity-40 shrink-0"
                  title="Save these terms, sync counts into Split & Settlement, and open Settlement directly"
                >
                  <span>→ Settlement</span>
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
