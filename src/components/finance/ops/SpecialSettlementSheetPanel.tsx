'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { financeStore, flushFinanceWorkspace } from '@/lib/finance/workspace-sync';
import { PrinterIcon, EyeIcon, XMarkIcon, ArrowPathIcon, PlusIcon, TrashIcon, ArrowDownTrayIcon } from '@/lib/icons';
import { printHtml } from '@/lib/print/print-document';
import { buildDocumentSet, readTermBuckets, setDocumentsToSave, type SetSaveItem, type SetSource } from '@/lib/billing/document-set';
import { classifyBillingSection } from '@/lib/billing/class-grouping';
import {
  downloadStructuredDocx,
  downloadStructuredPdf,
  downloadXlsxWorkbook,
  type PdfTableSection,
  type XlsxSheetSpec,
} from '@/lib/billing/office-export';

interface TermPupilCounts {
  t1: string;
  t2: string;
  t3: string;
}

export interface SchoolShareRecipient {
  id: string;
  role: string;
  pct: string;
  accountNumber: string;
}

export type SettlementSection = 'primary' | 'junior_secondary' | 'senior_secondary' | 'secondary';
export type SettlementTermKey = '1' | '2' | '3';

export interface SettlementSourceAudit {
  termNumber: SettlementTermKey;
  sourceRef?: string;
  receiptedCount: number;
  totalAmount: number;
  receiptRange?: string;
  paymentPeriod?: string;
  jssCount?: number;
  sssCount?: number;
  checksum: string;
  linkedAt?: string;
}

export interface SettlementConfig {
  section: SettlementSection;
  documentTitle: string;
  sessionLabel: string;
  scopeMode: 'full_session' | 'single_term';
  activeTerm: SettlementTermKey;
  includedTerms?: SettlementTermKey[];
  enableDeduction: boolean;
  deductionLabel: string;
  includeSchoolShareDoc: boolean;
  /** When true and multiple terms are active, renders 1 separate Doc 2 payout sheet per term (1 Doc 1 + N Doc 2 pages) */
  doc2PerTerm?: boolean;
  grossPerPupil: string;
  /** Optional per-term fee overrides (e.g. if 1st Term was ₦15,000 and 2nd/3rd Term ₦20,000) */
  termGross?: Partial<Record<'t1' | 't2' | 't3', string>>;
  facilitiesPerPupil: string;
  sssGrossPerPupil: string;
  sssFacilitiesPerPupil: string;
  rillcodPct: string;
  pupils: TermPupilCounts;
  sssPupils: TermPupilCounts;
  schoolShareRecipients: SchoolShareRecipient[];
  preparedBy: string;
  auditedBy: string;
  approvedBy: string;
  sourceAudits?: Partial<Record<SettlementTermKey, SettlementSourceAudit>>;
}

export interface SettlementBankAccount {
  bank_name: string;
  account_name: string;
  account_number: string;
  label?: string;
}

interface SpecialSettlementSheetPanelProps {
  schoolId: string;
  schoolName: string;
  academicYear: string;
  termNumber: string;
  currency?: string;
  defaultRillcodPct?: string;
  defaultFlatRate?: string;
  syncedReceiptCount?: number;
  sourceAudit?: SettlementSourceAudit | null;
  editingRef?: string | null;
  bankAccounts?: SettlementBankAccount[];
  recalledConfig?: Partial<SettlementConfig> | null;
  onDocumentPrinted?: (info: {
    ref: string;
    title: string;
    amount: number;
    studentCount: number;
    html: string;
    config: SettlementConfig;
    /** Set when several terms are saved at once, one document each. */
    ownTerm?: { academicYear: string; termNumber: string };
  }) => void;
  /** Saved documents of this school, to show what is already saved. */
  savedDocs?: Array<{ ref: string; amount?: number; studentCount?: number; archived?: boolean }>;
  /** Saves the SBS and CS that go with this settlement, each as its own document. */
  onSaveStatements?: (docs: SetSaveItem[]) => void;
  preparedBy?: string;
  logoSrc?: string;
  onBackToSbs?: () => void;
  onChangeYear?: (year: string) => void;
  /** Open on this section and these terms, e.g. what an import has just saved. */
  openOn?: { section: SettlementSection; terms: SettlementTermKey[] } | null;
}

const STANDARD_DEFAULT_RECIPIENTS: SchoolShareRecipient[] = [
  { id: 'school', role: 'SCHOOL MANAGEMENT', pct: '100', accountNumber: '' },
];

const WOF_DEFAULT_RECIPIENTS: SchoolShareRecipient[] = [
  { id: 'school', role: 'SCHOOL', pct: '22', accountNumber: '' },
  { id: 'supervisor', role: 'SUPERVISOR', pct: '20', accountNumber: '' },
  { id: 'ag', role: 'A.G', pct: '18', accountNumber: '' },
  { id: 'za', role: 'Z.A', pct: '11', accountNumber: '' },
  { id: 'principal', role: 'PRINCIPAL', pct: '15', accountNumber: '' },
  { id: 'vp', role: 'VICE-PRINCIPAL', pct: '9', accountNumber: '' },
  { id: 'acct', role: 'ACCOUNTANT/AUDITOR/BOOKSHOP', pct: '3', accountNumber: '' },
  { id: 'sec', role: 'SECRETARY', pct: '2', accountNumber: '2150073130' },
];

const WOF_DEFAULTS = {
  documentTitle: 'WORD OF FAITH PRIMARY SCHOOL CODING LESSON',
  grossPerPupil: '20000',
  facilitiesPerPupil: '5000',
  rillcodPct: '65',
  preparedBy: 'Mrs. Omoregbee Osatohanmwen',
  auditedBy: 'Mrs. Uwagboe Happiness',
  approvedBy: 'Miss Happiness Ofarn',
};

function fmtNaira(amount: number, currency = 'NGN'): string {
  const sym = currency === 'USD' ? '$' : '₦';
  return `${sym}${Math.round(amount).toLocaleString('en-NG')}`;
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function termDisplayName(t: SettlementTermKey): string {
  return t === '1' ? 'FIRST TERM' : t === '2' ? 'SECOND TERM' : 'THIRD TERM';
}

function termShortLabel(t: SettlementTermKey): string {
  return t === '1' ? '1ST TERM' : t === '2' ? '2ND TERM' : '3RD TERM';
}

function resolveIncludedTerms(cfg: Partial<SettlementConfig>): SettlementTermKey[] {
  if (Array.isArray(cfg.includedTerms) && cfg.includedTerms.length > 0) {
    const ordered = (['1', '2', '3'] as const).filter((t) => cfg.includedTerms!.includes(t));
    if (ordered.length > 0) return ordered;
  }
  if (cfg.scopeMode === 'single_term' && (cfg.activeTerm === '1' || cfg.activeTerm === '2' || cfg.activeTerm === '3')) {
    return [cfg.activeTerm];
  }
  return ['1', '2', '3'];
}

function buildPeriodHeading(activeTerms: SettlementTermKey[], sessionLabel: string): string {
  if (activeTerms.length === 3) return sessionLabel;
  if (activeTerms.length === 1) return `${termDisplayName(activeTerms[0])} · ${sessionLabel}`;
  const first = termDisplayName(activeTerms[0]).replace(/\s+TERM$/, '');
  const second = termDisplayName(activeTerms[1]);
  return `${first} & ${second} · ${sessionLabel}`;
}

function buildTermsSummary(activeTerms: SettlementTermKey[]): string {
  if (activeTerms.length === 3) return 'All 3 Terms';
  return activeTerms.map((t) => (t === '1' ? '1st' : t === '2' ? '2nd' : '3rd')).join(' + ') + ' Term';
}

function buildTermsRefCode(activeTerms: SettlementTermKey[]): string {
  if (activeTerms.length === 3) return 'ALL';
  return activeTerms.map((t) => `T${t}`).join('');
}

function buildOfficialHeading(schoolName: string, section: SettlementSection): string {
  const raw = (schoolName || '').trim();
  const base = raw || 'WORD OF FAITH';
  const cleaned = base
    .replace(/\b(primary|secondary|junior\s+secondary|senior\s+secondary)\s+school\b/gi, '')
    .replace(/\bcoding\s+lesson\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const root = (cleaned || base).toUpperCase();
  const sectionLabel =
    section === 'junior_secondary'
      ? 'JUNIOR SECONDARY SCHOOL'
      : section === 'senior_secondary'
        ? 'SENIOR SECONDARY SCHOOL'
        : section === 'secondary'
          ? 'SECONDARY SCHOOL'
          : 'PRIMARY SCHOOL';
  if (/\bSCHOOLS?\b$/i.test(root)) {
    const tag =
      section === 'junior_secondary'
        ? 'JUNIOR SECONDARY SECTION'
        : section === 'senior_secondary'
          ? 'SENIOR SECONDARY SECTION'
          : section === 'secondary'
            ? 'SECONDARY SECTION (JNR & SNR)'
            : 'PRIMARY SECTION';
    return `${root} (${tag}) CODING LESSON`;
  }
  return `${root} ${sectionLabel} CODING LESSON`;
}

function buildSchoolCode(schoolName: string): string {
  const words = (schoolName || 'WOF')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'WOF';
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
  return words.map((w) => w[0]).join('').slice(0, 4).toUpperCase();
}

export function SpecialSettlementSheetPanel({
  schoolId,
  schoolName,
  academicYear,
  termNumber,
  currency = 'NGN',
  defaultRillcodPct,
  defaultFlatRate,
  editingRef,
  bankAccounts = [],
  recalledConfig,
  onDocumentPrinted,
  onSaveStatements,
  savedDocs = [],
  preparedBy = 'Finance Officer',
  logoSrc = '/logo.png',
  onBackToSbs,
  onChangeYear,
  openOn = null,
}: SpecialSettlementSheetPanelProps) {
  // Only for the school and session it was opened with; changing either goes back to the usual choice
  const openOnRef = useRef({ target: openOn, place: `${schoolId}|${academicYear}` });
  const startYr = parseInt(academicYear, 10) || new Date().getFullYear();
  const defaultSessionLabel = `${startYr}/${startYr + 1} ACADEMIC SESSION`;
  const isWof = /word\s+of\s+faith/i.test(schoolName || '') || !schoolName;

  const defaultSection: SettlementSection = /secondary|college|high\s+school|jss|sss/i.test(schoolName || '')
    ? 'secondary'
    : 'primary';

  const makeStorageKey = (sec: SettlementSection) =>
    `rillcod_special_settlement_${schoolId || 'default'}_${startYr}_${sec}`;

  const [cfg, setCfg] = useState<SettlementConfig>(() => {
    const initialTerm: SettlementTermKey = termNumber === '2' || termNumber === '3' ? termNumber : '1';
    return {
      section: defaultSection,
      documentTitle: buildOfficialHeading(schoolName, defaultSection),
      sessionLabel: defaultSessionLabel,
      scopeMode: 'single_term',
      activeTerm: initialTerm,
      includedTerms: [initialTerm],
      enableDeduction: isWof,
      deductionLabel: 'LESS FOR SCHOOL FACILITIES',
      includeSchoolShareDoc: isWof,
      doc2PerTerm: true,
      grossPerPupil: defaultFlatRate && parseFloat(defaultFlatRate) > 0 ? defaultFlatRate : WOF_DEFAULTS.grossPerPupil,
      facilitiesPerPupil: isWof ? WOF_DEFAULTS.facilitiesPerPupil : '0',
      sssGrossPerPupil: defaultFlatRate && parseFloat(defaultFlatRate) > 0 ? defaultFlatRate : WOF_DEFAULTS.grossPerPupil,
      sssFacilitiesPerPupil: isWof ? WOF_DEFAULTS.facilitiesPerPupil : '0',
      rillcodPct: isWof ? WOF_DEFAULTS.rillcodPct : (defaultRillcodPct || '70'),
      pupils: { t1: '', t2: '', t3: '' },
      sssPupils: { t1: '', t2: '', t3: '' },
      schoolShareRecipients: (isWof ? WOF_DEFAULT_RECIPIENTS : STANDARD_DEFAULT_RECIPIENTS).map((r) => ({ ...r })),
      preparedBy: isWof ? WOF_DEFAULTS.preparedBy : '',
      auditedBy: isWof ? WOF_DEFAULTS.auditedBy : '',
      approvedBy: isWof ? WOF_DEFAULTS.approvedBy : '',
    };
  });

  const [pullingCount, setPullingCount] = useState(false);
  const [canvasOpen, setCanvasOpen] = useState(true);
  // Which papers of the term set are shown and printed together.
  const [registerVersion, setRegisterVersion] = useState(0);
  const [parts, setParts] = useState({ statement: true, schedule: true, account: true, admin: true });
  const [exportFormat, setExportFormat] = useState<'pdf' | 'docx' | 'xlsx'>('pdf');
  const [previewZoomMode, setPreviewZoomMode] = useState<'fit' | 'custom'>('fit');
  const [previewCustomZoom, setPreviewCustomZoom] = useState(0.85);
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const [pageOrientation, setPageOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [previewContainerWidth, setPreviewContainerWidth] = useState(960);
  const [measuredSheetHeight, setMeasuredSheetHeight] = useState<number | null>(null);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  const previewCardRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const skipNextStorageLoadRef = useRef(false);
  const loadedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!previewFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewFullscreen]);

  useEffect(() => {
    if (!canvasOpen) return;
    const el = previewWrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setPreviewContainerWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [canvasOpen, previewFullscreen]);

  const storageKey = makeStorageKey(cfg.section);
  const templateStorageKey = schoolId ? `rillcod_special_settlement_template_${schoolId}` : '';

  const readSchoolTemplate = (): Partial<SettlementConfig> | null => {
    if (!templateStorageKey || typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem(templateStorageKey);
      return raw ? (JSON.parse(raw) as Partial<SettlementConfig>) : null;
    } catch {
      return null;
    }
  };

  const saveAsSchoolTemplate = () => {
    if (!templateStorageKey || typeof window === 'undefined') {
      toast.error('Select a partner school first.');
      return;
    }
    const tpl: Partial<SettlementConfig> = {
      enableDeduction: cfg.enableDeduction,
      deductionLabel: cfg.deductionLabel,
      facilitiesPerPupil: cfg.facilitiesPerPupil,
      sssFacilitiesPerPupil: cfg.sssFacilitiesPerPupil,
      rillcodPct: cfg.rillcodPct,
      includeSchoolShareDoc: cfg.includeSchoolShareDoc,
      doc2PerTerm: cfg.doc2PerTerm,
      schoolShareRecipients: cfg.schoolShareRecipients,
      preparedBy: cfg.preparedBy,
      auditedBy: cfg.auditedBy,
      approvedBy: cfg.approvedBy,
    };
    try {
      financeStore.setItem(templateStorageKey, JSON.stringify(tpl));
      toast.success(`Saved settlement structure as default template for ${schoolName || 'this school'} (reused across all future sessions).`);
    } catch {
      toast.error('Could not save school template.');
    }
  };

  // Discover all academic sessions that have saved SBS registers for this school (1-tap session switcher)
  const savedRegisterYears = useMemo(() => {
    if (!schoolId || typeof window === 'undefined') return [] as Array<{ year: string; termCount: number }>;
    const prefix = `rillcod_manual_collection_sheet_${schoolId}_`;
    const byYr = new Map<string, Set<string>>();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(prefix)) continue;
        const m = k.slice(prefix.length).match(/^(\d{4})_T([123])$/);
        if (!m) continue;
        const raw = localStorage.getItem(k);
        if (!raw || raw === '[]') continue;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed) || parsed.length === 0) continue;
        const set = byYr.get(m[1]) ?? new Set<string>();
        set.add(m[2]);
        byYr.set(m[1], set);
      }
    } catch { /* ignore */ }
    return Array.from(byYr.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([year, terms]) => ({ year, termCount: terms.size }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, startYr, cfg.sourceAudits]);

  const readRegistersForSection = (sec: SettlementSection) => {
    const empty = {
      pupils: { t1: '', t2: '', t3: '' },
      sssPupils: { t1: '', t2: '', t3: '' },
      termGross: {} as Partial<Record<'t1' | 't2' | 't3', string>>,
      audits: {} as Partial<Record<SettlementTermKey, SettlementSourceAudit>>,
      foundTerms: [] as SettlementTermKey[],
      inferredGross: 0,
      inferredSssGross: 0,
    };
    if (!schoolId || typeof window === 'undefined') return empty;
    const prefix = `rillcod_manual_collection_sheet_${schoolId}_`;
    const fmtDmyLocal = (iso: string) => {
      const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T00:00:00` : iso);
      return Number.isNaN(d.getTime()) ? iso : `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
    };

    // Only the chosen session: figures from another session must never appear under this one's title.
    const targetYear = String(startYr);

    const mainFees: number[] = [];
    const sssFees: number[] = [];
    const termFees: Record<'t1' | 't2' | 't3', number[]> = { t1: [], t2: [], t3: [] };

    (['1', '2', '3'] as const).forEach((t) => {
      const pKey = t === '1' ? 't1' : t === '2' ? 't2' : 't3';
      let rows: Array<{ class_label?: string; receipt_no?: string; payment_date?: string; amount?: number }> = [];
      const usedYr = targetYear;
      try {
        const directRaw = localStorage.getItem(`${prefix}${targetYear}_T${t}`);
        if (directRaw && directRaw !== '[]') {
          rows = JSON.parse(directRaw);
        }
      } catch { /* ignore */ }
      if (!Array.isArray(rows) || rows.length === 0) return;

      const filtered =
        sec === 'secondary'
          ? rows.filter((r) => {
            const s = classifyBillingSection(r.class_label);
            return s === 'junior_secondary' || s === 'senior_secondary';
          })
          : rows.filter((r) => classifyBillingSection(r.class_label) === sec);
      if (filtered.length === 0) return;

      empty.foundTerms.push(t);
      let jssCount: number | undefined;
      let sssCount: number | undefined;
      if (sec === 'secondary') {
        const jssRows = filtered.filter((r) => classifyBillingSection(r.class_label) === 'junior_secondary');
        const sssRows = filtered.filter((r) => classifyBillingSection(r.class_label) === 'senior_secondary');
        jssCount = jssRows.length;
        sssCount = sssRows.length;
        empty.pupils[pKey] = String(jssCount);
        empty.sssPupils[pKey] = String(sssCount);
        jssRows.forEach((r) => {
          const a = Number(r.amount) || 0;
          if (a > 0) { mainFees.push(a); termFees[pKey].push(a); }
        });
        sssRows.forEach((r) => { if (Number(r.amount) > 0) sssFees.push(Number(r.amount)); });
      } else {
        empty.pupils[pKey] = String(filtered.length);
        filtered.forEach((r) => {
          const a = Number(r.amount) || 0;
          if (a > 0) { mainFees.push(a); termFees[pKey].push(a); }
        });
      }

      const receipts = filtered.map((r) => String(r.receipt_no || '').trim()).filter(Boolean).sort();
      const dates = filtered.map((r) => String(r.payment_date || '').trim()).filter(Boolean).sort();
      const totalAmount = filtered.reduce((s, r) => s + (Number(r.amount) || 0), 0);
      const fp = `${schoolId}|${usedYr}|${t}|${filtered.length}|${totalAmount}|${receipts.join(',')}`;
      let h = 2166136261;
      for (let i = 0; i < fp.length; i++) {
        h ^= fp.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      empty.audits[t] = {
        termNumber: t,
        receiptedCount: filtered.length,
        totalAmount,
        receiptRange:
          receipts.length === 0 ? undefined : receipts.length === 1 ? receipts[0] : `${receipts[0]} – ${receipts[receipts.length - 1]}`,
        paymentPeriod:
          dates.length === 0 ? undefined : dates[0] === dates[dates.length - 1] ? fmtDmyLocal(dates[0]) : `${fmtDmyLocal(dates[0])} – ${fmtDmyLocal(dates[dates.length - 1])}`,
        ...(sec === 'secondary' ? { jssCount, sssCount } : {}),
        checksum: `AUD-${(h >>> 0).toString(16).toUpperCase().padStart(8, '0')}`,
        linkedAt: new Date().toISOString(),
      };
    });

    const pickModal = (arr: number[]) => {
      if (arr.length === 0) return 0;
      const counts = new Map<number, number>();
      let best = arr[0];
      let bestC = 0;
      for (const n of arr) {
        const c = (counts.get(n) ?? 0) + 1;
        counts.set(n, c);
        if (c > bestC) { bestC = c; best = n; }
      }
      return best;
    };
    empty.inferredGross = pickModal(mainFees);
    empty.inferredSssGross = pickModal(sssFees);
    (['t1', 't2', 't3'] as const).forEach((pk) => {
      const tf = pickModal(termFees[pk]);
      if (tf > 0 && empty.inferredGross > 0 && tf !== empty.inferredGross) {
        empty.termGross[pk] = String(tf);
      }
    });
    return empty;
  };

  const switchSection = (nextSec: SettlementSection) => {
    const nextWof = /word\s+of\s+faith/i.test(schoolName || '') || !schoolName;
    const reg = readRegistersForSection(nextSec);
    const targetKey = makeStorageKey(nextSec);
    loadedKeyRef.current = targetKey;
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(targetKey);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<SettlementConfig>;
          const savedPupils = { t1: '', t2: '', t3: '', ...(parsed.pupils ?? {}) };
          const savedSss = { t1: '', t2: '', t3: '', ...(parsed.sssPupils ?? {}) };
          // Always prefer live linked registers when present so stale old counts are dropped cleanly
          const useReg = reg.foundTerms.length > 0;
          setCfg((prev) => ({
            ...prev,
            ...parsed,
            section: nextSec,
            sessionLabel: defaultSessionLabel,
            includedTerms: useReg ? reg.foundTerms : resolveIncludedTerms(parsed),
            scopeMode: useReg ? (reg.foundTerms.length === 1 ? 'single_term' : 'full_session') : (parsed.scopeMode ?? prev.scopeMode),
            activeTerm: useReg ? reg.foundTerms[0] : (parsed.activeTerm ?? prev.activeTerm),
            documentTitle: parsed.documentTitle || buildOfficialHeading(schoolName, nextSec),
            ...(useReg && reg.inferredGross > 0 ? { grossPerPupil: String(reg.inferredGross) } : {}),
            ...(useReg && reg.inferredSssGross > 0 ? { sssGrossPerPupil: String(reg.inferredSssGross) } : {}),
            termGross: useReg ? reg.termGross : (parsed.termGross ?? {}),
            pupils: useReg ? reg.pupils : savedPupils,
            sssPupils: useReg ? reg.sssPupils : savedSss,
            sourceAudits: useReg ? reg.audits : {},
            schoolShareRecipients:
              Array.isArray(parsed.schoolShareRecipients) && parsed.schoolShareRecipients.length > 0
                ? parsed.schoolShareRecipients
                : prev.schoolShareRecipients,
          }));
          return;
        }
      } catch { /* ignore */ }
    }
    const useReg = reg.foundTerms.length > 0;
    setCfg((prev) => ({
      ...prev,
      section: nextSec,
      sessionLabel: defaultSessionLabel,
      documentTitle: buildOfficialHeading(schoolName, nextSec),
      includedTerms: useReg ? reg.foundTerms : prev.includedTerms,
      scopeMode: useReg ? (reg.foundTerms.length === 1 ? 'single_term' : 'full_session') : prev.scopeMode,
      activeTerm: useReg ? reg.foundTerms[0] : prev.activeTerm,
      ...(useReg && reg.inferredGross > 0 ? { grossPerPupil: String(reg.inferredGross) } : {}),
      ...(useReg && reg.inferredSssGross > 0 ? { sssGrossPerPupil: String(reg.inferredSssGross) } : {}),
      termGross: useReg ? reg.termGross : {},
      pupils: useReg ? reg.pupils : { t1: '', t2: '', t3: '' },
      sssPupils: useReg ? reg.sssPupils : { t1: '', t2: '', t3: '' },
      sourceAudits: useReg ? reg.audits : {},
      preparedBy: prev.preparedBy || (nextWof ? WOF_DEFAULTS.preparedBy : ''),
      auditedBy: prev.auditedBy || (nextWof ? WOF_DEFAULTS.auditedBy : ''),
      approvedBy: prev.approvedBy || (nextWof ? WOF_DEFAULTS.approvedBy : ''),
    }));
  };

  // Apply recalled config when user clicks Edit on a saved Settlement Pack in the Vault
  useEffect(() => {
    if (!recalledConfig) return;
    skipNextStorageLoadRef.current = true;
    const recalledSec = recalledConfig.section ?? defaultSection;
    loadedKeyRef.current = makeStorageKey(recalledSec);
    setCfg((prev) => ({
      ...prev,
      ...recalledConfig,
      section: recalledConfig.section ?? prev.section ?? 'primary',
      includedTerms: resolveIncludedTerms(recalledConfig),
      pupils: { ...prev.pupils, ...(recalledConfig.pupils ?? {}) },
      sssPupils: { ...prev.sssPupils, ...(recalledConfig.sssPupils ?? {}) },
      sssGrossPerPupil: recalledConfig.sssGrossPerPupil ?? prev.sssGrossPerPupil ?? prev.grossPerPupil,
      sssFacilitiesPerPupil: recalledConfig.sssFacilitiesPerPupil ?? prev.sssFacilitiesPerPupil ?? prev.facilitiesPerPupil,
      schoolShareRecipients:
        Array.isArray(recalledConfig.schoolShareRecipients) && recalledConfig.schoolShareRecipients.length > 0
          ? recalledConfig.schoolShareRecipients
          : prev.schoolShareRecipients,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recalledConfig]);

  // Restore saved preferences & ALWAYS overlay fresh live register counts when school or academic year changes
  useEffect(() => {
    if (skipNextStorageLoadRef.current) {
      skipNextStorageLoadRef.current = false;
      return;
    }
    const nextWof = /word\s+of\s+faith/i.test(schoolName || '') || !schoolName;
    const wanted = openOnRef.current.place === `${schoolId}|${academicYear}` ? openOnRef.current.target : null;
    const guessedSection: SettlementSection = wanted?.section ?? (/secondary|college|high\s+school|jss|sss/i.test(schoolName || '')
      ? 'secondary'
      : 'primary');
    // Smart section detection: prefer the section that actually has live register rows
    const guessedReg = readRegistersForSection(guessedSection);
    const altSection: SettlementSection = guessedSection === 'primary' ? 'secondary' : 'primary';
    const altReg = guessedReg.foundTerms.length === 0 ? readRegistersForSection(altSection) : null;
    const resolvedSection: SettlementSection =
      altReg && altReg.foundTerms.length > 0 ? altSection : guessedSection;
    const liveReg = resolvedSection === altSection && altReg ? altReg : guessedReg;
    if (wanted) {
      const asked = liveReg.foundTerms.filter((t) => wanted.terms.includes(t));
      if (asked.length > 0) liveReg.foundTerms = asked;
    }
    const hasLiveReg = liveReg.foundTerms.length > 0;

    const nextSession = `${startYr}/${startYr + 1} ACADEMIC SESSION`;
    const nextTerm: '1' | '2' | '3' = termNumber === '2' || termNumber === '3' ? termNumber : '1';
    const targetKey = makeStorageKey(resolvedSection);
    loadedKeyRef.current = targetKey;

    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(targetKey);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<SettlementConfig>;
          setCfg((prev) => ({
            ...prev,
            ...parsed,
            section: resolvedSection,
            sessionLabel: nextSession,
            activeTerm: hasLiveReg ? liveReg.foundTerms[0] : (parsed.activeTerm ?? nextTerm),
            includedTerms: hasLiveReg ? liveReg.foundTerms : resolveIncludedTerms(parsed),
            scopeMode: hasLiveReg
              ? (liveReg.foundTerms.length === 1 ? 'single_term' : 'full_session')
              : (parsed.scopeMode ?? prev.scopeMode),
            documentTitle: parsed.documentTitle || buildOfficialHeading(schoolName, resolvedSection),
            grossPerPupil: hasLiveReg && liveReg.inferredGross > 0
              ? String(liveReg.inferredGross)
              : (parsed.grossPerPupil ?? (defaultFlatRate && parseFloat(defaultFlatRate) > 0 ? defaultFlatRate : WOF_DEFAULTS.grossPerPupil)),
            termGross: hasLiveReg ? liveReg.termGross : (parsed.termGross ?? {}),
            sssGrossPerPupil: hasLiveReg && liveReg.inferredSssGross > 0
              ? String(liveReg.inferredSssGross)
              : (parsed.sssGrossPerPupil ?? parsed.grossPerPupil ?? WOF_DEFAULTS.grossPerPupil),
            sssFacilitiesPerPupil: parsed.sssFacilitiesPerPupil ?? parsed.facilitiesPerPupil ?? WOF_DEFAULTS.facilitiesPerPupil,
            pupils: hasLiveReg ? liveReg.pupils : { t1: '', t2: '', t3: '', ...(parsed.pupils ?? {}) },
            sssPupils: hasLiveReg ? liveReg.sssPupils : { t1: '', t2: '', t3: '', ...(parsed.sssPupils ?? {}) },
            sourceAudits: hasLiveReg ? liveReg.audits : {},
            schoolShareRecipients:
              Array.isArray(parsed.schoolShareRecipients) && parsed.schoolShareRecipients.length > 0
                ? parsed.schoolShareRecipients
                : (nextWof ? WOF_DEFAULT_RECIPIENTS : STANDARD_DEFAULT_RECIPIENTS).map((r) => ({ ...r })),
          }));
          return;
        }
      } catch { /* ignore */ }
    }
    const tpl = readSchoolTemplate();
    setCfg({
      section: resolvedSection,
      documentTitle: buildOfficialHeading(schoolName, resolvedSection),
      sessionLabel: nextSession,
      scopeMode: hasLiveReg ? (liveReg.foundTerms.length === 1 ? 'single_term' : 'full_session') : 'single_term',
      activeTerm: hasLiveReg ? liveReg.foundTerms[0] : nextTerm,
      includedTerms: hasLiveReg ? liveReg.foundTerms : [nextTerm],
      enableDeduction: tpl?.enableDeduction ?? nextWof,
      deductionLabel: tpl?.deductionLabel || 'LESS FOR SCHOOL FACILITIES',
      includeSchoolShareDoc: tpl?.includeSchoolShareDoc ?? nextWof,
      doc2PerTerm: tpl?.doc2PerTerm ?? true,
      grossPerPupil: hasLiveReg && liveReg.inferredGross > 0
        ? String(liveReg.inferredGross)
        : (defaultFlatRate && parseFloat(defaultFlatRate) > 0 ? defaultFlatRate : WOF_DEFAULTS.grossPerPupil),
      termGross: hasLiveReg ? liveReg.termGross : {},
      facilitiesPerPupil: tpl?.facilitiesPerPupil ?? (nextWof ? WOF_DEFAULTS.facilitiesPerPupil : '0'),
      sssGrossPerPupil: hasLiveReg && liveReg.inferredSssGross > 0
        ? String(liveReg.inferredSssGross)
        : (defaultFlatRate && parseFloat(defaultFlatRate) > 0 ? defaultFlatRate : WOF_DEFAULTS.grossPerPupil),
      sssFacilitiesPerPupil: tpl?.sssFacilitiesPerPupil ?? (nextWof ? WOF_DEFAULTS.facilitiesPerPupil : '0'),
      rillcodPct: tpl?.rillcodPct ?? (nextWof ? WOF_DEFAULTS.rillcodPct : (defaultRillcodPct || '70')),
      pupils: hasLiveReg ? liveReg.pupils : { t1: '', t2: '', t3: '' },
      sssPupils: hasLiveReg ? liveReg.sssPupils : { t1: '', t2: '', t3: '' },
      sourceAudits: hasLiveReg ? liveReg.audits : {},
      schoolShareRecipients:
        Array.isArray(tpl?.schoolShareRecipients) && tpl.schoolShareRecipients.length > 0
          ? tpl.schoolShareRecipients.map((r) => ({ ...r }))
          : (nextWof ? WOF_DEFAULT_RECIPIENTS : STANDARD_DEFAULT_RECIPIENTS).map((r) => ({ ...r })),
      preparedBy: tpl?.preparedBy ?? (nextWof ? WOF_DEFAULTS.preparedBy : ''),
      auditedBy: tpl?.auditedBy ?? (nextWof ? WOF_DEFAULTS.auditedBy : ''),
      approvedBy: tpl?.approvedBy ?? (nextWof ? WOF_DEFAULTS.approvedBy : ''),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, schoolName, startYr]);

  // Auto-save edits (guarded so a school/year change never writes old state into the new key)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (loadedKeyRef.current !== storageKey) return;
    try {
      financeStore.setItem(storageKey, JSON.stringify(cfg));
    } catch { /* ignore */ }
  }, [storageKey, cfg]);

  // Live auto-sync whenever Manual Entry Add-On or AI Smart Import updates register data
  useEffect(() => {
    if (!schoolId || typeof window === 'undefined') return;
    const handleSheetUpdated = () => {
      setRegisterVersion((v) => v + 1);
      setCfg((prev) => {
        const reg = readRegistersForSection(prev.section);
        if (reg.foundTerms.length === 0) {
          // Registers were cleared/deleted: drop stale audit hashes cleanly
          return {
            ...prev,
            pupils: { t1: '', t2: '', t3: '' },
            sssPupils: { t1: '', t2: '', t3: '' },
            sourceAudits: {},
          };
        }
        return {
          ...prev,
          pupils: reg.pupils,
          sssPupils: reg.sssPupils,
          ...(reg.inferredGross > 0 ? { grossPerPupil: String(reg.inferredGross) } : {}),
          ...(reg.inferredSssGross > 0 ? { sssGrossPerPupil: String(reg.inferredSssGross) } : {}),
          termGross: reg.termGross,
          includedTerms: reg.foundTerms,
          scopeMode: reg.foundTerms.length === 1 ? 'single_term' : 'full_session',
          activeTerm: reg.foundTerms[0],
          sourceAudits: reg.audits,
        };
      });
    };
    window.addEventListener('rillcod-manual-sheet-updated', handleSheetUpdated);
    return () => window.removeEventListener('rillcod-manual-sheet-updated', handleSheetUpdated);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, startYr]);

  const settle = (cfg: SettlementConfig) => {
    const isSec = cfg.section === 'secondary';
    const hasDed = cfg.enableDeduction !== false;
    const gross = Math.max(0, parseFloat(cfg.grossPerPupil) || 0);
    const fac = hasDed ? Math.max(0, parseFloat(cfg.facilitiesPerPupil) || 0) : 0;
    const balPerPupil = Math.max(0, gross - fac);

    const sssGross = Math.max(0, parseFloat(cfg.sssGrossPerPupil) || 0);
    const sssFac = hasDed ? Math.max(0, parseFloat(cfg.sssFacilitiesPerPupil) || 0) : 0;
    const sssBalPerPupil = Math.max(0, sssGross - sssFac);

    const rPct = Math.min(100, Math.max(0, parseFloat(cfg.rillcodPct) || 0));
    const sPct = Math.max(0, Math.round((100 - rPct) * 100) / 100);

    const buildCol = (count: number, g: number, f: number) => {
      const b = Math.max(0, g - f);
      const amountPaid = count * g;
      const facilities = count * f;
      const balance = count * b;
      const rillcod = Math.round((balance * rPct) / 100);
      const schoolOthers = Math.max(0, balance - rillcod);
      const totalSchoolRetained = facilities + schoolOthers;
      return { count, amountPaid, facilities, balance, rillcod, schoolOthers, totalSchoolRetained };
    };

    const sumCols = (a: ReturnType<typeof buildCol>, b: ReturnType<typeof buildCol>) => ({
      count: a.count + b.count,
      amountPaid: a.amountPaid + b.amountPaid,
      facilities: a.facilities + b.facilities,
      balance: a.balance + b.balance,
      rillcod: a.rillcod + b.rillcod,
      schoolOthers: a.schoolOthers + b.schoolOthers,
      totalSchoolRetained: a.totalSchoolRetained + b.totalSchoolRetained,
    });

    const zeroCol = { count: 0, amountPaid: 0, facilities: 0, balance: 0, rillcod: 0, schoolOthers: 0, totalSchoolRetained: 0 };
    const activeTerms = resolveIncludedTerms(cfg);

    const p1 = Math.max(0, parseInt(cfg.pupils.t1, 10) || 0);
    const p2 = Math.max(0, parseInt(cfg.pupils.t2, 10) || 0);
    const p3 = Math.max(0, parseInt(cfg.pupils.t3, 10) || 0);

    const g1 = Math.max(0, parseFloat(cfg.termGross?.t1 || '') || gross);
    const g2 = Math.max(0, parseFloat(cfg.termGross?.t2 || '') || gross);
    const g3 = Math.max(0, parseFloat(cfg.termGross?.t3 || '') || gross);

    const jssT1 = buildCol(p1, g1, fac);
    const jssT2 = buildCol(p2, g2, fac);
    const jssT3 = buildCol(p3, g3, fac);
    // Exact accounting: Grand Total is the exact sum of active term columns (zero ₦1 rounding drift)
    const jssGrand = activeTerms.reduce(
      (acc, t) => sumCols(acc, t === '1' ? jssT1 : t === '2' ? jssT2 : jssT3),
      zeroCol,
    );

    const s1 = isSec ? Math.max(0, parseInt(cfg.sssPupils?.t1 || '', 10) || 0) : 0;
    const s2 = isSec ? Math.max(0, parseInt(cfg.sssPupils?.t2 || '', 10) || 0) : 0;
    const s3 = isSec ? Math.max(0, parseInt(cfg.sssPupils?.t3 || '', 10) || 0) : 0;

    const sssT1 = buildCol(s1, sssGross, sssFac);
    const sssT2 = buildCol(s2, sssGross, sssFac);
    const sssT3 = buildCol(s3, sssGross, sssFac);
    const sssGrand = activeTerms.reduce(
      (acc, t) => sumCols(acc, t === '1' ? sssT1 : t === '2' ? sssT2 : sssT3),
      zeroCol,
    );

    const t1 = isSec ? sumCols(jssT1, sssT1) : jssT1;
    const t2 = isSec ? sumCols(jssT2, sssT2) : jssT2;
    const t3 = isSec ? sumCols(jssT3, sssT3) : jssT3;
    const grand = isSec ? sumCols(jssGrand, sssGrand) : jssGrand;

    const rawRecipients = (cfg.schoolShareRecipients ?? []).map((r) => ({
      ...r,
      pctNum: Math.max(0, parseFloat(r.pct) || 0),
    }));
    const recipientPctTotal = Math.round(rawRecipients.reduce((s, r) => s + r.pctNum, 0) * 100) / 100;

    // Exact ₦1 reconciliation: when shares total 100%, distribute any ±₦1 rounding remainder cleanly
    // to the largest-share recipient so SUM(recipients) === pool on every term & Grand Total.
    const allocatePoolExact = (pool: number): number[] => {
      const base = rawRecipients.map((r) => Math.round((pool * r.pctNum) / 100));
      if (pool <= 0 || Math.abs(recipientPctTotal - 100) > 0.01 || base.length === 0) return base;
      const diff = pool - base.reduce((s, n) => s + n, 0);
      if (diff !== 0) {
        let maxIdx = 0;
        for (let i = 1; i < rawRecipients.length; i++) {
          if (rawRecipients[i].pctNum > rawRecipients[maxIdx].pctNum) maxIdx = i;
        }
        base[maxIdx] = Math.max(0, base[maxIdx] + diff);
      }
      return base;
    };

    const t1Shares = allocatePoolExact(t1.schoolOthers);
    const t2Shares = allocatePoolExact(t2.schoolOthers);
    const t3Shares = allocatePoolExact(t3.schoolOthers);

    const recipients = rawRecipients.map((r, idx) => {
      const t1Amt = t1Shares[idx] ?? 0;
      const t2Amt = t2Shares[idx] ?? 0;
      const t3Amt = t3Shares[idx] ?? 0;
      const grandAmt = activeTerms.reduce(
        (sum, term) => sum + (term === '1' ? t1Amt : term === '2' ? t2Amt : t3Amt),
        0,
      );
      return {
        ...r,
        t1Amt,
        t2Amt,
        t3Amt,
        grandAmt,
      };
    });

    return {
      activeTerms,
      isSec,
      gross,
      fac,
      balPerPupil,
      sssGross,
      sssFac,
      sssBalPerPupil,
      rPct,
      sPct,
      jss: { t1: jssT1, t2: jssT2, t3: jssT3, grand: jssGrand },
      sss: { t1: sssT1, t2: sssT2, t3: sssT3, grand: sssGrand },
      t1,
      t2,
      t3,
      grand,
      recipients,
      recipientPctTotal,
    };
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const calc = useMemo(() => settle(cfg), [cfg]);

  const toggleTerm = (term: SettlementTermKey) => {
    setCfg((prev) => {
      const current = resolveIncludedTerms(prev);
      const exists = current.includes(term);
      if (exists && current.length === 1) {
        toast.info('At least one term must stay selected.');
        return prev;
      }
      const next = exists
        ? current.filter((t) => t !== term)
        : (['1', '2', '3'] as const).filter((t) => current.includes(t) || t === term);
      return {
        ...prev,
        includedTerms: next,
        scopeMode: next.length === 1 ? 'single_term' : 'full_session',
        activeTerm: next[0],
      };
    });
  };

  const handleClearAndResync = () => {
    if (typeof window === 'undefined') return;
    try {
      const toRemove: string[] = [];
      const settPrefix = `rillcod_special_settlement_${schoolId || 'default'}_`;
      const legacyPrefix = `rillcod_manual_sheet_v1_${schoolId || 'default'}_`;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (k.startsWith(settPrefix) || k.startsWith(legacyPrefix)) {
          toRemove.push(k);
        }
      }
      toRemove.forEach((k) => financeStore.removeItem(k));
    } catch { /* ignore */ }

    const nextWof = /word\s+of\s+faith/i.test(schoolName || '') || !schoolName;
    const guessedSec: SettlementSection = /secondary|college|high\s+school|jss|sss/i.test(schoolName || '')
      ? 'secondary'
      : 'primary';
    const guessedReg = readRegistersForSection(guessedSec);
    const altSec: SettlementSection = guessedSec === 'primary' ? 'secondary' : 'primary';
    const altReg = guessedReg.foundTerms.length === 0 ? readRegistersForSection(altSec) : null;
    const resolvedSec: SettlementSection = altReg && altReg.foundTerms.length > 0 ? altSec : guessedSec;
    const liveReg = resolvedSec === altSec && altReg ? altReg : guessedReg;
    const hasLive = liveReg.foundTerms.length > 0;
    const fallbackTerm: SettlementTermKey = termNumber === '2' || termNumber === '3' ? termNumber : '1';

    loadedKeyRef.current = makeStorageKey(resolvedSec);
    setCfg({
      section: resolvedSec,
      documentTitle: buildOfficialHeading(schoolName, resolvedSec),
      sessionLabel: defaultSessionLabel,
      scopeMode: hasLive ? (liveReg.foundTerms.length === 1 ? 'single_term' : 'full_session') : 'single_term',
      activeTerm: hasLive ? liveReg.foundTerms[0] : fallbackTerm,
      includedTerms: hasLive ? liveReg.foundTerms : [fallbackTerm],
      enableDeduction: nextWof,
      deductionLabel: 'LESS FOR SCHOOL FACILITIES',
      includeSchoolShareDoc: nextWof,
      doc2PerTerm: true,
      grossPerPupil: hasLive && liveReg.inferredGross > 0
        ? String(liveReg.inferredGross)
        : (defaultFlatRate && parseFloat(defaultFlatRate) > 0 ? defaultFlatRate : WOF_DEFAULTS.grossPerPupil),
      facilitiesPerPupil: nextWof ? WOF_DEFAULTS.facilitiesPerPupil : '0',
      sssGrossPerPupil: hasLive && liveReg.inferredSssGross > 0
        ? String(liveReg.inferredSssGross)
        : (defaultFlatRate && parseFloat(defaultFlatRate) > 0 ? defaultFlatRate : WOF_DEFAULTS.grossPerPupil),
      sssFacilitiesPerPupil: nextWof ? WOF_DEFAULTS.facilitiesPerPupil : '0',
      rillcodPct: nextWof ? WOF_DEFAULTS.rillcodPct : (defaultRillcodPct || '70'),
      pupils: hasLive ? liveReg.pupils : { t1: '', t2: '', t3: '' },
      sssPupils: hasLive ? liveReg.sssPupils : { t1: '', t2: '', t3: '' },
      sourceAudits: hasLive ? liveReg.audits : {},
      schoolShareRecipients: (nextWof ? WOF_DEFAULT_RECIPIENTS : STANDARD_DEFAULT_RECIPIENTS).map((r) => ({ ...r })),
      preparedBy: nextWof ? WOF_DEFAULTS.preparedBy : '',
      auditedBy: nextWof ? WOF_DEFAULTS.auditedBy : '',
      approvedBy: nextWof ? WOF_DEFAULTS.approvedBy : '',
    });
    toast.success(
      hasLive
        ? `Cleared stale cache & rebuilt from live ${liveReg.foundTerms.map((t) => `Term ${t}`).join(', ')} registers.`
        : 'Cleared stale settlement cache (no saved register rows found for this school).',
    );
  };

  const syncAllTermsFromRegisters = () => {
    if (!schoolId || typeof window === 'undefined') {
      toast.error('Select a partner school first.');
      return;
    }
    const reg = readRegistersForSection(cfg.section);
    if (reg.foundTerms.length === 0) {
      setCfg((p) => ({
        ...p,
        pupils: { t1: '', t2: '', t3: '' },
        sssPupils: { t1: '', t2: '', t3: '' },
        sourceAudits: {},
      }));
      toast.info('No saved register rows found for this section — cleared stale counts.');
      return;
    }
    setCfg((p) => ({
      ...p,
      pupils: reg.pupils,
      sssPupils: reg.sssPupils,
      ...(reg.inferredGross > 0 ? { grossPerPupil: String(reg.inferredGross) } : {}),
      ...(reg.inferredSssGross > 0 ? { sssGrossPerPupil: String(reg.inferredSssGross) } : {}),
      termGross: reg.termGross,
      includedTerms: reg.foundTerms,
      scopeMode: reg.foundTerms.length === 1 ? 'single_term' : 'full_session',
      activeTerm: reg.foundTerms[0],
      sourceAudits: reg.audits,
    }));
    toast.success(`Synced fresh counts for ${reg.foundTerms.map((t) => `Term ${t}`).join(', ')} (stale counts cleared).`);
  };

  const pullActivePupilCount = async (targetTerm: SettlementTermKey) => {
    if (!schoolId) {
      toast.error('Select a partner school above first.');
      return;
    }
    setPullingCount(true);
    try {
      const key = targetTerm === '1' ? 't1' : targetTerm === '2' ? 't2' : 't3';
      const isSssLabel = (txt: string) => /\b(sss|ss\s*[1-3]|senior|grade\s*1[0-2]|year\s*1[0-2])\b/i.test(txt);
      const isJssLabel = (txt: string) => /\b(jss|js\s*[1-3]|junior|grade\s*[7-9]|year\s*[7-9])\b/i.test(txt);
      const classifyTxt = (txt: string): 'primary' | 'junior_secondary' | 'senior_secondary' =>
        isSssLabel(txt) ? 'senior_secondary' : isJssLabel(txt) ? 'junior_secondary' : 'primary';

      const applyCounts = (jssOrMain: number, sssCount: number | null, sourceLabel: string) => {
        setCfg((prev) => {
          const curTerms = resolveIncludedTerms(prev);
          const nextTerms = curTerms.includes(targetTerm)
            ? curTerms
            : (['1', '2', '3'] as const).filter((t) => curTerms.includes(t) || t === targetTerm);
          return {
            ...prev,
            includedTerms: nextTerms,
            scopeMode: nextTerms.length === 1 ? 'single_term' : 'full_session',
            activeTerm: nextTerms[0],
            pupils: { ...prev.pupils, [key]: String(jssOrMain) },
            ...(sssCount !== null ? { sssPupils: { ...prev.sssPupils, [key]: String(sssCount) } } : {}),
          };
        });
        toast.success(
          sssCount !== null
            ? `Pulled Term ${targetTerm} (${sourceLabel}): ${jssOrMain} JNR + ${sssCount} SNR students.`
            : `Pulled ${jssOrMain} student${jssOrMain === 1 ? '' : 's'} for Term ${targetTerm} (${sourceLabel}).`,
        );
      };

      // Tier 1: Check local Fee Collection Register for this term + section first
      if (typeof window !== 'undefined') {
        try {
          const raw =
            localStorage.getItem(`rillcod_manual_collection_sheet_${schoolId}_${startYr}_T${targetTerm}`)
            || localStorage.getItem(`rillcod_manual_sheet_v1_${schoolId}_${startYr}_${targetTerm}`);
          const localRows: Array<{ class_label?: string }> = raw ? JSON.parse(raw) : [];
          if (Array.isArray(localRows) && localRows.length > 0) {
            if (cfg.section === 'secondary') {
              const jss = localRows.filter((r) => classifyTxt(r.class_label || '') === 'junior_secondary').length;
              const sss = localRows.filter((r) => classifyTxt(r.class_label || '') === 'senior_secondary').length;
              if (jss + sss > 0) {
                applyCounts(jss, sss, 'Fee Collection Register');
                return;
              }
            } else {
              const matched = localRows.filter((r) => classifyTxt(r.class_label || '') === cfg.section).length;
              if (matched > 0) {
                applyCounts(matched, null, 'Fee Collection Register');
                return;
              }
            }
          }
        } catch { /* fall through */ }
      }

      // Tier 2: Check Cloud Vault Archive for a saved register/statement for this school + term
      try {
        const archRes = await fetch(`/api/billing/docs/archive?schoolId=${encodeURIComponent(schoolId)}&limit=30`, { cache: 'no-store' });
        if (archRes.ok) {
          const archJson = await archRes.json().catch(() => ({}));
          const docs: Array<Record<string, any>> = Array.isArray(archJson?.data) ? archJson.data : [];
          const hit = docs.find((d) => {
            const meta = d?.metadata || {};
            const snap = meta?.entry_snapshot || {};
            const yr = String(snap.academicYear || meta.academic_year || '');
            const tm = String(snap.termNumber || meta.term_number || '');
            const docKind = String(d?.doc_type || meta?.doc_variant || '');
            return docKind !== 'settlement_pack' && yr === String(startYr) && tm === targetTerm;
          });
          if (hit) {
            const snapRows: Array<{ class_label?: string }> = Array.isArray(hit?.metadata?.entry_snapshot?.manualSheetEntries)
              ? hit.metadata.entry_snapshot.manualSheetEntries
              : [];
            if (snapRows.length > 0) {
              if (cfg.section === 'secondary') {
                const jss = snapRows.filter((r) => classifyTxt(r.class_label || '') === 'junior_secondary').length;
                const sss = snapRows.filter((r) => classifyTxt(r.class_label || '') === 'senior_secondary').length;
                if (jss + sss > 0) {
                  applyCounts(jss, sss, `Vault ${hit.doc_ref || ''}`.trim());
                  return;
                }
              } else {
                const matched = snapRows.filter((r) => classifyTxt(r.class_label || '') === cfg.section).length;
                if (matched > 0) {
                  applyCounts(matched, null, `Vault ${hit.doc_ref || ''}`.trim());
                  return;
                }
              }
            } else if (Number(hit.student_count) > 0 && cfg.section !== 'secondary') {
              applyCounts(Number(hit.student_count), null, `Vault ${hit.doc_ref || ''}`.trim());
              return;
            }
          }
        }
      } catch { /* fall through */ }

      // Tier 3: Live School Roster (with includeHistorical=1 so past terms also pull cleanly!)
      const res = await fetch(
        `/api/billing/docs/data?mode=register&includeHistorical=1&schoolId=${encodeURIComponent(schoolId)}&academicYear=${encodeURIComponent(String(startYr))}&termNumber=${encodeURIComponent(targetTerm)}`,
        { cache: 'no-store' },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not load pupil count');
      const students: Array<{ grade?: string | null; section_class?: string | null }> = Array.isArray(json.data?.students)
        ? json.data.students
        : [];

      if (cfg.section === 'secondary') {
        let jssCount = 0;
        let sssCount = 0;
        for (const st of students) {
          const txt = `${st.grade || ''} ${st.section_class || ''}`;
          if (isSssLabel(txt)) sssCount++;
          else if (isJssLabel(txt)) jssCount++;
          else jssCount++;
        }
        applyCounts(jssCount, sssCount, 'School Roster');
      } else if (cfg.section === 'junior_secondary') {
        const count = students.filter((st) => {
          const txt = `${st.grade || ''} ${st.section_class || ''}`;
          return isJssLabel(txt) && !isSssLabel(txt);
        }).length;
        applyCounts(count, null, 'School Roster');
      } else if (cfg.section === 'senior_secondary') {
        const count = students.filter((st) => isSssLabel(`${st.grade || ''} ${st.section_class || ''}`)).length;
        applyCounts(count, null, 'School Roster');
      } else {
        const count = students.filter((st) => classifyTxt(`${st.grade || ''} ${st.section_class || ''}`) === 'primary').length || students.length;
        applyCounts(count, null, 'School Roster');
      }
    } catch (e: any) {
      toast.error(e?.message || 'Failed to pull pupil count.');
    } finally {
      setPullingCount(false);
    }
  };

  const buildSheetHtml = (kind: 'account' | 'admin' | 'both', autoPrint: boolean, embeddedPreview = false) =>
    buildSettlementHtml(cfg, calc, editingRef, kind, autoPrint, embeddedPreview);

  const buildSettlementHtml = (
    cfg: SettlementConfig,
    calc: ReturnType<typeof settle>,
    editingRef: string | null | undefined,
    kind: 'account' | 'admin' | 'both',
    autoPrint: boolean,
    embeddedPreview: boolean,
  ) => {
    const activeTerms = calc.activeTerms;
    const isSingle = activeTerms.length === 1;
    const periodHeading = buildPeriodHeading(activeTerms, cfg.sessionLabel);
    const now = new Date();
    const dateStr = `${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()}`;
    const secCode =
      cfg.section === 'junior_secondary'
        ? 'JNR'
        : cfg.section === 'senior_secondary'
          ? 'SNR'
          : cfg.section === 'secondary'
            ? 'SEC'
            : 'PRI';
    const docRef = editingRef || `${buildSchoolCode(schoolName)}-${String(startYr).slice(-2)}-${secCode}-${buildTermsRefCode(activeTerms)}`;
    const curSym = currency === 'USD' ? '$' : '₦';

    const colHeaders = isSingle
      ? `<th style="width:50%">ITEMS</th>
         <th style="width:22%;text-align:right">RATE / UNIT (${curSym})</th>
         <th style="width:28%;text-align:right">${termShortLabel(activeTerms[0])} TOTAL (${curSym})</th>`
      : activeTerms.length === 2
        ? `<th style="width:34%">ITEMS</th>
           <th style="width:14%;text-align:right">RATE (${curSym})</th>
           ${activeTerms.map((t) => `<th style="width:16%;text-align:right">${termShortLabel(t)}</th>`).join('')}
           <th style="width:20%;text-align:right">GRAND TOTAL (${curSym})</th>`
        : `<th style="width:30%">ITEMS</th>
           <th style="width:12%;text-align:right">RATE</th>
           ${activeTerms.map((t) => `<th style="width:13%;text-align:right">${termShortLabel(t)}</th>`).join('')}
           <th style="width:19%;text-align:right">GRAND TOTAL (${curSym})</th>`;

    const rowCells = (
      label: string,
      rateText: string,
      byTerm: Record<SettlementTermKey, string>,
      vGrand: string,
      rowClass = '',
    ) => isSingle
        ? `<tr class="${rowClass}">
           <td class="item-col">${label}</td>
           <td class="num-col">${rateText}</td>
           <td class="num-col grand-col">${vGrand}</td>
         </tr>`
        : `<tr class="${rowClass}">
           <td class="item-col">${label}</td>
           <td class="num-col">${rateText}</td>
           ${activeTerms.map((t) => `<td class="num-col">${byTerm[t]}</td>`).join('')}
           <td class="num-col grand-col">${vGrand}</td>
         </tr>`;

    const sigBlock = `
      <div class="sigs">
        <div class="sig-card">
          <div class="sig-space"></div>
          <div class="sig-rule"></div>
          <div class="sig-name">${escapeHtml(cfg.preparedBy || '______________________')}</div>
          <div class="sig-role">Prepared by · Sign &amp; Date</div>
        </div>
        <div class="sig-card">
          <div class="sig-space"></div>
          <div class="sig-rule"></div>
          <div class="sig-name">${escapeHtml(cfg.auditedBy || '______________________')}</div>
          <div class="sig-role">Audited by · Sign &amp; Date</div>
        </div>
        <div class="sig-card">
          <div class="sig-space"></div>
          <div class="sig-rule"></div>
          <div class="sig-name">${escapeHtml(cfg.approvedBy || '______________________')}</div>
          <div class="sig-role">Approved by · Sign &amp; Date</div>
        </div>
      </div>`;

    const rillcodBankBlock = bankAccounts.length > 0
      ? `<div class="bank-box">
          <div class="bank-title">RILLCOD TECHNOLOGIES — OFFICIAL REMITTANCE ACCOUNT</div>
          <div class="bank-grid">
            ${bankAccounts.slice(0, 2).map((b) => `
              <div class="bank-card">
                <div class="bank-name">${escapeHtml(b.bank_name)}</div>
                <div class="bank-acct">${escapeHtml(b.account_number)}</div>
                <div class="bank-holder">${escapeHtml(b.account_name)}</div>
              </div>
            `).join('')}
          </div>
        </div>`
      : '';

    const colSpan = isSingle ? 3 : 3 + activeTerms.length;
    const sectionBanner = (label: string) =>
      `<tr class="sec-banner"><td colspan="${colSpan}">${label}</td></tr>`;

    const dedLabel = (cfg.deductionLabel || 'LESS FOR SCHOOL FACILITIES').trim().toUpperCase();
    const showDedRow = cfg.enableDeduction !== false;

    const fmtTermNum = (val: number) => (isSingle ? String(val) : (val ? String(val) : '—'));
    const fmtTermMoney = (val: number) => (isSingle ? fmtNaira(val, currency) : (val ? fmtNaira(val, currency) : '—'));

    const buildAccountBlock = (
      unitLabel: string,
      g: number,
      f: number,
      b: number,
      cols: { t1: typeof calc.t1; t2: typeof calc.t2; t3: typeof calc.t3; grand: typeof calc.grand },
      highlightFinal: boolean,
    ) => `
        ${rowCells(
      `NO. OF ${unitLabel}`,
      '—',
      { '1': fmtTermNum(cols.t1.count), '2': fmtTermNum(cols.t2.count), '3': fmtTermNum(cols.t3.count) },
      String(cols.grand.count),
    )}
        ${rowCells(
      'AMOUNT PAID (GROSS)',
      fmtNaira(g, currency),
      { '1': fmtTermMoney(cols.t1.amountPaid), '2': fmtTermMoney(cols.t2.amountPaid), '3': fmtTermMoney(cols.t3.amountPaid) },
      fmtNaira(cols.grand.amountPaid, currency),
    )}
        ${showDedRow ? rowCells(
      escapeHtml(dedLabel),
      fmtNaira(f, currency),
      { '1': fmtTermMoney(cols.t1.facilities), '2': fmtTermMoney(cols.t2.facilities), '3': fmtTermMoney(cols.t3.facilities) },
      fmtNaira(cols.grand.facilities, currency),
    ) : ''}
        ${showDedRow ? rowCells(
      `BALANCE PER ${unitLabel === 'PUPILS' ? 'PUPIL' : 'STUDENT'} (NET)`,
      fmtNaira(b, currency),
      { '1': fmtTermMoney(cols.t1.balance), '2': fmtTermMoney(cols.t2.balance), '3': fmtTermMoney(cols.t3.balance) },
      fmtNaira(cols.grand.balance, currency),
      'subtotal-row',
    ) : ''}
        ${rowCells(
      `EXTERNAL INSTRUCTORS — RILLCOD (${calc.rPct}%)`,
      `${calc.rPct}%`,
      { '1': fmtTermMoney(cols.t1.rillcod), '2': fmtTermMoney(cols.t2.rillcod), '3': fmtTermMoney(cols.t3.rillcod) },
      fmtNaira(cols.grand.rillcod, currency),
      highlightFinal ? 'highlight-row' : '',
    )}
        ${rowCells(
      `SCHOOL / OTHERS (${calc.sPct}%)`,
      `${calc.sPct}%`,
      { '1': fmtTermMoney(cols.t1.schoolOthers), '2': fmtTermMoney(cols.t2.schoolOthers), '3': fmtTermMoney(cols.t3.schoolOthers) },
      fmtNaira(cols.grand.schoolOthers, currency),
    )}`;

    const accountBodyHtml = calc.isSec
      ? `
        ${sectionBanner('PART A — JUNIOR SECONDARY SECTION (JSS 1–3)')}
        ${buildAccountBlock('JSS STUDENTS', calc.gross, calc.fac, calc.balPerPupil, calc.jss, false)}
        ${sectionBanner('PART B — SENIOR SECONDARY SECTION (SSS 1–3)')}
        ${buildAccountBlock('SSS STUDENTS', calc.sssGross, calc.sssFac, calc.sssBalPerPupil, calc.sss, false)}
        ${sectionBanner('COMBINED SECONDARY GRAND TOTAL (JSS + SSS)')}
        ${rowCells(
        'TOTAL SECONDARY STUDENTS (JSS + SSS)',
        '—',
        { '1': fmtTermNum(calc.t1.count), '2': fmtTermNum(calc.t2.count), '3': fmtTermNum(calc.t3.count) },
        String(calc.grand.count),
      )}
        ${rowCells(
        'TOTAL AMOUNT PAID (GROSS)',
        '—',
        { '1': fmtTermMoney(calc.t1.amountPaid), '2': fmtTermMoney(calc.t2.amountPaid), '3': fmtTermMoney(calc.t3.amountPaid) },
        fmtNaira(calc.grand.amountPaid, currency),
      )}
        ${showDedRow ? rowCells(
        'TOTAL LESS SCHOOL FACILITIES',
        '—',
        { '1': fmtTermMoney(calc.t1.facilities), '2': fmtTermMoney(calc.t2.facilities), '3': fmtTermMoney(calc.t3.facilities) },
        fmtNaira(calc.grand.facilities, currency),
      ) : ''}
        ${showDedRow ? rowCells(
        'TOTAL NET DISTRIBUTABLE BALANCE',
        '—',
        { '1': fmtTermMoney(calc.t1.balance), '2': fmtTermMoney(calc.t2.balance), '3': fmtTermMoney(calc.t3.balance) },
        fmtNaira(calc.grand.balance, currency),
        'subtotal-row',
      ) : ''}
        ${rowCells(
        `TOTAL EXTERNAL INSTRUCTORS — RILLCOD (${calc.rPct}%)`,
        `${calc.rPct}%`,
        { '1': fmtTermMoney(calc.t1.rillcod), '2': fmtTermMoney(calc.t2.rillcod), '3': fmtTermMoney(calc.t3.rillcod) },
        fmtNaira(calc.grand.rillcod, currency),
        'highlight-row',
      )}
        ${rowCells(
        `TOTAL SCHOOL / OTHERS POOL (${calc.sPct}%)`,
        `${calc.sPct}%`,
        { '1': fmtTermMoney(calc.t1.schoolOthers), '2': fmtTermMoney(calc.t2.schoolOthers), '3': fmtTermMoney(calc.t3.schoolOthers) },
        fmtNaira(calc.grand.schoolOthers, currency),
      )}`
      : buildAccountBlock('PUPILS', calc.gross, calc.fac, calc.balPerPupil, { t1: calc.t1, t2: calc.t2, t3: calc.t3, grand: calc.grand }, true);

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const isWofDoc = /word\s+of\s+faith/i.test(`${schoolName} ${cfg.documentTitle}`);
    const schoolLogoSrc = isWofDoc ? `${origin}/images/schools/word-of-faith-logo.jpg` : '';
    const rillcodLogoSrc = `${origin}/logo.png`;

    const buildDocHeader = (tagLine: string, showRillcodLogo: boolean) => `
      <div class="doc-header">
        <div class="doc-header-inner">
          ${schoolLogoSrc ? `<img src="${schoolLogoSrc}" alt="School Crest" class="doc-logo" onerror="this.style.display='none'" />` : '<div class="doc-logo-spacer"></div>'}
          <div class="doc-header-text">
            <div class="doc-title">${escapeHtml(cfg.documentTitle)}</div>
            <div class="doc-sub">${escapeHtml(periodHeading)}</div>
            <div class="doc-tag">${tagLine}</div>
          </div>
          ${showRillcodLogo
        ? `<img src="${rillcodLogoSrc}" alt="Rillcod" class="doc-logo-right" onerror="this.style.display='none'" />`
        : `<div class="doc-logo-spacer"></div>`}
        </div>
      </div>`;

    const accountKpiStrip = `
      <div class="kpi-row">
        <div class="kpi-card">
          <div class="kpi-lbl">Total ${calc.isSec ? 'Students' : 'Pupils'}</div>
          <div class="kpi-val">${calc.grand.count}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Gross Paid</div>
          <div class="kpi-val">${fmtNaira(calc.grand.amountPaid, currency)}</div>
        </div>
        <div class="kpi-card kpi-focus">
          <div class="kpi-lbl">External Instructors — Rillcod (${calc.rPct}%)</div>
          <div class="kpi-val">${fmtNaira(calc.grand.rillcod, currency)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Total Retained by School</div>
          <div class="kpi-val">${fmtNaira(calc.grand.totalSchoolRetained, currency)}</div>
        </div>
      </div>`;

    const linkedAudits = activeTerms
      .map((t) => cfg.sourceAudits?.[t])
      .filter((a): a is SettlementSourceAudit => Boolean(a && a.receiptedCount > 0));

    const auditSummaryText = linkedAudits.length > 0
      ? linkedAudits
        .map((a) => {
          const parts = [
            `T${a.termNumber}: ${a.receiptedCount} verified receipt${a.receiptedCount === 1 ? '' : 's'}`,
            a.receiptRange ? `(${a.receiptRange})` : '',
            a.paymentPeriod ? a.paymentPeriod : '',
            a.sourceRef ? `Src ${a.sourceRef}` : '',
            `Audit ${a.checksum}`,
          ].filter(Boolean);
          return parts.join(' · ');
        })
        .join('  |  ')
      : '';

    const docFooterLine = `
      ${auditSummaryText ? `<div class="audit-strip"><strong>VERIFIED SOURCE REGISTER:</strong> ${escapeHtml(auditSummaryText)}</div>` : ''}
      <div class="doc-foot">Official Financial Settlement Schedule · Generated ${dateStr} · Ref: ${docRef}</div>`;

    const accountPage = `
      <div class="doc-page${calc.isSec ? ' compact-page' : ''}">
        ${buildDocHeader(`ACCOUNT SETTLEMENT SCHEDULE (${calc.isSec ? 'SECONDARY: JSS &amp; SSS SEPARATED' : 'PRIMARY SECTION'}) · ${calc.rPct}% / ${calc.sPct}% SPLIT · Ref: ${docRef} · ${dateStr}`, true)}
        ${accountKpiStrip}
        <table>
          <thead><tr>${colHeaders}</tr></thead>
          <tbody>
            ${accountBodyHtml}
          </tbody>
        </table>
        <div class="doc-bottom">
          ${rillcodBankBlock}
          ${sigBlock}
          ${docFooterLine}
        </div>
      </div>`;

    const adminTermVal = (cols: { t1: { schoolOthers: number }; t2: { schoolOthers: number }; t3: { schoolOthers: number } }, t: SettlementTermKey) =>
      t === '1' ? cols.t1.schoolOthers : t === '2' ? cols.t2.schoolOthers : cols.t3.schoolOthers;

    const adminColHeaders = isSingle
      ? `<th style="width:36%">${calc.sPct}% FOR SCHOOL / OTHERS</th>
         <th style="width:12%;text-align:center">%</th>
         <th style="width:24%;text-align:right">AMOUNT (${curSym})</th>
         <th style="width:28%;text-align:center">ACCOUNT NUMBER</th>`
      : activeTerms.length === 2
        ? `<th style="width:30%">${calc.sPct}% FOR SCHOOL / OTHERS</th>
           <th style="width:8%;text-align:center">%</th>
           ${activeTerms.map((t) => `<th style="width:15%;text-align:right">${termShortLabel(t)}</th>`).join('')}
           <th style="width:16%;text-align:right">GRAND TOTAL (${curSym})</th>
           <th style="width:16%;text-align:center">ACCOUNT NUMBER</th>`
        : `<th style="width:28%">${calc.sPct}% FOR SCHOOL / OTHERS</th>
           <th style="width:7%;text-align:center">%</th>
           ${activeTerms.map((t) => `<th style="width:12%;text-align:right">${termShortLabel(t)}</th>`).join('')}
           <th style="width:14%;text-align:right">GRAND TOTAL (${curSym})</th>
           <th style="width:15%;text-align:center">ACCOUNT NUMBER</th>`;

    const adminPoolRow = isSingle
      ? `<tr class="subtotal-row">
           <td class="item-col">${calc.sPct}% FOR SCHOOL / OTHERS (POOL)</td>
           <td style="text-align:center;font-weight:900">${calc.recipientPctTotal}%</td>
           <td class="num-col grand-col">${fmtNaira(calc.grand.schoolOthers, currency)}</td>
           <td style="text-align:center;color:#64748b">—</td>
         </tr>`
      : `<tr class="subtotal-row">
           <td class="item-col">${calc.sPct}% FOR SCHOOL / OTHERS (POOL)</td>
           <td style="text-align:center;font-weight:900">${calc.recipientPctTotal}%</td>
           ${activeTerms.map((t) => {
        const v = adminTermVal(calc, t);
        return `<td class="num-col">${v ? fmtNaira(v, currency) : '—'}</td>`;
      }).join('')}
           <td class="num-col grand-col">${fmtNaira(calc.grand.schoolOthers, currency)}</td>
           <td style="text-align:center;color:#64748b">—</td>
         </tr>`;

    const adminRecipientRows = calc.recipients
      .map((r) => {
        const acct = escapeHtml(r.accountNumber || '');
        if (isSingle) {
          return `<tr>
            <td class="item-col">${escapeHtml(r.role)}</td>
            <td style="text-align:center;font-weight:800">${r.pctNum}</td>
            <td class="num-col">${r.grandAmt ? fmtNaira(r.grandAmt, currency) : '—'}</td>
            <td style="text-align:center;font-family:monospace;font-weight:700;letter-spacing:0.4px">${acct}</td>
          </tr>`;
        }
        return `<tr>
          <td class="item-col">${escapeHtml(r.role)}</td>
          <td style="text-align:center;font-weight:800">${r.pctNum}</td>
          ${activeTerms.map((t) => {
          const amt = t === '1' ? r.t1Amt : t === '2' ? r.t2Amt : r.t3Amt;
          return `<td class="num-col">${amt ? fmtNaira(amt, currency) : '—'}</td>`;
        }).join('')}
          <td class="num-col grand-col">${r.grandAmt ? fmtNaira(r.grandAmt, currency) : '—'}</td>
          <td style="text-align:center;font-family:monospace;font-weight:700;letter-spacing:0.4px">${acct}</td>
        </tr>`;
      })
      .join('');

    const adminJssSssBreakout = calc.isSec
      ? isSingle
        ? `<tr>
             <td class="item-col" style="color:#475569">↳ JUNIOR SECONDARY (JNR) ${calc.sPct}% POOL</td>
             <td style="text-align:center;color:#64748b">JNR</td>
             <td class="num-col">${fmtNaira(calc.jss.grand.schoolOthers, currency)}</td>
             <td style="text-align:center;color:#64748b">—</td>
           </tr>
           <tr>
             <td class="item-col" style="color:#475569">↳ SENIOR SECONDARY (SNR) ${calc.sPct}% POOL</td>
             <td style="text-align:center;color:#64748b">SNR</td>
             <td class="num-col">${fmtNaira(calc.sss.grand.schoolOthers, currency)}</td>
             <td style="text-align:center;color:#64748b">—</td>
           </tr>`
        : `<tr>
             <td class="item-col" style="color:#475569">↳ JUNIOR SECONDARY (JNR) ${calc.sPct}% POOL</td>
             <td style="text-align:center;color:#64748b">JNR</td>
             ${activeTerms.map((t) => {
          const v = adminTermVal(calc.jss, t);
          return `<td class="num-col">${v ? fmtNaira(v, currency) : '—'}</td>`;
        }).join('')}
             <td class="num-col">${fmtNaira(calc.jss.grand.schoolOthers, currency)}</td>
             <td style="text-align:center;color:#64748b">—</td>
           </tr>
           <tr>
             <td class="item-col" style="color:#475569">↳ SENIOR SECONDARY (SNR) ${calc.sPct}% POOL</td>
             <td style="text-align:center;color:#64748b">SNR</td>
             ${activeTerms.map((t) => {
          const v = adminTermVal(calc.sss, t);
          return `<td class="num-col">${v ? fmtNaira(v, currency) : '—'}</td>`;
        }).join('')}
             <td class="num-col">${fmtNaira(calc.sss.grand.schoolOthers, currency)}</td>
             <td style="text-align:center;color:#64748b">—</td>
           </tr>`
      : '';

    const adminKpiStrip = `
      <div class="kpi-row">
        <div class="kpi-card">
          <div class="kpi-lbl">Terms Covered</div>
          <div class="kpi-val" style="font-size:15px">${escapeHtml(buildTermsSummary(activeTerms))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Total ${calc.isSec ? 'Students' : 'Pupils'}</div>
          <div class="kpi-val">${calc.grand.count}</div>
        </div>
        <div class="kpi-card kpi-focus">
          <div class="kpi-lbl">${calc.sPct}% Pool to Disburse</div>
          <div class="kpi-val">${fmtNaira(calc.grand.schoolOthers, currency)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">${showDedRow ? 'Total School Retained' : 'Offices / Recipients'}</div>
          <div class="kpi-val">${showDedRow ? fmtNaira(calc.grand.totalSchoolRetained, currency) : `${calc.recipients.length}`}</div>
        </div>
      </div>`;

    const buildSingleTermAdminPage = (t: SettlementTermKey, pageIndex: number) => {
      const tCol = t === '1' ? calc.t1 : t === '2' ? calc.t2 : calc.t3;
      const tJss = t === '1' ? calc.jss.t1 : t === '2' ? calc.jss.t2 : calc.jss.t3;
      const tSss = t === '1' ? calc.sss.t1 : t === '2' ? calc.sss.t2 : calc.sss.t3;
      const tName = t === '1' ? '1st Term' : t === '2' ? '2nd Term' : '3rd Term';
      const needsBreak = kind === 'both' || pageIndex > 0;
      const termKpi = `
        <div class="kpi-strip">
          <div class="kpi-card">
            <div class="kpi-lbl">${tName} ${calc.isSec ? 'Students' : 'Pupils'}</div>
            <div class="kpi-val">${tCol.count}</div>
          </div>
          <div class="kpi-card kpi-focus">
            <div class="kpi-lbl">${tName} · ${calc.sPct}% Pool</div>
            <div class="kpi-val">${fmtNaira(tCol.schoolOthers, currency)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-lbl">${showDedRow ? 'Total School Retained' : 'Offices / Recipients'}</div>
            <div class="kpi-val">${showDedRow ? fmtNaira(tCol.totalSchoolRetained, currency) : `${calc.recipients.length}`}</div>
          </div>
        </div>`;
      const termJssSss = calc.isSec
        ? `<tr style="background:#f8fafc">
             <td class="item-col" style="font-weight:700">JSS ${calc.sPct}% Pool (${tJss.count} students)</td>
             <td style="text-align:center">—</td>
             <td class="num-col">${tJss.schoolOthers ? fmtNaira(tJss.schoolOthers, currency) : '—'}</td>
             <td style="text-align:center;font-size:10px">JSS Pool</td>
           </tr>
           <tr style="background:#f8fafc">
             <td class="item-col" style="font-weight:700">SSS ${calc.sPct}% Pool (${tSss.count} students)</td>
             <td style="text-align:center">—</td>
             <td class="num-col">${tSss.schoolOthers ? fmtNaira(tSss.schoolOthers, currency) : '—'}</td>
             <td style="text-align:center;font-size:10px">SSS Pool</td>
           </tr>`
        : '';
      const termPoolRow = `
        <tr style="background:#eef2ff;font-weight:800">
          <td class="item-col">${tName.toUpperCase()} ${calc.sPct}% SCHOOL / OTHERS POOL</td>
          <td style="text-align:center">100%</td>
          <td class="num-col">${fmtNaira(tCol.schoolOthers, currency)}</td>
          <td style="text-align:center;font-size:10px">${tCol.count} ${calc.isSec ? 'students' : 'pupils'}</td>
        </tr>`;
      const termRecipientRows = calc.recipients
        .map((r) => {
          const amt = t === '1' ? r.t1Amt : t === '2' ? r.t2Amt : r.t3Amt;
          return `<tr>
            <td class="item-col">${escapeHtml(r.role)}</td>
            <td style="text-align:center;font-weight:700">${r.pctNum}%</td>
            <td class="num-col">${amt ? fmtNaira(amt, currency) : '—'}</td>
            <td style="text-align:center;font-family:monospace;font-weight:700">${escapeHtml(r.accountNumber || '—')}</td>
          </tr>`;
        })
        .join('');
      return `
        <div class="doc-page admin-page${needsBreak ? ' page-break' : ''}">
          ${buildDocHeader(`ADMINISTRATIVE ${calc.sPct}% SCHOOL / OTHERS DISBURSEMENT SCHEDULE · ${tName.toUpperCase()} · Ref: ${docRef}-T${t} · ${dateStr}`, false)}
          ${termKpi}
          <table>
            <thead>
              <tr>
                <th style="text-align:left;width:36%">OFFICE / RECIPIENT</th>
                <th style="text-align:center;width:12%">% SHARE</th>
                <th style="text-align:right;width:24%">${tName.toUpperCase()}</th>
                <th style="text-align:center;width:28%">ACCOUNT NUMBER / NOTE</th>
              </tr>
            </thead>
            <tbody>
              ${termJssSss}
              ${termPoolRow}
              ${termRecipientRows}
              <tr class="highlight-row">
                <td class="item-col">TOTAL DISBURSED (${tName.toUpperCase()})</td>
                <td style="text-align:center">${calc.recipientPctTotal}%</td>
                <td class="num-col">${fmtNaira(tCol.schoolOthers, currency)}</td>
                <td style="text-align:center;font-size:10px">${showDedRow ? `+ Facilities ${fmtNaira(tCol.facilities, currency)}` : `${calc.recipients.length} office${calc.recipients.length === 1 ? '' : 's'}`}</td>
              </tr>
            </tbody>
          </table>
          <div class="doc-bottom">
            ${sigBlock}
            ${docFooterLine}
          </div>
        </div>`;
    };

    const splitDoc2Pages = cfg.doc2PerTerm !== false && activeTerms.length > 1;
    const adminPage = splitDoc2Pages
      ? activeTerms.map((t, idx) => buildSingleTermAdminPage(t, idx)).join('')
      : `
      <div class="doc-page admin-page${kind === 'both' ? ' page-break' : ''}">
        ${buildDocHeader(`ADMINISTRATIVE ${calc.sPct}% SCHOOL / OTHERS DISBURSEMENT SCHEDULE · ${escapeHtml(buildTermsSummary(activeTerms).toUpperCase())} · Ref: ${docRef} · ${dateStr}`, false)}
        ${adminKpiStrip}
        <table>
          <thead><tr>${adminColHeaders}</tr></thead>
          <tbody>
            ${adminJssSssBreakout}
            ${adminPoolRow}
            ${adminRecipientRows}
            ${isSingle
        ? `<tr class="highlight-row">
                   <td class="item-col">TOTAL DISBURSED (${calc.sPct}% POOL)</td>
                   <td style="text-align:center">${calc.recipientPctTotal}%</td>
                   <td class="num-col">${fmtNaira(calc.grand.schoolOthers, currency)}</td>
                   <td style="text-align:center;font-size:10px">${showDedRow ? `+ Facilities ${fmtNaira(calc.grand.facilities, currency)}` : `${calc.recipients.length} office${calc.recipients.length === 1 ? '' : 's'}`}</td>
                 </tr>`
        : `<tr class="highlight-row">
                   <td class="item-col">TOTAL DISBURSED (${calc.sPct}% POOL)</td>
                   <td style="text-align:center">${calc.recipientPctTotal}%</td>
                   ${activeTerms.map((t) => {
          const v = adminTermVal(calc, t);
          return `<td class="num-col">${v ? fmtNaira(v, currency) : '—'}</td>`;
        }).join('')}
                   <td class="num-col">${fmtNaira(calc.grand.schoolOthers, currency)}</td>
                   <td style="text-align:center;font-size:10px">${showDedRow ? `+ Facilities ${fmtNaira(calc.grand.facilities, currency)}` : `${calc.recipients.length} office${calc.recipients.length === 1 ? '' : 's'}`}</td>
                 </tr>`}
          </tbody>
        </table>
        <div class="doc-bottom">
          ${sigBlock}
          ${docFooterLine}
        </div>
      </div>`;

    const effectiveKind = kind === 'both' && !cfg.includeSchoolShareDoc ? 'account' : kind;
    const pagesHtml = effectiveKind === 'account' ? accountPage : effectiveKind === 'admin' ? adminPage : `${accountPage}${adminPage}`;
    const titleLabel = effectiveKind === 'account'
      ? `${cfg.documentTitle} — Account Settlement`
      : effectiveKind === 'admin'
        ? `${cfg.documentTitle} — School Share Summary`
        : `${cfg.documentTitle} — Consolidated 2-Doc Pack`;

    const isPortrait = pageOrientation === 'portrait';
    const denseDoc2 = calc.recipients.length > 8;
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(titleLabel)}</title>
<style>
  @page { size: A4 ${isPortrait ? 'portrait' : 'landscape'}; margin: ${isPortrait ? '11mm 10mm' : '9mm'}; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Segoe UI', system-ui, Arial, sans-serif; color: #0f172a; background: ${embeddedPreview ? 'transparent' : '#e2e8f0'}; padding: ${embeddedPreview ? '10px' : '14px'}; -webkit-print-color-adjust: exact; print-color-adjust: exact; font-variant-numeric: tabular-nums; }
  ${denseDoc2 ? '.admin-page td, .admin-page th { padding: 5px 7px !important; font-size: 11px !important; } .admin-page .doc-bottom { margin-top: 10px !important; }' : ''}
  .toolbar { max-width: ${isPortrait ? '194mm' : '279mm'}; margin: 0 auto 12px; display: ${embeddedPreview ? 'none' : 'flex'}; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 14px; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; }
  .tb-btn { border: 1px solid #cbd5e1; background: #fff; color: #0f172a; font-size: 13px; font-weight: 800; padding: 7px 14px; border-radius: 8px; cursor: pointer; }
  .tb-btn-primary { background: #0f172a; border-color: #0f172a; color: #fff; }
  .doc-page { max-width: ${isPortrait ? '194mm' : '279mm'}; display: block; margin: 0 auto 18px; background: #fff; padding: ${isPortrait ? '10mm 10mm 9mm' : '9mm 11mm 8mm'}; border-radius: 8px; box-shadow: 0 3px 16px rgba(15,23,42,.10); }
  .doc-bottom { margin-top: ${isPortrait ? '22px' : '14px'}; padding-top: 6px; break-inside: avoid; page-break-inside: avoid; }
  .doc-header { border-top: 4px solid #0f172a; border-bottom: 2px solid #0f172a; padding: ${isPortrait ? '10px 0 11px' : '7px 0 8px'}; margin-bottom: ${isPortrait ? '15px' : '10px'}; }
  .doc-header-inner { display: flex; align-items: center; justify-content: space-between; gap: ${isPortrait ? '12px' : '14px'}; }
  .doc-header-text { flex: 1; min-width: 0; text-align: center; }
  .doc-logo { width: ${isPortrait ? '64px' : '62px'}; height: ${isPortrait ? '64px' : '62px'}; object-fit: contain; flex-shrink: 0; }
  .doc-logo-spacer { width: ${isPortrait ? '64px' : '62px'}; flex-shrink: 0; }
  .doc-logo-right { width: ${isPortrait ? '54px' : '52px'}; height: ${isPortrait ? '54px' : '52px'}; object-fit: contain; flex-shrink: 0; opacity: 0.95; }
  .doc-title { font-size: ${isPortrait ? '20px' : '20px'}; font-weight: 900; letter-spacing: 0.35px; text-transform: uppercase; color: #0f172a; line-height: 1.18; }
  .doc-sub { font-size: ${isPortrait ? '13.5px' : '14px'}; font-weight: 800; color: #1e293b; margin-top: 4px; text-transform: uppercase; }
  .doc-tag { font-size: ${isPortrait ? '10.5px' : '10.5px'}; font-weight: 700; color: #334155; margin-top: 5px; letter-spacing: 0.2px; }
  .kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: ${isPortrait ? '8px' : '8px'}; margin-bottom: ${isPortrait ? '16px' : '10px'}; break-inside: avoid; }
  .kpi-card { border: 1.5px solid #334155; border-radius: 6px; padding: ${isPortrait ? '10px 7px' : '7px 10px'}; background: #f1f5f9; text-align: center; }
  .kpi-focus { border: 2px solid #0f172a; background: #0f172a; color: #fff; }
  .kpi-lbl { font-size: ${isPortrait ? '9.5px' : '9.5px'}; font-weight: 800; text-transform: uppercase; letter-spacing: 0.25px; color: #334155; }
  .kpi-focus .kpi-lbl { color: #cbd5e1; }
  .kpi-val { font-size: ${isPortrait ? '16px' : '16px'}; font-weight: 900; color: #0f172a; margin-top: 3px; }
  .kpi-focus .kpi-val { color: #ffffff; }
  .doc-foot { margin-top: 14px; padding-top: 6px; border-top: 1px solid #cbd5e1; text-align: center; font-size: 9.5px; font-weight: 700; color: #475569; letter-spacing: 0.2px; }
  .audit-strip { margin-top: 12px; padding: 6px 10px; border: 1px solid #94a3b8; border-radius: 4px; background: #f8fafc; text-align: center; font-size: 9px; font-weight: 700; color: #0f172a; letter-spacing: 0.15px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: ${isPortrait ? '14px' : '10px'}; font-size: ${isPortrait ? '13px' : '13.5px'}; }
  thead th { background: #0f172a; color: #fff; font-size: ${isPortrait ? '11px' : '11.5px'}; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px; padding: ${isPortrait ? '10.5px 8px' : '8px 11px'}; border: 1.5px solid #0f172a; text-align: left; }
  tbody td { padding: ${isPortrait ? '11.5px 8px' : '8.5px 11px'}; border: 1.5px solid #475569; color: #0f172a; font-weight: 700; line-height: 1.32; }
  .admin-page thead th { padding: ${isPortrait ? '9.5px 7px' : '6.5px 10px'}; font-size: ${isPortrait ? '10.5px' : '11px'}; }
  .admin-page tbody td { padding: ${isPortrait ? '9.5px 7px' : '6px 10px'}; font-size: ${isPortrait ? '12.5px' : '12.5px'}; }
  .compact-page thead th { padding: ${isPortrait ? '5.5px 5px' : '5px 8px'}; font-size: ${isPortrait ? '9px' : '10px'}; }
  .compact-page tbody td { padding: ${isPortrait ? '5.5px 5px' : '4.5px 8px'}; font-size: ${isPortrait ? '10.5px' : '11.5px'}; }
  .compact-page .doc-header { padding: 6px 0; margin-bottom: 8px; }
  .compact-page .doc-logo { width: 48px; height: 48px; }
  .compact-page .doc-logo-right { width: 42px; height: 42px; }
  .compact-page .doc-title { font-size: ${isPortrait ? '16px' : '17px'}; }
  .compact-page .kpi-row { margin-bottom: 8px; }
  .compact-page .kpi-card { padding: 5px 6px; }
  .compact-page .kpi-val { font-size: 13.5px; }
  .compact-page .sig-space { height: 30px; }
  .item-col { font-weight: 800; text-transform: uppercase; font-size: ${isPortrait ? '12px' : '12.5px'}; letter-spacing: 0.12px; }
  .admin-page .item-col { font-size: ${isPortrait ? '12px' : '12px'}; }
  .compact-page .item-col { font-size: ${isPortrait ? '10px' : '11px'}; }
  .num-col { text-align: right; font-weight: 800; font-size: ${isPortrait ? '13px' : '13.5px'}; white-space: nowrap; }
  .admin-page .num-col { font-size: ${isPortrait ? '12.5px' : '12.5px'}; }
  .compact-page .num-col { font-size: ${isPortrait ? '10.5px' : '11.5px'}; }
  .grand-col { background: #f8fafc; font-weight: 900; font-size: ${isPortrait ? '13.5px' : '14px'}; }
  tr.subtotal-row td { background: #f1f5f9; font-weight: 900; border-top: 2px solid #334155; }
  tr.sec-banner td { background: #e2e8f0; color: #0f172a; font-weight: 900; font-size: ${isPortrait ? '10.5px' : '11px'}; letter-spacing: 0.4px; text-transform: uppercase; padding: 6px 8px; }
  tr.highlight-row td { background: #ecfdf5; color: #064e3b; font-weight: 900; font-size: ${isPortrait ? '13.5px' : '14px'}; border-top: 2px solid #047857; border-bottom: 2px solid #047857; }
  .bank-box { margin-top: 10px; margin-bottom: 18px; border: 1.5px solid #0f172a; border-radius: 6px; padding: ${isPortrait ? '10px 14px' : '7px 12px'}; background: #f8fafc; break-inside: avoid; }
  .bank-title { font-size: 10.5px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.4px; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-bottom: 6px; }
  .bank-grid { display: flex; flex-wrap: wrap; gap: 16px; }
  .bank-card { flex: 1; min-width: 170px; }
  .bank-name { font-size: 11px; font-weight: 800; color: #334155; text-transform: uppercase; }
  .bank-acct { font-size: 16px; font-weight: 900; font-family: monospace; letter-spacing: 1px; color: #0f172a; margin: 2px 0; }
  .bank-holder { font-size: 11.5px; font-weight: 700; color: #1e293b; }
  .sigs { margin-top: ${isPortrait ? '36px' : '20px'}; padding-top: 8px; display: grid; grid-template-columns: repeat(3, 1fr); gap: ${isPortrait ? '22px' : '26px'}; break-inside: avoid; page-break-inside: avoid; }
  .sig-card { display: flex; flex-direction: column; align-items: center; text-align: center; }
  .sig-space { height: ${isPortrait ? '44px' : '32px'}; width: 100%; }
  .sig-rule { width: 100%; border-bottom: 1.5px solid #0f172a; margin-bottom: 6px; }
  .sig-name { font-size: ${isPortrait ? '12.5px' : '12.5px'}; font-weight: 900; color: #0f172a; }
  .sig-role { font-size: ${isPortrait ? '9.5px' : '10px'}; font-weight: 700; text-transform: uppercase; letter-spacing: 0.25px; color: #475569; margin-top: 2px; }
  @media print {
    body { background: #fff; padding: 0; }
    .toolbar { display: none !important; }
    .doc-page { max-width: none; margin: 0; padding: 0 1px; box-shadow: none; border-radius: 0; break-after: auto; page-break-after: auto; }
    .page-break { break-before: page; page-break-before: always; }
    thead th { background: #f1f5f9 !important; color: #0f172a !important; border: 1.25px solid #0f172a !important; }
    tr.highlight-row td { background: #f8fafc !important; color: #0f172a !important; border-top: 2px solid #0f172a !important; border-bottom: 2px solid #0f172a !important; }
  }
</style></head><body>
<div class="toolbar">
  <strong style="font-size:12px">${escapeHtml(titleLabel)}</strong>
  <div style="display:flex;gap:8px">
    <button type="button" class="tb-btn tb-btn-primary" onclick="window.print()">Print / Save PDF</button>
    <button type="button" class="tb-btn" onclick="window.close(); if (!window.closed) history.back();">Close</button>
  </div>
</div>
${pagesHtml}
${autoPrint ? '<script>window.onload = () => { setTimeout(() => window.print(), 300); };</script>' : ''}
</body></html>`;

    return { html, docRef, titleLabel };
  };

  // ── The term set: SBS + CS from the register, SET (Doc 1 + Doc 2) from this sheet ──
  const setSource: SetSource = {
    schoolId,
    schoolName,
    academicYear: String(startYr),
    terms: calc.activeTerms,
    section: cfg.section,
    currency,
    preparedBy,
    logoSrc,
    bankAccounts: bankAccounts.map((b) => ({ ...b })),
  };
  const termsKey = calc.activeTerms.join(',');
  const registerBuckets = useMemo(
    () => readTermBuckets({ schoolId, academicYear: String(startYr), terms: termsKey.split(',') as SettlementTermKey[], section: cfg.section }),
    // registerVersion: rebuild when an import or an edit changes the learner list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schoolId, startYr, termsKey, cfg.section, registerVersion],
  );
  const hasRegister = registerBuckets.length > 0;
  const hasDoc2 = cfg.includeSchoolShareDoc !== false;
  const picked = {
    statement: parts.statement && hasRegister,
    schedule: parts.schedule && hasRegister,
    account: parts.account,
    admin: parts.admin && hasDoc2,
  };
  const pickedCount = Object.values(picked).filter(Boolean).length;
  const settlementKind = picked.account && picked.admin ? 'both' : picked.account ? 'account' : picked.admin ? 'admin' : null;
  const registerCount = registerBuckets.reduce((s, b) => s + b.rows.length, 0);
  const registerAmount = registerBuckets.reduce((s, b) => s + b.totalAmount, 0);
  const figuresAgree = registerCount === calc.grand.count && registerAmount === calc.grand.amountPaid;

  // Learners who paid different amounts cannot be shown as one fee per pupil.
  const listFeeUneven = registerBuckets.some((b) => new Set(b.rows.map((x) => Number(x.amount) || 0)).size > 1);

  const buildSet = (embeddedPreview: boolean) => buildDocumentSet(
    `${schoolName || cfg.documentTitle} · ${buildTermsSummary(calc.activeTerms)}`,
    setSource,
    registerBuckets,
    picked,
    settlementKind ? buildSheetHtml(settlementKind, false, embeddedPreview).html : null,
  );

  // One settlement for each term, always with both pages: printing one page must not
  // replace the saved pair with it.
  const settlementPapers = useMemo(
    () => calc.activeTerms.map((term) => {
      const one: SettlementConfig = { ...cfg, includedTerms: [term], scopeMode: 'single_term', activeTerm: term };
      const figures = settle(one);
      const ref = calc.activeTerms.length === 1 ? editingRef : null;
      const built = buildSettlementHtml(one, figures, ref, hasDoc2 ? 'both' : 'account', false, false);
      return {
        term,
        ref: built.docRef,
        title: built.titleLabel,
        html: built.html,
        amount: figures.grand.rillcod,
        studentCount: figures.grand.count,
        config: one,
      };
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cfg, calc, hasDoc2, editingRef, schoolName, bankAccounts, currency, startYr, pageOrientation],
  );
  const registerPapers = useMemo(
    () => setDocumentsToSave(setSource, registerBuckets, { statement: true, schedule: true }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [registerBuckets, bankAccounts, currency, schoolName, preparedBy, logoSrc],
  );
  /** Is the copy in Saved documents the same as what is on screen? */
  const savedState = (papers: Array<{ ref: string; amount: number; studentCount: number }>): 'saved' | 'changed' | 'none' => {
    if (papers.length === 0) return 'none';
    const copies = papers.map((p) => savedDocs.find((d) => d.ref === p.ref && !d.archived));
    if (copies.some((c) => !c)) return 'none';
    return papers.every((p, i) => copies[i]!.studentCount === p.studentCount && Math.round(copies[i]!.amount ?? 0) === Math.round(p.amount))
      ? 'saved'
      : 'changed';
  };
  const settlementSaved = savedState(settlementPapers);
  const savedByPart = {
    statement: savedState(registerPapers.filter((p) => p.role === 'statement')),
    schedule: savedState(registerPapers.filter((p) => p.role === 'schedule')),
    account: settlementSaved,
    admin: settlementSaved,
  };

  const saveSet = () => {
    if (settlementKind) {
      for (const paper of settlementPapers) {
        // The parent confirms the save (or says why it failed) once the database answers.
        onDocumentPrinted?.({
          ref: paper.ref,
          title: paper.title,
          amount: paper.amount,
          studentCount: paper.studentCount,
          html: paper.html,
          config: paper.config,
          ownTerm: settlementPapers.length > 1 ? { academicYear: String(startYr), termNumber: paper.term } : undefined,
        });
      }
    }
    // The learner list goes to the database with the papers made from it.
    void flushFinanceWorkspace();
    const papers = registerPapers.filter((p) => picked[p.role]);
    if (papers.length > 0) onSaveStatements?.(papers);
  };

  const printSet = () => {
    if (pickedCount === 0) {
      toast.error('Tick at least one document to print.');
      return;
    }
    printHtml(buildSet(false), { features: 'width=1100,height=780' });
    saveSet();
  };

  const fileSlug = `${(cfg.documentTitle || 'settlement').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}-${startYr}`;

  const buildStructuredTables = () => {
    const activeTerms = calc.activeTerms;
    const isSingle = activeTerms.length === 1;
    const periodHeading = buildPeriodHeading(activeTerms, cfg.sessionLabel);
    const sym = currency === 'USD' ? '$' : 'NGN ';

    const accHead = isSingle
      ? ['ITEMS', `RATE / UNIT (${sym.trim()})`, `${termShortLabel(activeTerms[0])} TOTAL (${sym.trim()})`]
      : [
        'ITEMS',
        `RATE (${sym.trim()})`,
        ...activeTerms.map((t) => termShortLabel(t)),
        `GRAND TOTAL (${sym.trim()})`,
      ];

    const pushBlock = (
      target: Array<Array<string | number>>,
      heading: string | null,
      unit: string,
      g: number,
      f: number,
      b: number,
      cols: { t1: typeof calc.t1; t2: typeof calc.t2; t3: typeof calc.t3; grand: typeof calc.grand },
    ) => {
      if (heading) target.push([heading, ...Array(accHead.length - 1).fill('')]);
      const mk = (lbl: string, rt: string | number, byTerm: Record<SettlementTermKey, number>, vg: number) =>
        isSingle
          ? [lbl, rt, vg]
          : [lbl, rt, ...activeTerms.map((t) => byTerm[t]), vg];
      target.push(mk(`NO. OF ${unit}`, '-', { '1': cols.t1.count, '2': cols.t2.count, '3': cols.t3.count }, cols.grand.count));
      target.push(mk('AMOUNT PAID (GROSS)', g, { '1': cols.t1.amountPaid, '2': cols.t2.amountPaid, '3': cols.t3.amountPaid }, cols.grand.amountPaid));
      if (cfg.enableDeduction !== false) {
        target.push(mk((cfg.deductionLabel || 'LESS FOR SCHOOL FACILITIES').toUpperCase(), f, { '1': cols.t1.facilities, '2': cols.t2.facilities, '3': cols.t3.facilities }, cols.grand.facilities));
        target.push(mk('BALANCE (NET DISTRIBUTABLE)', b, { '1': cols.t1.balance, '2': cols.t2.balance, '3': cols.t3.balance }, cols.grand.balance));
      }
      target.push(mk(`EXTERNAL INSTRUCTORS - RILLCOD (${calc.rPct}%)`, `${calc.rPct}%`, { '1': cols.t1.rillcod, '2': cols.t2.rillcod, '3': cols.t3.rillcod }, cols.grand.rillcod));
      target.push(mk(`SCHOOL / OTHERS (${calc.sPct}%)`, `${calc.sPct}%`, { '1': cols.t1.schoolOthers, '2': cols.t2.schoolOthers, '3': cols.t3.schoolOthers }, cols.grand.schoolOthers));
    };

    const accBody: Array<Array<string | number>> = [];
    if (calc.isSec) {
      pushBlock(accBody, 'PART A - JUNIOR SECONDARY (JSS 1-3)', 'JSS STUDENTS', calc.gross, calc.fac, calc.balPerPupil, calc.jss);
      pushBlock(accBody, 'PART B - SENIOR SECONDARY (SSS 1-3)', 'SSS STUDENTS', calc.sssGross, calc.sssFac, calc.sssBalPerPupil, calc.sss);
      pushBlock(accBody, 'COMBINED SECONDARY GRAND TOTAL (JSS + SSS)', 'TOTAL STUDENTS', 0, 0, 0, { t1: calc.t1, t2: calc.t2, t3: calc.t3, grand: calc.grand });
    } else {
      pushBlock(accBody, null, 'PUPILS', calc.gross, calc.fac, calc.balPerPupil, { t1: calc.t1, t2: calc.t2, t3: calc.t3, grand: calc.grand });
    }

    const adminHead = isSingle
      ? [`${calc.sPct}% FOR SCHOOL / OTHERS`, '%', `AMOUNT (${sym.trim()})`, 'ACCOUNT NUMBER']
      : [`${calc.sPct}% FOR SCHOOL / OTHERS`, '%', ...activeTerms.map((t) => termShortLabel(t)), `GRAND TOTAL (${sym.trim()})`, 'ACCOUNT NUMBER'];

    const pickSchoolOthers = (cols: { t1: { schoolOthers: number }; t2: { schoolOthers: number }; t3: { schoolOthers: number } }, t: SettlementTermKey) =>
      t === '1' ? cols.t1.schoolOthers : t === '2' ? cols.t2.schoolOthers : cols.t3.schoolOthers;

    const adminBody: Array<Array<string | number>> = [
      ...(calc.isSec
        ? isSingle
          ? [
            [`JUNIOR SECONDARY (JNR) ${calc.sPct}% POOL`, 'JNR', calc.jss.grand.schoolOthers, ''],
            [`SENIOR SECONDARY (SNR) ${calc.sPct}% POOL`, 'SNR', calc.sss.grand.schoolOthers, ''],
          ]
          : [
            [`JUNIOR SECONDARY (JNR) ${calc.sPct}% POOL`, 'JNR', ...activeTerms.map((t) => pickSchoolOthers(calc.jss, t)), calc.jss.grand.schoolOthers, ''],
            [`SENIOR SECONDARY (SNR) ${calc.sPct}% POOL`, 'SNR', ...activeTerms.map((t) => pickSchoolOthers(calc.sss, t)), calc.sss.grand.schoolOthers, ''],
          ]
        : []),
      isSingle
        ? [`${calc.sPct}% FOR SCHOOL / OTHERS (POOL)`, `${calc.recipientPctTotal}%`, calc.grand.schoolOthers, '']
        : [`${calc.sPct}% FOR SCHOOL / OTHERS (POOL)`, `${calc.recipientPctTotal}%`, ...activeTerms.map((t) => pickSchoolOthers(calc, t)), calc.grand.schoolOthers, ''],
      ...calc.recipients.map((r) => isSingle
        ? [r.role, r.pctNum, r.grandAmt, r.accountNumber || '']
        : [r.role, r.pctNum, ...activeTerms.map((t) => (t === '1' ? r.t1Amt : t === '2' ? r.t2Amt : r.t3Amt)), r.grandAmt, r.accountNumber || '']),
    ];

    const perTermAdminTables = activeTerms.map((t) => {
      const tName = t === '1' ? '1st Term' : t === '2' ? '2nd Term' : '3rd Term';
      const tCol = t === '1' ? calc.t1 : t === '2' ? calc.t2 : calc.t3;
      const tJss = t === '1' ? calc.jss.t1 : t === '2' ? calc.jss.t2 : calc.jss.t3;
      const tSss = t === '1' ? calc.sss.t1 : t === '2' ? calc.sss.t2 : calc.sss.t3;
      const head = ['OFFICE / RECIPIENT', '% SHARE', tName.toUpperCase(), 'ACCOUNT NUMBER'];
      const body: (string | number)[][] = [
        ...(calc.isSec
          ? [
            [`JUNIOR SECONDARY (JNR) ${calc.sPct}% POOL`, 'JNR', tJss.schoolOthers, `${tJss.count} students`],
            [`SENIOR SECONDARY (SNR) ${calc.sPct}% POOL`, 'SNR', tSss.schoolOthers, `${tSss.count} students`],
          ]
          : []),
        [`${tName.toUpperCase()} ${calc.sPct}% SCHOOL / OTHERS POOL`, `${calc.recipientPctTotal}%`, tCol.schoolOthers, `${tCol.count} ${calc.isSec ? 'students' : 'pupils'}`],
        ...calc.recipients.map((r) => [
          r.role,
          r.pctNum,
          t === '1' ? r.t1Amt : t === '2' ? r.t2Amt : r.t3Amt,
          r.accountNumber || '',
        ]),
      ];
      return { term: t, tName, tCol, head, body };
    });

    const sigs = [
      { role: 'Prepared by', name: cfg.preparedBy },
      { role: 'Audited by', name: cfg.auditedBy },
      { role: 'Approved by', name: cfg.approvedBy },
    ];

    return { periodHeading, accHead, accBody, adminHead, adminBody, perTermAdminTables, sigs };
  };

  const handleExportXlsx = () => {
    const { periodHeading, accHead, accBody, adminHead, adminBody, perTermAdminTables, sigs } = buildStructuredTables();
    const usePerTermDoc2 = cfg.doc2PerTerm !== false && calc.activeTerms.length > 1;
    const doc2Sheets: XlsxSheetSpec[] = !cfg.includeSchoolShareDoc
      ? []
      : usePerTermDoc2
        ? perTermAdminTables.map((pt) => ({
          name: `Doc 2 - ${pt.tName}`,
          rows: [
            [cfg.documentTitle],
            [`${cfg.sessionLabel} · ${pt.tName} · ${calc.sPct}% School Share`],
            [],
            pt.head,
            ...pt.body,
            [],
            ...sigs.map((s) => [s.role, s.name, 'Sign/Date']),
          ],
        }))
        : [{
          name: `Doc 2 - ${calc.sPct}% School Share`,
          rows: [
            [cfg.documentTitle],
            [periodHeading],
            [],
            adminHead,
            ...adminBody,
            [],
            ...sigs.map((s) => [s.role, s.name, 'Sign/Date']),
          ],
        }];
    const sheets: XlsxSheetSpec[] = [
      {
        name: 'Doc 1 - Master Settlement',
        rows: [
          [cfg.documentTitle],
          [periodHeading],
          [],
          accHead,
          ...accBody,
          [],
          ...sigs.map((s) => [s.role, s.name, 'Sign/Date']),
        ],
      },
      ...doc2Sheets,
    ];
    downloadXlsxWorkbook(`${fileSlug}.xlsx`, sheets);
    toast.success(`Downloaded Excel workbook (.xlsx) with ${sheets.length} sheet${sheets.length === 1 ? '' : 's'}.`);
  };

  const handleExportDoc = () => {
    const { periodHeading, accHead, accBody, adminHead, adminBody, perTermAdminTables, sigs } = buildStructuredTables();
    const usePerTermDoc2 = cfg.doc2PerTerm !== false && calc.activeTerms.length > 1;
    const doc2Pages: PdfTableSection[] = !cfg.includeSchoolShareDoc
      ? []
      : usePerTermDoc2
        ? perTermAdminTables.map((pt) => ({
          title: cfg.documentTitle,
          subtitle: `${cfg.sessionLabel} · ${pt.tName} · ${calc.sPct}% School / Others Disbursement Schedule`,
          summaryItems: [
            { label: 'Term', value: pt.tName },
            { label: calc.isSec ? 'Students' : 'Pupils', value: String(pt.tCol.count) },
            { label: `${calc.sPct}% Pool`, value: fmtNaira(pt.tCol.schoolOthers, currency) },
            { label: 'Offices', value: String(calc.recipients.length) },
          ],
          head: pt.head,
          body: pt.body,
          signatories: sigs,
        }))
        : [{
          title: cfg.documentTitle,
          subtitle: `${periodHeading} · ${calc.sPct}% School / Others Disbursement Schedule`,
          summaryItems: [
            { label: 'Terms Covered', value: buildTermsSummary(calc.activeTerms) },
            { label: calc.isSec ? 'Total Students' : 'Total Pupils', value: String(calc.grand.count) },
            { label: `${calc.sPct}% Pool`, value: fmtNaira(calc.grand.schoolOthers, currency) },
            { label: 'Offices', value: String(calc.recipients.length) },
          ],
          head: adminHead,
          body: adminBody,
          signatories: sigs,
        }];
    const pages: PdfTableSection[] = [
      {
        title: cfg.documentTitle,
        subtitle: `${periodHeading} · Master Account Settlement (${calc.rPct}% / ${calc.sPct}%)`,
        summaryItems: [
          { label: calc.isSec ? 'Total Students' : 'Total Pupils', value: String(calc.grand.count) },
          { label: 'Gross Paid', value: fmtNaira(calc.grand.amountPaid, currency) },
          { label: `Rillcod (${calc.rPct}%)`, value: fmtNaira(calc.grand.rillcod, currency) },
          { label: 'School Total', value: fmtNaira(calc.grand.totalSchoolRetained, currency) },
        ],
        head: accHead,
        body: accBody,
        signatories: sigs,
      },
      ...doc2Pages,
    ];
    downloadStructuredDocx(`${fileSlug}.docx`, pages, pageOrientation);
    toast.success(`Downloaded genuine Word document (.docx · ${pageOrientation}) with ${pages.length} page${pages.length === 1 ? '' : 's'}.`);
  };

  const handleExportPdf = async () => {
    const { periodHeading, accHead, accBody, adminHead, adminBody, perTermAdminTables, sigs } = buildStructuredTables();
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const isWofDoc = /word\s+of\s+faith/i.test(`${schoolName} ${cfg.documentTitle}`);
    const schoolLogoUrl = isWofDoc ? `${origin}/images/schools/word-of-faith-logo.jpg` : undefined;
    const rillcodLogoUrl = `${origin}/logo.png`;
    const usePerTermDoc2 = cfg.doc2PerTerm !== false && calc.activeTerms.length > 1;
    const doc2Pages: PdfTableSection[] = !cfg.includeSchoolShareDoc
      ? []
      : usePerTermDoc2
        ? perTermAdminTables.map((pt) => ({
          title: cfg.documentTitle,
          subtitle: `${cfg.sessionLabel} · ${pt.tName} · ${calc.sPct}% School / Others Disbursement Schedule`,
          leftLogoUrl: schoolLogoUrl,
          singlePageExecutive: true,
          summaryItems: [
            { label: 'Term', value: pt.tName },
            { label: calc.isSec ? 'Students' : 'Pupils', value: String(pt.tCol.count) },
            { label: 'Offices', value: String(calc.recipients.length) },
            { label: `${calc.sPct}% Pool`, value: fmtNaira(pt.tCol.schoolOthers, currency) },
          ],
          head: pt.head,
          body: pt.body,
          signatories: sigs,
        }))
        : [{
          title: cfg.documentTitle,
          subtitle: `${periodHeading} · ${calc.sPct}% School / Others Disbursement Schedule`,
          leftLogoUrl: schoolLogoUrl,
          singlePageExecutive: true,
          summaryItems: [
            { label: 'Terms Covered', value: buildTermsSummary(calc.activeTerms) },
            { label: calc.isSec ? 'Total Students' : 'Total Pupils', value: String(calc.grand.count) },
            { label: 'Offices', value: String(calc.recipients.length) },
            { label: `${calc.sPct}% Pool`, value: fmtNaira(calc.grand.schoolOthers, currency) },
          ],
          head: adminHead,
          body: adminBody,
          signatories: sigs,
        }];
    const pages: PdfTableSection[] = [
      {
        title: cfg.documentTitle,
        subtitle: `${periodHeading} · Master Account Settlement (${calc.rPct}% / ${calc.sPct}%)`,
        leftLogoUrl: schoolLogoUrl,
        rightLogoUrl: rillcodLogoUrl,
        singlePageExecutive: !calc.isSec,
        summaryItems: [
          { label: calc.isSec ? 'Total Students' : 'Total Pupils', value: String(calc.grand.count) },
          { label: 'Gross Paid', value: fmtNaira(calc.grand.amountPaid, currency) },
          { label: 'School Retained', value: fmtNaira(calc.grand.totalSchoolRetained, currency) },
          { label: `Rillcod (${calc.rPct}%)`, value: fmtNaira(calc.grand.rillcod, currency) },
        ],
        head: accHead,
        body: accBody,
        signatories: sigs,
      },
      ...doc2Pages,
    ];
    await downloadStructuredPdf(`${fileSlug}.pdf`, pages, pageOrientation);
    toast.success(`Downloaded ${pages.length}-page PDF (.pdf · ${pageOrientation}).`);
  };

  const liveCanvasHtml = useMemo(
    () => (pickedCount > 0 ? buildSet(true) : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cfg, calc, picked.statement, picked.schedule, picked.account, picked.admin, registerBuckets, bankAccounts, currency, startYr, pageOrientation],
  );

  // Responsive A4 preview scaling (Portrait 800px / Landscape 1080px → fits any phone or desktop cleanly)
  const SHEET_PX_W = pageOrientation === 'portrait' ? 800 : 1080;
  const doc2PageCount = cfg.includeSchoolShareDoc === false
    ? 0
    : (cfg.doc2PerTerm !== false && calc.activeTerms.length > 1 ? calc.activeTerms.length : 1);
  const pageCount = Math.max(1, (picked.statement ? 1 : 0) + (picked.schedule ? 1 : 0) + (picked.account ? 1 : 0) + (picked.admin ? doc2PageCount : 0));
  const defaultSheetH = pageOrientation === 'portrait'
    ? pageCount * 1060
    : pageCount * 760;
  const SHEET_PX_H = measuredSheetHeight && measuredSheetHeight > 200 ? measuredSheetHeight : defaultSheetH;
  const fitScale = Math.min(1, Math.max(0.26, (previewContainerWidth - 20) / SHEET_PX_W));
  const activePreviewScale = previewZoomMode === 'fit' ? fitScale : previewCustomZoom;
  const scaledW = Math.round(SHEET_PX_W * activePreviewScale);
  const scaledH = Math.round(SHEET_PX_H * activePreviewScale);

  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4 shadow-sm">
      {/* Clean Compact Header + Preset Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <h3 className="text-sm sm:text-base font-black text-foreground">
            Term documents: SBS, CS and Settlement ({calc.rPct}% / {calc.sPct}%)
          </h3>
          <p className="text-[11px] text-muted-foreground">
            {cfg.documentTitle} · {cfg.sessionLabel}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {onBackToSbs && (
            <button
              type="button"
              onClick={onBackToSbs}
              className="rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/15 px-2.5 py-1.5 text-[11px] font-black text-primary transition-colors"
            >
              ← Edit learners
            </button>
          )}
          <button
            type="button"
            onClick={saveAsSchoolTemplate}
            className="rounded-lg border border-emerald-600/40 bg-emerald-500/10 hover:bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-black text-emerald-800 dark:text-emerald-300 transition-colors"
            title="Save this school's split %, deductions, Doc 2 offices, and signatories as its default template for all future sessions"
          >
            Save School Default
          </button>
          <button
            type="button"
            onClick={handleClearAndResync}
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/15 px-2.5 py-1.5 text-[11px] font-black text-rose-700 dark:text-rose-300 transition-colors"
            title="Wipe all stale cached settlement data for this school and rebuild automatically from live SBS registers"
          >
            Clear &amp; Resync
          </button>
          <button
            type="button"
            onClick={() => {
              setCfg((prev) => ({
                ...prev,
                documentTitle: buildOfficialHeading(schoolName, prev.section),
                enableDeduction: false,
                facilitiesPerPupil: '0',
                sssFacilitiesPerPupil: '0',
                includeSchoolShareDoc: false,
                rillcodPct: defaultRillcodPct || '70',
                schoolShareRecipients: STANDARD_DEFAULT_RECIPIENTS.map((r) => ({ ...r })),
              }));
              toast.success('Switched to Standard Split (no deduction, 1-page Account Settlement).');
            }}
            className="rounded-lg border border-border bg-background hover:bg-muted px-2.5 py-1.5 text-[11px] font-bold text-foreground transition-colors"
          >
            Standard Split
          </button>
          <button
            type="button"
            onClick={() => {
              setCfg((prev) => ({
                ...prev,
                documentTitle: buildOfficialHeading(schoolName || 'WORD OF FAITH', prev.section),
                enableDeduction: true,
                deductionLabel: 'LESS FOR SCHOOL FACILITIES',
                includeSchoolShareDoc: true,
                grossPerPupil: WOF_DEFAULTS.grossPerPupil,
                facilitiesPerPupil: WOF_DEFAULTS.facilitiesPerPupil,
                sssGrossPerPupil: WOF_DEFAULTS.grossPerPupil,
                sssFacilitiesPerPupil: WOF_DEFAULTS.facilitiesPerPupil,
                rillcodPct: WOF_DEFAULTS.rillcodPct,
                schoolShareRecipients: WOF_DEFAULT_RECIPIENTS.map((r) => ({ ...r })),
                preparedBy: WOF_DEFAULTS.preparedBy,
                auditedBy: WOF_DEFAULTS.auditedBy,
                approvedBy: WOF_DEFAULTS.approvedBy,
              }));
              toast.success('Loaded Word of Faith preset (65% / 35% + Doc 2).');
            }}
            className="rounded-lg border border-emerald-600/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-2.5 py-1.5 text-[11px] font-black text-emerald-800 dark:text-emerald-300 transition-colors"
          >
            Word of Faith Preset
          </button>
        </div>
      </div>

      {/* Unified Section, Terms & Single Register Sync Bar (Smooth Mobile Swipe + 3-Col Terms) */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/25 p-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1">
          {([
            { id: 'primary' as const, label: 'Primary' },
            { id: 'junior_secondary' as const, label: 'JSS' },
            { id: 'senior_secondary' as const, label: 'SSS' },
            { id: 'secondary' as const, label: 'Secondary (JSS+SSS)' },
          ]).map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => switchSection(sec.id)}
              className={`shrink-0 min-h-10 px-3 py-1.5 rounded-xl text-xs font-black whitespace-nowrap transition-colors ${cfg.section === sec.id
                ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground shadow-sm'
                : 'border border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
            >
              {sec.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="grid grid-cols-3 sm:flex items-center gap-1.5">
            {([
              { num: '1' as const, label: '1st Term' },
              { num: '2' as const, label: '2nd Term' },
              { num: '3' as const, label: '3rd Term' },
            ]).map((t) => {
              const checked = calc.activeTerms.includes(t.num);
              return (
                <button
                  key={t.num}
                  type="button"
                  onClick={() => toggleTerm(t.num)}
                  aria-pressed={checked}
                  className={`inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-black transition-colors ${checked
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-primary dark:bg-primary dark:text-primary-foreground shadow-sm'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                >
                  <span>{checked ? '✓' : '+'}</span>
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
          {schoolId && (
            <button
              type="button"
              onClick={syncAllTermsFromRegisters}
              className="w-full sm:w-auto inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 px-3.5 py-2 text-xs font-black text-white shadow-sm transition-colors"
              title="Sync Terms 1–3 counts and verified audit IDs from saved registers"
            >
              <ArrowPathIcon className="h-3.5 w-3.5" />
              <span>Sync Registers</span>
            </button>
          )}
        </div>
      </div>

      {/* Verified Source Register Audit Link Banner */}
      {(() => {
        const linkedEntries = calc.activeTerms
          .map((t) => ({ term: t, audit: cfg.sourceAudits?.[t] }))
          .filter((x): x is { term: SettlementTermKey; audit: SettlementSourceAudit } => Boolean(x.audit && x.audit.receiptedCount > 0));
        if (linkedEntries.length === 0) return null;
        return (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-500/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-md bg-emerald-700 text-white px-2 py-0.5 text-[9px] font-black uppercase tracking-wider">
                Source Verified
              </span>
              {linkedEntries.map(({ term, audit }) => {
                const pKey = term === '1' ? 't1' : term === '2' ? 't2' : 't3';
                const entered = (parseInt(cfg.pupils[pKey], 10) || 0) + (calc.isSec ? (parseInt(cfg.sssPupils?.[pKey] || '', 10) || 0) : 0);
                const matches = entered === audit.receiptedCount;
                return (
                  <span key={term} className="font-bold text-foreground">
                    Term {term}: <strong>{audit.receiptedCount}</strong> receipts
                    {audit.receiptRange ? ` (${audit.receiptRange})` : ''}
                    {audit.paymentPeriod ? ` · ${audit.paymentPeriod}` : ''}
                    {' · '}
                    <code className="font-mono text-[10px] font-black text-emerald-900 dark:text-emerald-300">{audit.checksum}</code>
                    {!matches && (
                      <span className="ml-1.5 inline-flex items-center rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 px-1.5 py-0.5 text-[9px] font-black">
                        Edited ({entered} vs {audit.receiptedCount})
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setCfg((p) => ({ ...p, sourceAudits: {} }))}
              className="text-[10px] font-bold text-muted-foreground hover:text-foreground underline"
            >
              Unlink
            </button>
          </div>
        );
      })()}

      {/* Scalable Saved Academic Sessions Switcher (1-tap jump between saved years) */}
      {savedRegisterYears.length > 1 && onChangeYear && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-muted/25 px-3 py-2">
          <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mr-0.5">Saved Sessions:</span>
          {savedRegisterYears.map((item) => {
            const active = item.year === String(startYr);
            return (
              <button
                key={`sett-yr-${item.year}`}
                type="button"
                onClick={() => onChangeYear(item.year)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-black transition-colors ${active
                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                  : 'border-border bg-card text-foreground hover:bg-muted'
                  }`}
              >
                {item.year}/{parseInt(item.year, 10) + 1} ({item.termCount}T)
              </button>
            );
          })}
        </div>
      )}

      {/* Collapsible Document Title, Options & Signatories */}
      <details className="rounded-xl border border-border bg-muted/20 px-3.5 py-2.5">
        <summary className="flex flex-wrap items-center justify-between gap-2 cursor-pointer list-none select-none">
          <span className="text-xs font-black text-foreground">
            Document Title, Options &amp; Signatories
          </span>
          <span className="text-[11px] text-muted-foreground">
            {cfg.enableDeduction !== false ? 'With Facility Deduction' : 'No Deduction'}
            {' · '}
            {cfg.includeSchoolShareDoc !== false ? '2 Docs' : '1 Doc'}
            {' · '}Customize ▾
          </span>
        </summary>
        <div className="mt-3 pt-3 border-t border-border/70 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
                Official Document Title
              </label>
              <input
                type="text"
                value={cfg.documentTitle}
                onChange={(e) => setCfg((p) => ({ ...p, documentTitle: e.target.value }))}
                className="w-full min-h-10 rounded-xl border border-border bg-background px-3 py-1.5 text-sm sm:text-xs font-bold text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
                Academic Session / Year
              </label>
              <input
                type="text"
                value={cfg.sessionLabel}
                onChange={(e) => setCfg((p) => ({ ...p, sessionLabel: e.target.value }))}
                placeholder="2025/2026 ACADEMIC SESSION"
                className="w-full min-h-10 rounded-xl border border-border bg-background px-3 py-1.5 text-sm sm:text-xs font-bold text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-foreground">
              <input
                type="checkbox"
                checked={cfg.enableDeduction !== false}
                onChange={(e) => setCfg((p) => ({ ...p, enableDeduction: e.target.checked }))}
                className="h-3.5 w-3.5 accent-emerald-700"
              />
              <span>Deduct Facilities before Split</span>
            </label>
            {cfg.enableDeduction !== false && (
              <input
                type="text"
                aria-label="Deduction line label"
                value={cfg.deductionLabel}
                onChange={(e) => setCfg((p) => ({ ...p, deductionLabel: e.target.value }))}
                placeholder="LESS FOR SCHOOL FACILITIES"
                className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-bold text-foreground uppercase focus:border-primary focus:outline-none w-56"
              />
            )}
            <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-foreground">
                <input
                  type="checkbox"
                  checked={cfg.includeSchoolShareDoc !== false}
                  onChange={(e) => setCfg((p) => ({ ...p, includeSchoolShareDoc: e.target.checked }))}
                  className="h-3.5 w-3.5 accent-emerald-700"
                />
                <span>Include Doc 2 ({calc.sPct}% School Breakdown)</span>
              </label>
              {cfg.includeSchoolShareDoc !== false && calc.activeTerms.length > 1 && (
                <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-[11px] font-black">
                  <button
                    type="button"
                    onClick={() => setCfg((p) => ({ ...p, doc2PerTerm: false }))}
                    className={`px-2 py-0.5 rounded-md transition-colors ${cfg.doc2PerTerm === false ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                    title="One combined Doc 2 page showing all active terms together"
                  >
                    1 Combined Doc 2
                  </button>
                  <button
                    type="button"
                    onClick={() => setCfg((p) => ({ ...p, doc2PerTerm: true }))}
                    className={`px-2 py-0.5 rounded-md transition-colors ${cfg.doc2PerTerm !== false ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                    title="1 Master Doc 1 sheet + 1 separate Doc 2 payout sheet for each active term"
                  >
                    Doc 2 By Term ({calc.activeTerms.length})
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">Prepared By</label>
              <input
                type="text"
                value={cfg.preparedBy}
                onChange={(e) => setCfg((p) => ({ ...p, preparedBy: e.target.value }))}
                placeholder="Prepared by name"
                className="w-full min-h-10 rounded-xl border border-border bg-background px-3 py-1.5 text-sm sm:text-xs font-semibold text-foreground"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">Audited By</label>
              <input
                type="text"
                value={cfg.auditedBy}
                onChange={(e) => setCfg((p) => ({ ...p, auditedBy: e.target.value }))}
                placeholder="Audited by name"
                className="w-full min-h-10 rounded-xl border border-border bg-background px-3 py-1.5 text-sm sm:text-xs font-semibold text-foreground"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">Approved By</label>
              <input
                type="text"
                value={cfg.approvedBy}
                onChange={(e) => setCfg((p) => ({ ...p, approvedBy: e.target.value }))}
                placeholder="Approved by name"
                className="w-full min-h-10 rounded-xl border border-border bg-background px-3 py-1.5 text-sm sm:text-xs font-semibold text-foreground"
              />
            </div>
          </div>
        </div>
      </details>

      {/* Per-Pupil Fee & Split Formula */}
      <div className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-black uppercase tracking-wider text-foreground">
            {calc.isSec ? 'Junior Secondary (JSS 1–3) Fee Structure' : 'Primary Per-Pupil Fee & Split Formula'}
          </span>
          <span className="text-[10px] font-bold text-muted-foreground">
            Split: Rillcod {calc.rPct}% · School/Others {calc.sPct}%
          </span>
        </div>
        <div className={`grid grid-cols-2 ${cfg.enableDeduction !== false ? 'sm:grid-cols-4' : 'sm:grid-cols-2'} gap-3`}>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
              {calc.isSec ? 'JSS Paid / Student' : 'Amount Paid / Pupil'}
            </label>
            <input
              type="number"
              min={0}
              value={cfg.grossPerPupil}
              onChange={(e) => setCfg((p) => ({ ...p, grossPerPupil: e.target.value }))}
              className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm font-black text-foreground tabular-nums"
            />
          </div>
          {cfg.enableDeduction !== false && (
            <>
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
                  {calc.isSec ? 'JSS Less Deduction' : 'Less Deduction / Pupil'}
                </label>
                <input
                  type="number"
                  min={0}
                  value={cfg.facilitiesPerPupil}
                  onChange={(e) => setCfg((p) => ({ ...p, facilitiesPerPupil: e.target.value }))}
                  className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm font-black text-foreground tabular-nums"
                />
              </div>
              <div>
                <span className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
                  {calc.isSec ? 'JSS Net Balance' : 'Balance / Pupil'}
                </span>
                <div className="rounded-lg border border-border bg-muted/50 px-2.5 py-1.5 text-sm font-black text-foreground tabular-nums">
                  {fmtNaira(calc.balPerPupil, currency)}
                </div>
              </div>
            </>
          )}
          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
              Rillcod % / School ({calc.sPct}%)
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={cfg.rillcodPct}
              onChange={(e) => setCfg((p) => ({ ...p, rillcodPct: e.target.value }))}
              className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm font-black text-foreground tabular-nums"
            />
          </div>
        </div>

        {calc.isSec && (
          <div className={`grid grid-cols-2 ${cfg.enableDeduction !== false ? 'sm:grid-cols-4' : 'sm:grid-cols-2'} gap-3 pt-2.5 border-t border-border/70`}>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300 mb-1">
                SSS Paid / Student
              </label>
              <input
                type="number"
                min={0}
                value={cfg.sssGrossPerPupil}
                onChange={(e) => setCfg((p) => ({ ...p, sssGrossPerPupil: e.target.value }))}
                className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm font-black text-foreground tabular-nums"
              />
            </div>
            {cfg.enableDeduction !== false && (
              <>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300 mb-1">
                    SSS Less Deduction
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={cfg.sssFacilitiesPerPupil}
                    onChange={(e) => setCfg((p) => ({ ...p, sssFacilitiesPerPupil: e.target.value }))}
                    className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm font-black text-foreground tabular-nums"
                  />
                </div>
                <div>
                  <span className="block text-[10px] font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300 mb-1">
                    SSS Net Balance
                  </span>
                  <div className="rounded-lg border border-border bg-muted/50 px-2.5 py-1.5 text-sm font-black text-foreground tabular-nums">
                    {fmtNaira(calc.sssBalPerPupil, currency)}
                  </div>
                </div>
              </>
            )}
            <div className="flex items-end">
              <p className="text-[10px] text-muted-foreground leading-snug">
                JSS &amp; SSS are calculated separately in Doc 1{cfg.includeSchoolShareDoc !== false ? ` and combined into the ${calc.sPct}% pool in Doc 2.` : '.'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Termly Pupil / Student Counts (shows only selected terms so 1-term view stays uncluttered) */}
      <div className={`grid grid-cols-1 ${calc.activeTerms.length === 2 ? 'sm:grid-cols-2' : calc.activeTerms.length === 3 ? 'sm:grid-cols-3' : ''} gap-3`}>
        {([
          { key: 't1' as const, num: '1' as const, label: '1st Term', col: calc.t1 },
          { key: 't2' as const, num: '2' as const, label: '2nd Term', col: calc.t2 },
          { key: 't3' as const, num: '3' as const, label: '3rd Term', col: calc.t3 },
        ]).filter((t) => calc.activeTerms.includes(t.num)).map((t) => {
          return (
            <div key={t.key} className="rounded-xl border border-border bg-background p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-black uppercase tracking-wider text-foreground">
                  {t.label} {calc.isSec ? 'Students' : 'Pupils'}
                </label>
                {schoolId && (
                  <button
                    type="button"
                    disabled={pullingCount}
                    onClick={() => void pullActivePupilCount(t.num)}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-card hover:bg-muted px-2 py-0.5 text-[10px] font-bold text-foreground transition-colors disabled:opacity-40"
                    title={calc.isSec ? 'Auto-pull JSS and SSS counts for this term' : 'Auto-pull enrolled pupil count for this term'}
                  >
                    <ArrowPathIcon className={`h-3 w-3 ${pullingCount ? 'animate-spin' : ''}`} />
                    Pull
                  </button>
                )}
              </div>
              {calc.isSec ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="block text-[9px] font-black uppercase tracking-wider text-muted-foreground mb-0.5">JSS</span>
                    <input
                      type="number"
                      min={0}
                      aria-label={`${t.label} Junior Secondary student count`}
                      placeholder="JSS"
                      value={cfg.pupils[t.key]}
                      onChange={(e) => setCfg((p) => ({ ...p, pupils: { ...p.pupils, [t.key]: e.target.value } }))}
                      className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm font-black text-foreground tabular-nums focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <span className="block text-[9px] font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300 mb-0.5">SSS</span>
                    <input
                      type="number"
                      min={0}
                      aria-label={`${t.label} Senior Secondary student count`}
                      placeholder="SSS"
                      value={cfg.sssPupils?.[t.key] ?? ''}
                      onChange={(e) => setCfg((p) => ({ ...p, sssPupils: { ...(p.sssPupils ?? { t1: '', t2: '', t3: '' }), [t.key]: e.target.value } }))}
                      className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm font-black text-foreground tabular-nums focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <input
                  type="number"
                  min={0}
                  aria-label={`${t.label} pupil count`}
                  placeholder="e.g. 12"
                  value={cfg.pupils[t.key]}
                  onChange={(e) => setCfg((p) => ({ ...p, pupils: { ...p.pupils, [t.key]: e.target.value } }))}
                  className="w-full rounded-lg border border-border bg-card px-3 py-2 text-base font-black text-foreground tabular-nums focus:border-primary focus:outline-none"
                />
              )}
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>Rillcod ({calc.rPct}%): <strong className="text-foreground">{fmtNaira(t.col.rillcod, currency)}</strong></span>
                <span>School: <strong className="text-foreground">{fmtNaira(t.col.totalSchoolRetained, currency)}</strong></span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Consolidated At-a-Glance Summary Strip */}
      <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-300/60 dark:border-emerald-500/25 pb-1.5">
          <span className="text-[10px] font-black uppercase tracking-wider text-emerald-950 dark:text-emerald-200">
            At-a-Glance Settlement Total · {buildTermsSummary(calc.activeTerms)}
          </span>
          <span className="text-[10px] font-bold text-emerald-900/80 dark:text-emerald-300">
            {cfg.section === 'junior_secondary'
              ? 'Junior Secondary (JNR)'
              : cfg.section === 'senior_secondary'
                ? 'Senior Secondary (SNR)'
                : cfg.section === 'secondary'
                  ? 'Secondary (JNR + SNR Separate)'
                  : 'Primary Section'}
            {' · '}
            {cfg.includeSchoolShareDoc !== false ? '2 Docs (Account + Admin)' : '1 Doc (Account Only)'}
          </span>
        </div>
        <div className={`grid grid-cols-2 ${cfg.enableDeduction !== false ? 'sm:grid-cols-6' : 'sm:grid-cols-4'} gap-2.5`}>
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900/75 dark:text-emerald-300">
              {calc.isSec ? 'Total Students' : 'Total Pupils'}
            </p>
            <p className="text-lg font-black text-emerald-950 dark:text-emerald-100 tabular-nums">{calc.grand.count}</p>
          </div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900/75 dark:text-emerald-300">Gross Paid</p>
            <p className="text-lg font-black text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(calc.grand.amountPaid, currency)}</p>
          </div>
          {cfg.enableDeduction !== false && (
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900/75 dark:text-emerald-300">Facilities</p>
              <p className="text-lg font-black text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(calc.grand.facilities, currency)}</p>
            </div>
          )}
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900/75 dark:text-emerald-300">Rillcod ({calc.rPct}%)</p>
            <p className="text-lg font-black text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(calc.grand.rillcod, currency)}</p>
          </div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900/75 dark:text-emerald-300">School Pool ({calc.sPct}%)</p>
            <p className="text-lg font-black text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(calc.grand.schoolOthers, currency)}</p>
          </div>
          {cfg.enableDeduction !== false && (
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900/75 dark:text-emerald-300">School Total</p>
              <p className="text-lg font-black text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(calc.grand.totalSchoolRetained, currency)}</p>
            </div>
          )}
        </div>
      </div>

      {/* Document 2: Collapsible, Spacious Mobile-First School / Others Share Breakdown */}
      {cfg.includeSchoolShareDoc !== false && (
        <details className="rounded-xl border border-border bg-muted/20 p-3.5">
          <summary className="flex flex-wrap items-center justify-between gap-2 cursor-pointer list-none select-none">
            <div className="min-w-0">
              <p className="text-xs font-black text-foreground">
                Document 2 — {calc.sPct}% School Disbursement ({fmtNaira(calc.grand.schoolOthers, currency)})
              </p>
              <p className="text-[11px] text-muted-foreground">
                {calc.recipients.length} offices · Total {calc.recipientPctTotal}% · Tap to edit ▾
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider border ${Math.abs(calc.recipientPctTotal - 100) < 0.01
                ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30'
                : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                }`}
            >
              {calc.recipientPctTotal}%
            </span>
          </summary>

          <div className="mt-3 pt-3 border-t border-border/70 space-y-2.5">
            <div className="flex flex-wrap items-center justify-end gap-2">
              {Math.abs(calc.recipientPctTotal - 100) >= 0.01 && calc.recipients.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const diff = Math.round((100 - calc.recipientPctTotal) * 100) / 100;
                    setCfg((p) => {
                      if (!p.schoolShareRecipients?.length) return p;
                      const first = p.schoolShareRecipients[0];
                      const nextFirstPct = Math.max(0, Math.round(((parseFloat(first.pct) || 0) + diff) * 100) / 100);
                      return {
                        ...p,
                        schoolShareRecipients: p.schoolShareRecipients.map((r, idx) =>
                          idx === 0 ? { ...r, pct: String(nextFirstPct) } : r,
                        ),
                      };
                    });
                    toast.success('Balanced recipient percentages cleanly to 100%.');
                  }}
                  className="min-h-9 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-1.5 text-xs font-black text-rose-700 dark:text-rose-300 transition-colors"
                >
                  Auto-Balance 100%
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setCfg((p) => ({
                    ...p,
                    schoolShareRecipients: [
                      ...(p.schoolShareRecipients ?? []),
                      { id: `row-${Date.now()}`, role: 'OTHER', pct: '0', accountNumber: '' },
                    ],
                  }))
                }
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-card hover:bg-muted px-3 py-1.5 text-xs font-black text-foreground"
              >
                <PlusIcon className="h-3.5 w-3.5" /> Add Office
              </button>
            </div>

            <div className="space-y-2">
              {calc.recipients.map((rec, idx) => (
                <div key={rec.id} className="rounded-xl border border-border bg-card p-2.5 space-y-2 sm:space-y-0 sm:grid sm:grid-cols-12 sm:gap-2 sm:items-center">
                  <div className="flex items-center gap-2 sm:col-span-4">
                    <input
                      type="text"
                      aria-label={`Recipient role ${idx + 1}`}
                      value={rec.role}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCfg((p) => ({
                          ...p,
                          schoolShareRecipients: p.schoolShareRecipients.map((r) =>
                            r.id === rec.id ? { ...r, role: val } : r,
                          ),
                        }));
                      }}
                      className="flex-1 min-h-11 sm:min-h-9 rounded-lg border border-border bg-background px-2.5 py-1.5 text-base sm:text-xs font-bold text-foreground uppercase focus:border-primary focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label={`Remove ${rec.role}`}
                      onClick={() =>
                        setCfg((p) => ({
                          ...p,
                          schoolShareRecipients: p.schoolShareRecipients.filter((r) => r.id !== rec.id),
                        }))
                      }
                      className="sm:hidden min-h-11 min-w-11 flex items-center justify-center rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 shrink-0"
                    >
                      <TrashIcon className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:contents">
                    <div className="sm:col-span-2">
                      <div className="relative">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          aria-label={`Percentage for ${rec.role}`}
                          value={rec.pct}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCfg((p) => ({
                              ...p,
                              schoolShareRecipients: p.schoolShareRecipients.map((r) =>
                                r.id === rec.id ? { ...r, pct: val } : r,
                              ),
                            }));
                          }}
                          className="w-full min-h-11 sm:min-h-9 rounded-lg border border-border bg-background px-2.5 py-1.5 pr-6 text-base sm:text-xs font-black text-foreground tabular-nums focus:border-primary focus:outline-none"
                        />
                        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">%</span>
                      </div>
                    </div>
                    <div className="sm:col-span-2 flex items-center justify-end text-sm sm:text-xs font-black text-emerald-800 dark:text-emerald-300 tabular-nums pr-1">
                      {fmtNaira(rec.grandAmt, currency)}
                    </div>
                  </div>
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      aria-label={`Account number for ${rec.role}`}
                      placeholder="Account No."
                      value={rec.accountNumber}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCfg((p) => ({
                          ...p,
                          schoolShareRecipients: p.schoolShareRecipients.map((r) =>
                            r.id === rec.id ? { ...r, accountNumber: val } : r,
                          ),
                        }));
                      }}
                      className="w-full min-h-11 sm:min-h-9 rounded-lg border border-border bg-background px-2.5 py-1.5 text-base sm:text-xs font-mono text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div className="hidden sm:flex sm:col-span-1 justify-end">
                    <button
                      type="button"
                      aria-label={`Remove ${rec.role}`}
                      onClick={() =>
                        setCfg((p) => ({
                          ...p,
                          schoolShareRecipients: p.schoolShareRecipients.filter((r) => r.id !== rec.id),
                        }))
                      }
                      className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                    >
                      <TrashIcon className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </details>
      )}

      {/* Clean Mobile-First Print, Save & Single Export Bar */}
      <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 pt-2 border-t border-border">
        <button
          type="button"
          onClick={() => {
            if (typeof window !== 'undefined' && window.innerWidth < 768) {
              setCanvasOpen(true);
              setTimeout(() => previewCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
              return;
            }
            printSet();
          }}
          className="w-full sm:w-auto inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-primary dark:text-primary-foreground px-4 py-2.5 text-xs font-black text-white shadow-sm transition-colors"
        >
          <PrinterIcon className="h-4 w-4" />
          <span>Print and save all ({pickedCount})</span>
        </button>
        <div className="grid grid-cols-2 sm:flex items-center gap-2">
          {onDocumentPrinted && (
            <button
              type="button"
              onClick={saveSet}
              disabled={pickedCount === 0}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-emerald-600/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 py-2 text-xs font-black text-emerald-800 dark:text-emerald-300 transition-colors"
            >
              <span>Save all</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setPreviewFullscreen(false);
              setCanvasOpen((v) => {
                const next = !v;
                if (next) {
                  setTimeout(() => previewCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
                }
                return next;
              });
            }}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-background hover:bg-muted px-3 py-2 text-xs font-bold text-foreground transition-colors"
          >
            <EyeIcon className="h-4 w-4" />
            <span>{canvasOpen ? 'Hide Preview' : 'Preview'}</span>
          </button>
        </div>
        <div className="flex items-center gap-1.5 w-full sm:w-auto sm:ml-auto">
          <select
            aria-label="Choose settlement export format"
            value={exportFormat}
            onChange={(e) => setExportFormat(e.target.value as typeof exportFormat)}
            className="flex-1 sm:flex-initial min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground focus:outline-none focus:border-primary"
          >
            <option value="pdf">PDF (.pdf)</option>
            <option value="docx">Word (.docx)</option>
            <option value="xlsx">Excel (.xlsx)</option>
          </select>
          <button
            type="button"
            onClick={() => {
              if (exportFormat === 'pdf') void handleExportPdf();
              else if (exportFormat === 'docx') handleExportDoc();
              else handleExportXlsx();
            }}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary/90 px-4 py-2 text-xs font-black text-primary-foreground shadow-sm transition-colors shrink-0"
          >
            <ArrowDownTrayIcon className="h-4 w-4" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* Live WYSIWYG A4 Document Canvas (Responsive Fit-to-Width on Mobile & Desktop + Portal Fullscreen) */}
      {canvasOpen && (() => {
        const previewNode = (
          <div
            ref={previewFullscreen ? undefined : previewCardRef}
            className={
              previewFullscreen
                ? 'fixed inset-0 z-[10060] flex flex-col bg-slate-900/95 backdrop-blur-sm p-2 sm:p-4'
                : 'rounded-xl border-2 border-primary/30 overflow-hidden bg-slate-100 dark:bg-slate-900'
            }
          >
          <div className={`flex flex-wrap items-center justify-between gap-2 bg-card border-b border-border px-3 py-2 ${previewFullscreen ? 'rounded-t-xl' : ''}`}>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-primary mr-1">
                Live Preview
              </span>
              {([
                { id: 'statement' as const, label: 'SBS · Statement', off: !hasRegister },
                { id: 'schedule' as const, label: 'CS · Learner list', off: !hasRegister },
                { id: 'account' as const, label: 'SET · Doc 1', off: false },
                { id: 'admin' as const, label: `SET · Doc 2 (${calc.sPct}%)`, off: !hasDoc2 },
              ]).map((part) => (
                <label
                  key={part.id}
                  className={`inline-flex min-h-10 sm:min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-black transition-colors ${part.off
                    ? 'cursor-not-allowed border-dashed border-border text-muted-foreground opacity-60'
                    : picked[part.id]
                      ? 'cursor-pointer border-primary/50 bg-primary/10 text-primary'
                      : 'cursor-pointer border-border bg-background text-muted-foreground hover:text-foreground'
                    }`}
                >
                  <input
                    type="checkbox"
                    checked={picked[part.id]}
                    disabled={part.off}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setMeasuredSheetHeight(null);
                      setParts((p) => ({ ...p, [part.id]: on }));
                    }}
                    className="h-4 w-4 accent-primary"
                  />
                  {part.label}
                  {!part.off && onDocumentPrinted && (
                    <span className={`text-[10px] font-bold ${savedByPart[part.id] === 'saved'
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : savedByPart[part.id] === 'changed'
                        ? 'text-amber-800 dark:text-amber-300'
                        : 'text-muted-foreground'
                      }`}
                    >
                      {savedByPart[part.id] === 'saved' ? 'Saved' : savedByPart[part.id] === 'changed' ? 'Changed since saved' : 'Not saved'}
                    </span>
                  )}
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <div className="inline-flex items-center rounded-lg border border-border bg-background p-0.5">
                <button
                  type="button"
                  onClick={() => { setPageOrientation('portrait'); setMeasuredSheetHeight(null); }}
                  className={`px-2 py-1 rounded-md text-[10px] font-black transition-colors ${pageOrientation === 'portrait' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  Portrait
                </button>
                <button
                  type="button"
                  onClick={() => { setPageOrientation('landscape'); setMeasuredSheetHeight(null); }}
                  className={`px-2 py-1 rounded-md text-[10px] font-black transition-colors ${pageOrientation === 'landscape' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  Landscape
                </button>
              </div>
              <div className="inline-flex items-center rounded-lg border border-border bg-background overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewZoomMode('custom');
                    setPreviewCustomZoom((z) => Math.max(0.3, Math.round(((previewZoomMode === 'fit' ? fitScale : z) - 0.15) * 100) / 100));
                  }}
                  aria-label="Zoom out preview"
                  className="px-2 py-1 text-xs font-black text-foreground hover:bg-muted"
                >
                  −
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewZoomMode('fit')}
                  className={`px-2 py-1 text-[10px] font-black uppercase tracking-wider border-x border-border ${previewZoomMode === 'fit' ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted'}`}
                  title="Fit A4 page cleanly to screen width"
                >
                  Fit ({Math.round(activePreviewScale * 100)}%)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewZoomMode('custom');
                    setPreviewCustomZoom((z) => Math.min(1.4, Math.round(((previewZoomMode === 'fit' ? fitScale : z) + 0.15) * 100) / 100));
                  }}
                  aria-label="Zoom in preview"
                  className="px-2 py-1 text-xs font-black text-foreground hover:bg-muted"
                >
                  +
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPreviewFullscreen((v) => !v)}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-background hover:bg-muted px-2.5 py-1.5 text-[11px] font-black text-foreground transition-colors"
              >
                {previewFullscreen ? 'Exit Full' : 'Full Screen'}
              </button>
              <button
                type="button"
                onClick={printSet}
                disabled={pickedCount === 0}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-primary hover:bg-primary/90 px-3 py-1.5 text-[11px] font-black text-primary-foreground transition-colors"
              >
                <PrinterIcon className="h-3.5 w-3.5" /> Print {pickedCount > 1 ? `all ${pickedCount}` : ''}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (previewFullscreen) {
                    setPreviewFullscreen(false);
                  } else {
                    setCanvasOpen(false);
                  }
                }}
                aria-label={previewFullscreen ? 'Exit full screen preview' : 'Close live preview'}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1.5 text-[11px] font-black text-rose-700 dark:text-rose-300 transition-colors"
              >
                <XMarkIcon className="h-4 w-4" />
                <span>Close</span>
              </button>
            </div>
          </div>

          {(!hasRegister || !figuresAgree) && (
            <div className="flex flex-wrap items-center gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-2">
              <p className="min-w-[14rem] flex-1 text-xs font-semibold text-amber-900 dark:text-amber-200">
                {!hasRegister
                  ? 'No learners are entered for this section and term, so SBS and CS are left out.'
                  : `These do not match: the learner list has ${registerCount} learners and ${fmtNaira(registerAmount, currency)}, the settlement has ${calc.grand.count} and ${fmtNaira(calc.grand.amountPaid, currency)}.`}
              </p>
              {hasRegister && registerCount === calc.grand.count && listFeeUneven ? null : hasRegister ? (
                <button
                  type="button"
                  onClick={syncAllTermsFromRegisters}
                  className="min-h-10 sm:min-h-8 rounded-lg border border-amber-600/40 bg-card px-3 text-[11px] font-black text-amber-900 dark:text-amber-200 hover:bg-amber-500/15"
                >
                  Use the learner list
                </button>
              ) : onBackToSbs && (
                <button
                  type="button"
                  onClick={onBackToSbs}
                  className="min-h-10 sm:min-h-8 rounded-lg border border-amber-600/40 bg-card px-3 text-[11px] font-black text-amber-900 dark:text-amber-200 hover:bg-amber-500/15"
                >
                  Add learners
                </button>
              )}
            </div>
          )}

          <div
            ref={previewWrapRef}
            className={`w-full overflow-auto bg-slate-200/90 dark:bg-slate-950/80 p-2.5 sm:p-4 ${previewFullscreen ? 'flex-1 rounded-b-xl' : 'max-h-[75vh]'}`}
          >
            <div
              className="mx-auto relative"
              style={{
                width: `${scaledW}px`,
                height: `${scaledH}px`,
              }}
            >
              <iframe
                ref={iframeRef}
                srcDoc={liveCanvasHtml}
                title="Preview of the ticked documents"
                scrolling="no"
                onLoad={(e) => {
                  try {
                    const h = (e.target as HTMLIFrameElement).contentDocument?.body?.scrollHeight;
                    if (h && h > 200) setMeasuredSheetHeight(h + 24);
                  } catch { /* ignore */ }
                }}
                style={{
                  width: `${SHEET_PX_W}px`,
                  height: `${SHEET_PX_H}px`,
                  transform: `scale(${activePreviewScale})`,
                  transformOrigin: 'top left',
                  border: 'none',
                  background: 'transparent',
                }}
              />
            </div>
          </div>
        </div>
        );
        if (previewFullscreen && typeof document !== 'undefined') {
          return createPortal(previewNode, document.body);
        }
        return previewNode;
      })()}
    </div>
  );
}
