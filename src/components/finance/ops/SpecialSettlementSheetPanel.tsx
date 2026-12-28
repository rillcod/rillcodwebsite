'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { financeStore, flushFinanceWorkspace } from '@/lib/finance/workspace-sync';
import { PrinterIcon, XMarkIcon, ArrowPathIcon, PlusIcon, TrashIcon, ArrowDownTrayIcon } from '@/lib/icons';
import { printHtml } from '@/lib/print/print-document';
import { chip, PaperSteps, QUIET, SECTION_NAMES } from './term-papers-ui';
import { ScaledIframePreview } from './ScaledIframePreview';
import { joinPrintableDocuments } from '@/lib/billing/join-documents';
import { documentSetPages, readTermBuckets, setDocumentsToSave, type SetSaveItem, type SetSource, readLayout, schoolSplit, writeLayout, type PaperLayout } from '@/lib/billing/document-set';
import { onePaymentHtml, onePaymentTables, receivedFor, type SplitLine } from '@/lib/billing/one-payment';
import type { River } from '@/lib/finance/school-river';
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

/** What was picked for each school, so a refresh from the database never resets it. */
type Pick = { section: SettlementSection; terms: SettlementTermKey[]; year: number; others: Record<number, SettlementTermKey[]>; allSections: boolean; apart?: boolean };
const lastPick = new Map<string, Pick>();

const TERM_KEYS = ['1', '2', '3'] as const;
const SHORT: Record<SettlementSection, string> = { primary: 'Pri', junior_secondary: 'JSS', senior_secondary: 'SSS', secondary: 'Sec' };

/** The four papers, by the name a person would use, with the short code printed on the paper. */
const PAPERS = [
  { id: 'statement', name: 'Account statement', code: 'SBS', what: 'Who paid, the total, and the account to pay into' },
  { id: 'schedule', name: 'Learner list', code: 'CS', what: 'Names, classes, receipt numbers and dates' },
  { id: 'account', name: 'Settlement', code: 'Doc 1', what: 'Rillcod’s part and the school’s part' },
  { id: 'admin', name: 'School share', code: 'Doc 2', what: 'How the school’s part is divided between its offices' },
] as const;

const termSlot = (t: SettlementTermKey) => `t${t}` as 't1' | 't2' | 't3';

interface SpecialSettlementSheetPanelProps {
  schoolId: string;
  schoolName: string;
  academicYear: string;
  termNumber: string;
  currency?: string;
  defaultRillcodPct?: string;
  defaultFlatRate?: string;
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
  /** Back to step 1, on the first term picked here. */
  onEditList?: (term: SettlementTermKey) => void;
  onChangeYear?: (year: string) => void;
  /** Open on this section and these terms, e.g. what an import has just saved. */
  openOn?: { section: SettlementSection; terms: SettlementTermKey[]; others?: Record<number, SettlementTermKey[]>; allSections?: boolean } | null;
  /** The terms were already picked before coming here, so the choice starts folded. */
  choiceFolded?: boolean;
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

/** What Junior and Senior take over from the Secondary sheet: how the money is shared and who signs, never its learners. */
const SPLIT_KEYS = ['enableDeduction', 'deductionLabel', 'facilitiesPerPupil', 'sssFacilitiesPerPupil', 'rillcodPct', 'includeSchoolShareDoc', 'schoolShareRecipients', 'preparedBy', 'auditedBy', 'approvedBy'] as const;
const asSplit = ({ pct, keep }: { pct: number; keep: number }) => ({ enableDeduction: keep > 0, facilitiesPerPupil: String(keep), sssFacilitiesPerPupil: String(keep), rillcodPct: String(pct) });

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
  onEditList,
  onChangeYear,
  openOn = null,
  choiceFolded = false,
}: SpecialSettlementSheetPanelProps) {
  // Only for the school and session it was opened with; changing either goes back to the usual choice
  const openOnRef = useRef({ target: openOn, place: `${schoolId}|${academicYear}` });
  const startYr = parseInt(academicYear, 10) || new Date().getFullYear();
  const defaultSessionLabel = `${startYr}/${startYr + 1} ACADEMIC SESSION`;
  const isWof = /word\s+of\s+faith/i.test(schoolName || '') || !schoolName;

  const defaultSection: SettlementSection = /secondary|college|high\s+school|jss|sss/i.test(schoolName || '')
    ? 'secondary'
    : 'primary';

  const makeStorageKey = (sec: SettlementSection, year = startYr) =>
    `rillcod_special_settlement_${schoolId || 'default'}_${year}_${sec}`;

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

  /** Terms of other school years to print together with the one being edited. */
  const [others, setOthers] = useState<Record<number, SettlementTermKey[]>>(() => (openOn ? openOn.others : lastPick.get(schoolId)?.others) ?? {});
  /** Junior and Senior each on their own sheet, side by side, in place of one Secondary sheet. */
  const [apart, setApart] = useState(() => !openOn && Boolean(lastPick.get(schoolId)?.apart));
  /** Terms picked for this session that the open section has nobody in. The other sections still show them. */
  const [alsoTerms, setAlsoTerms] = useState<SettlementTermKey[]>([]);
  const [layout, setLayout] = useState<PaperLayout>(() => readLayout(schoolId));
  const [allSections, setAllSections] = useState(() => (openOn ? Boolean(openOn.allSections) : lastPick.get(schoolId)?.allSections ?? false));
  // What the school has already sent for each term, from the same records as Who has paid.
  const [river, setRiver] = useState<{ school: string; data: River | null } | null>(null);
  useEffect(() => {
    if (!schoolId) return;
    const stop = new AbortController();
    fetch(`/api/finance/who-paid?river=${encodeURIComponent(schoolId)}`, { cache: 'no-store', signal: stop.signal })
      .then((r) => (r.ok ? r.json() : null)).then((j) => setRiver({ school: schoolId, data: j?.data?.bends ? j.data : null })).catch(() => {});
    return () => stop.abort();
  }, [schoolId]);
  const [pullingCount, setPullingCount] = useState(false);
  const [canvasOpen, setCanvasOpen] = useState(true);
  const [choiceOpen, setChoiceOpen] = useState(!choiceFolded);
  const [figuresOpen, setFiguresOpen] = useState<boolean | null>(null);
  // Which papers of the term set are shown and printed together.
  const [registerVersion, setRegisterVersion] = useState(0);
  const [parts, setParts] = useState({ statement: true, schedule: true, account: true, admin: true });
  const [exportFormat, setExportFormat] = useState<'pdf' | 'docx' | 'xlsx'>('pdf');
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const [pageOrientation, setPageOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const previewCardRef = useRef<HTMLDivElement | null>(null);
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
      toast.error('Choose a school first.');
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
      toast.success(`Kept. New sheets for ${schoolName || 'this school'} will start with this.`);
    } catch {
      toast.error('Could not save school template.');
    }
  };

  // Discover all academic sessions that have saved SBS registers for this school (1-tap session switcher)
  const savedRegisterYears = useMemo(() => {
    if (!schoolId || typeof window === 'undefined') return [] as Array<{ year: number; terms: SettlementTermKey[] }>;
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
      .map(([year, terms]) => ({ year: Number(year), terms: TERM_KEYS.filter((k) => terms.has(k)) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, startYr, cfg.sourceAudits, registerVersion]);

  const readRegistersForSection = (sec: SettlementSection, year = startYr) => {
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
    const targetYear = String(year);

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

  /**
   * The sheet for one section of one session. Learner counts and fees come from the learner
   * list whenever it has that term; everything else is what was last saved for this sheet,
   * then the school's usual set-up. The terms asked for are kept: nothing here picks more.
   */
  const configFor = (sec: SettlementSection, year: number, wanted: SettlementTermKey[] | null, startAgain = false): SettlementConfig => {
    const read = (key: string): Partial<SettlementConfig> | null => {
      try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
    };
    const own = startAgain ? null : read(makeStorageKey(sec, year));
    // Junior or Senior on its own starts with the offices and split of the Secondary sheet it comes from.
    const parent = isPart(sec) && !startAgain ? read(makeStorageKey('secondary', year)) : null;
    const from = own ? null : parent && SPLIT_KEYS.reduce<Partial<SettlementConfig>>((all, k) => (parent[k] == null ? all : { ...all, [k]: parent[k] }), {});
    const saved = own ?? { ...readSchoolTemplate(), ...from };
    const reg = readRegistersForSection(sec, year);
    const wof = /word\s+of\s+faith/i.test(schoolName || '') || !schoolName;
    const usualFee = defaultFlatRate && parseFloat(defaultFlatRate) > 0 ? defaultFlatRate : WOF_DEFAULTS.grossPerPupil;
    const fromList = (list: TermPupilCounts, typed?: Partial<TermPupilCounts>): TermPupilCounts => {
      const out: TermPupilCounts = { t1: '', t2: '', t3: '' };
      // A number that was counted from a list goes when the list goes; only typed numbers stay on their own.
      for (const k of TERM_KEYS) out[termSlot(k)] = reg.foundTerms.includes(k) ? list[termSlot(k)] : saved.sourceAudits?.[k] ? '' : typed?.[termSlot(k)] ?? '';
      return out;
    };
    const pupils = fromList(reg.pupils, saved.pupils);
    const sssPupils = fromList(reg.sssPupils, saved.sssPupils);
    const hasFigures = (k: SettlementTermKey) => Boolean(pupils[termSlot(k)] || sssPupils[termSlot(k)]);
    const present: SettlementTermKey = termNumber === '2' || termNumber === '3' ? termNumber : '1';
    const asked = wanted ?? (own ? resolveIncludedTerms(own) : reg.foundTerms);
    const kept = TERM_KEYS.filter((k) => asked.includes(k) && hasFigures(k));
    const terms = kept.length ? kept : reg.foundTerms.length ? reg.foundTerms : [present];
    // The one price of the school, the same as Who has paid uses. A sheet with its own split keeps it, and is pointed out.
    const agreed = schoolId ? schoolSplit(schoolId) : null;
    const people = saved.schoolShareRecipients?.length ? saved.schoolShareRecipients : wof ? WOF_DEFAULT_RECIPIENTS : STANDARD_DEFAULT_RECIPIENTS;
    return {
      enableDeduction: wof,
      includeSchoolShareDoc: wof,
      doc2PerTerm: true,
      facilitiesPerPupil: wof ? WOF_DEFAULTS.facilitiesPerPupil : '0',
      sssFacilitiesPerPupil: saved.facilitiesPerPupil ?? (wof ? WOF_DEFAULTS.facilitiesPerPupil : '0'),
      rillcodPct: wof ? WOF_DEFAULTS.rillcodPct : (defaultRillcodPct || '70'),
      preparedBy: wof ? WOF_DEFAULTS.preparedBy : '',
      auditedBy: wof ? WOF_DEFAULTS.auditedBy : '',
      approvedBy: wof ? WOF_DEFAULTS.approvedBy : '',
      ...(agreed && asSplit(agreed)),
      ...saved,
      deductionLabel: saved.deductionLabel || 'LESS FOR SCHOOL FACILITIES',
      section: sec,
      documentTitle: saved.documentTitle || buildOfficialHeading(schoolName, sec),
      sessionLabel: `${year}/${year + 1} ACADEMIC SESSION`,
      includedTerms: terms,
      scopeMode: terms.length === 1 ? 'single_term' : 'full_session',
      activeTerm: terms[0],
      grossPerPupil: reg.inferredGross > 0 ? String(reg.inferredGross) : saved.grossPerPupil ?? usualFee,
      sssGrossPerPupil: reg.inferredSssGross > 0 ? String(reg.inferredSssGross) : saved.sssGrossPerPupil ?? saved.grossPerPupil ?? usualFee,
      termGross: reg.foundTerms.length ? reg.termGross : saved.termGross ?? {},
      pupils,
      sssPupils,
      sourceAudits: reg.audits,
      schoolShareRecipients: people.map((r) => ({ ...r })),
    };
  };

  const openSheet = (sec: SettlementSection, wanted: SettlementTermKey[] | null, startAgain = false) => {
    loadedKeyRef.current = makeStorageKey(sec);
    const next = configFor(sec, startYr, wanted, startAgain);
    setAlsoTerms((wanted ?? []).filter((k) => !next.includedTerms?.includes(k)));
    setCfg(next);
  };

  /** Another section, same terms. */
  const switchSection = (sec: SettlementSection) => openSheet(sec, termsPicked());

  /** Every term picked for this session, also those the open section has nobody in. */
  const termsPicked = () => TERM_KEYS.filter((k) => alsoTerms.includes(k) || resolveIncludedTerms(cfg).includes(k));
  const isPart = (sec: SettlementSection) => sec === 'junior_secondary' || sec === 'senior_secondary';
  const keepApart = (on: boolean) => {
    setApart(on);
    if (!on && isPart(cfg.section)) switchSection('secondary');
    // Open the part that has learners in the terms picked, so no other term is brought in.
    if (on && cfg.section === 'secondary') switchSection((['junior_secondary', 'senior_secondary'] as const).find((sec) => countRows(startYr, termsPicked(), sec) > 0) ?? 'junior_secondary');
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

  // Open the sheet when the school or the session changes, on what was last picked there.
  useEffect(() => {
    if (skipNextStorageLoadRef.current) {
      skipNextStorageLoadRef.current = false;
      return;
    }
    const asked = openOnRef.current.place === `${schoolId}|${academicYear}` ? openOnRef.current.target : null;
    const last = lastPick.get(schoolId);
    const byName: SettlementSection = asked?.section ?? last?.section
      ?? (/secondary|college|high\s+school|jss|sss/i.test(schoolName || '') ? 'secondary' : 'primary');
    // A section with nobody in it is never the one to open on, unless it was picked.
    const other: SettlementSection = byName === 'primary' ? 'secondary' : 'primary';
    const sec = !last && !readRegistersForSection(byName).foundTerms.length && readRegistersForSection(other).foundTerms.length ? other : byName;
    openSheet(sec, asked?.terms ?? (last?.year === startYr ? last.terms : null));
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

  useEffect(() => {
    if (schoolId) lastPick.set(schoolId, { section: cfg.section, terms: termsPicked(), year: startYr, others, allSections, apart });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, startYr, cfg, others, allSections, apart, alsoTerms]);

  // Live auto-sync whenever Manual Entry Add-On or AI Smart Import updates register data
  useEffect(() => {
    if (!schoolId || typeof window === 'undefined') return;
    const handleSheetUpdated = () => {
      setRegisterVersion((v) => v + 1);
      setCfg((prev) => {
        const now = configFor(prev.section, startYr, resolveIncludedTerms(prev));
        const { pupils, sssPupils, grossPerPupil, sssGrossPerPupil, termGross, includedTerms, scopeMode, activeTerm, sourceAudits } = now;
        return { ...prev, pupils, sssPupils, grossPerPupil, sssGrossPerPupil, termGross, includedTerms, scopeMode, activeTerm, sourceAudits };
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

  const startSheetAgain = () => {
    if (!window.confirm(`Start the ${SECTION_NAMES[cfg.section]} sheet for ${startYr}/${startYr + 1} again? The split, names and account numbers go back to this school’s usual ones. The learner list is not touched.`)) return;
    openSheet(cfg.section, resolveIncludedTerms(cfg), true);
    toast.success('Started again from the learner list.');
  };

  /** Edit another session, keeping this one's terms in the set. */
  const openYear = (year: number) => {
    if (year === startYr || !onChangeYear) return;
    openOnRef.current = { target: { section: cfg.section, terms: others[year] ?? [] }, place: `${schoolId}|${year}` };
    if (!others[year]?.length) openOnRef.current.target = null;
    setOthers(({ [year]: _opened, ...rest }) => ({ ...rest, [startYr]: termsPicked() }));
    onChangeYear(String(year));
  };

  const editList = () => onEditList?.(resolveIncludedTerms(cfg)[0]);

  const changeLayout = (patch: Partial<PaperLayout>) => {
    const next = { ...layout, ...patch };
    writeLayout(schoolId, next);
    setLayout(next);
  };

  const toggleOther = (year: number, term: SettlementTermKey) => setOthers((all) => {
    const now = all[year] ?? [];
    const { [year]: _was, ...rest } = all;
    const next = now.includes(term) ? now.filter((k) => k !== term) : TERM_KEYS.filter((k) => now.includes(k) || k === term);
    return next.length ? { ...rest, [year]: next } : rest;
  });

  const pickEveryTerm = () => {
    const mine = savedRegisterYears.find((y) => y.year === startYr)?.terms;
    if (mine?.length) openSheet(cfg.section, mine);
    setOthers(Object.fromEntries(savedRegisterYears.filter((y) => y.year !== startYr).map((y) => [y.year, y.terms])));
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

  const buildSettlementHtml = (
    cfg: SettlementConfig,
    calc: ReturnType<typeof settle>,
    editingRef: string | null | undefined,
    kind: 'account' | 'admin' | 'both',
    autoPrint: boolean,
    embeddedPreview: boolean,
    year: number,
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
    const docRef = editingRef || `${buildSchoolCode(schoolName)}-${String(year).slice(-2)}-${secCode}-${buildTermsRefCode(activeTerms)}`;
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
  const sourceFor = (sheet: SettlementConfig, year: number): SetSource => ({
    schoolId,
    schoolName,
    academicYear: String(year),
    terms: resolveIncludedTerms(sheet),
    section: sheet.section,
    currency,
    preparedBy,
    logoSrc,
    bankAccounts: bankAccounts.map((b) => ({ ...b })),
  });
  const termsKey = calc.activeTerms.join(',');
  const registerBuckets = useMemo(
    () => readTermBuckets({ schoolId, academicYear: String(startYr), terms: termsKey.split(',') as SettlementTermKey[], section: cfg.section }),
    // registerVersion: rebuild when an import or an edit changes the learner list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schoolId, startYr, termsKey, cfg.section, registerVersion],
  );
  /** Every sheet in the set: the open one, plus the other sections and sessions picked. */
  type Sheet = { year: number; open: boolean; cfg: SettlementConfig; calc: ReturnType<typeof settle>; buckets: ReturnType<typeof readTermBuckets> };
  const sheets = useMemo<Sheet[]>(() => {
    const both: SettlementSection[] = ['junior_secondary', 'senior_secondary'];
    const split = apart || isPart(cfg.section);
    const sections: SettlementSection[] = allSections ? ['primary', ...(split ? both : ['secondary' as const])]
      : apart && isPart(cfg.section) ? both : [cfg.section];
    const years = [startYr, ...Object.keys(others).map(Number)].filter((y, i, all) => all.indexOf(y) === i).sort((a, b) => a - b);
    const all = years.flatMap((year) => sections.flatMap((section): Sheet[] => {
      const open = year === startYr && section === cfg.section;
      if (open) return [{ year, open, cfg, calc, buckets: registerBuckets }];
      const wanted = year === startYr ? [...calc.activeTerms, ...alsoTerms] : others[year];
      const terms = readRegistersForSection(section, year).foundTerms.filter((k) => wanted.includes(k));
      if (!terms.length) return [];
      const sheet = configFor(section, year, terms);
      return [{ year, open, cfg: sheet, calc: settle(sheet), buckets: readTermBuckets({ schoolId, academicYear: String(year), terms, section }) }];
    }));
    // An open sheet with nobody in it is not printed beside sheets that have learners.
    const filled = all.filter((x) => x.calc.grand.count > 0);
    return filled.length ? filled : all;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, calc, registerBuckets, others, allSections, apart, alsoTerms, startYr, schoolId, schoolName, registerVersion]);
  const pickName = allSections ? 'All sections' : apart ? 'Junior and Senior, apart' : SECTION_NAMES[cfg.section];
  const hasRegister = sheets.some((x) => x.buckets.length > 0);
  const hasDoc2 = sheets.some((x) => x.cfg.includeSchoolShareDoc !== false);
  const picked = {
    statement: parts.statement && hasRegister,
    schedule: parts.schedule && hasRegister,
    account: parts.account,
    admin: parts.admin && hasDoc2,
  };
  /** The whole set added up, and the different splits used in it. */
  const setTotal = sheets.reduce((a, { calc: { grand: g } }) => ({
    count: a.count + g.count, amountPaid: a.amountPaid + g.amountPaid, facilities: a.facilities + g.facilities,
    rillcod: a.rillcod + g.rillcod, schoolOthers: a.schoolOthers + g.schoolOthers, totalSchoolRetained: a.totalSchoolRetained + g.totalSchoolRetained,
  }), { count: 0, amountPaid: 0, facilities: 0, rillcod: 0, schoolOthers: 0, totalSchoolRetained: 0 });
  const setTerms = new Set(sheets.flatMap((x) => x.calc.activeTerms.map((t) => `${x.year}${t}`))).size;
  const splits = [...sheets.reduce((m, x) => {
    const key = `${x.calc.rPct}|${x.calc.fac}|${x.cfg.includeSchoolShareDoc !== false}`;
    return m.set(key, [...(m.get(key) ?? []), x]);
  }, new Map<string, Sheet[]>()).values()];
  const shareWords = (pct: number, keep: number) => `Rillcod ${pct}%, ${keep > 0 ? `${fmtNaira(keep, currency)} taken out first for each learner` : 'nothing taken out first'}`;
  const splitWords = ({ calc: c }: Sheet) => shareWords(c.rPct, c.fac);
  const agreed = schoolId ? schoolSplit(schoolId) : null;
  const unlike = agreed ? sheets.filter((x) => x.calc.rPct !== agreed.pct || x.calc.fac !== agreed.keep) : [];
  const applySplit = (split: Partial<SettlementConfig>, said: string) => {
    for (const x of sheets) {
      if (x.open) setCfg((prev) => ({ ...prev, ...split }));
      else financeStore.setItem(makeStorageKey(x.cfg.section, x.year), JSON.stringify({ ...x.cfg, ...split }));
    }
    setRegisterVersion((v) => v + 1);
    toast.success(said);
  };
  const applyOneSplit = (from: Sheet) => {
    const { enableDeduction, deductionLabel, facilitiesPerPupil, sssFacilitiesPerPupil, rillcodPct, includeSchoolShareDoc, schoolShareRecipients } = from.cfg;
    applySplit({ enableDeduction, deductionLabel, facilitiesPerPupil, sssFacilitiesPerPupil, rillcodPct, includeSchoolShareDoc, schoolShareRecipients }, `Every sheet now uses this split: ${splitWords(from)}.`);
  };
  // With no learner list the figures are typed by hand, so they start open.
  const figuresShown = figuresOpen ?? !hasRegister;
  const pickedCount = Object.values(picked).filter(Boolean).length;
  const settlementKind = picked.account && picked.admin ? 'both' : picked.account ? 'account' : picked.admin ? 'admin' : null;
  const registerCount = registerBuckets.reduce((s, b) => s + b.rows.length, 0);
  const registerAmount = registerBuckets.reduce((s, b) => s + b.totalAmount, 0);
  const figuresAgree = registerCount === calc.grand.count && registerAmount === calc.grand.amountPaid;

  // Learners who paid different amounts cannot be shown as one fee per pupil.
  const listFeeUneven = registerBuckets.some((b) => new Set(b.rows.map((x) => Number(x.amount) || 0)).size > 1);

  const splitLines = sheets.flatMap((x) => x.calc.activeTerms.map((term): SplitLine => {
    const c = settle({ ...x.cfg, includedTerms: [term], scopeMode: 'single_term', activeTerm: term }), g = c.grand;
    return {
      year: x.year, term, section: SECTION_NAMES[x.cfg.section], count: g.count, amountPaid: g.amountPaid, facilities: g.facilities, balance: g.balance,
      rillcod: g.rillcod, offices: g.schoolOthers, pct: c.rPct, keep: c.fac, shares: c.recipients.map((r) => ({ role: r.role, account: r.accountNumber, amount: r.grandAmt })),
    };
  }));
  /** More than one term or section: they are also added up, so the money can be paid once. */
  const inOne = splitLines.filter((l) => l.count > 0).length > 1;
  const received = receivedFor(river?.school === schoolId ? river.data : null, splitLines);
  const onePayment = {
    schoolName: schoolName || cfg.documentTitle, sections: allSections ? 'All sections' : apart ? SECTION_NAMES.secondary : SECTION_NAMES[cfg.section], lines: splitLines, banks: bankAccounts,
    money: (n: number) => fmtNaira(n, currency), received, offices: hasDoc2,
  };
  /** The same record as tables, first in the PDF, Word and Excel downloads. */
  const onePaymentPages = (): PdfTableSection[] => (inOne ? onePaymentTables(onePayment) : []).map((t) => ({
    ...t, signatories: [{ role: 'Prepared by', name: cfg.preparedBy }, { role: 'Audited by', name: cfg.auditedBy }, { role: 'Approved by', name: cfg.approvedBy }],
  }));
  const onePaymentPaper = (alone = false) => {
    const after = [picked.statement && 'account statement', picked.schedule && 'learner list', picked.account && 'settlement', picked.admin && 'school share'].filter(Boolean).join(', ');
    return onePaymentHtml({
      ...onePayment, offices: hasDoc2 && (alone || picked.admin), next: alone ? '' : `The pages after this: ${after}, for each section and session.`,
      signed: { prepared: cfg.preparedBy, audited: cfg.auditedBy, approved: cfg.approvedBy },
    });
  };

  /** Prints only the first record: one amount for all the terms, with every part of it. */
  const printOnePayment = () => printHtml(onePaymentPaper(true), { features: 'width=1100,height=780' });

  const buildSet = (embeddedPreview: boolean) => {
    const papers = sheets.flatMap((x) => {
      const doc2 = x.cfg.includeSchoolShareDoc !== false;
      const kind = settlementKind === 'both' && !doc2 ? 'account' : settlementKind === 'admin' && !doc2 ? null : settlementKind;
      return documentSetPages(
        sourceFor(x.cfg, x.year),
        x.buckets,
        picked,
        kind ? buildSettlementHtml(x.cfg, x.calc, x.open ? editingRef : null, kind, false, embeddedPreview, x.year).html : null,
      );
    });
    const pages = inOne && settlementKind ? [onePaymentPaper(), ...papers] : papers;
    const title = `${schoolName || cfg.documentTitle} · ${sheets.length > 1 ? 'Term documents' : buildTermsSummary(calc.activeTerms)}`;
    return pages.length === 1 ? pages[0] : joinPrintableDocuments(title, pages);
  };

  // One settlement for each term, always with both pages: printing one page must not
  // replace the saved pair with it.
  const settlementPapers = useMemo(
    () => sheets.flatMap((x) => x.calc.activeTerms.map((term) => {
      const one: SettlementConfig = { ...x.cfg, includedTerms: [term], scopeMode: 'single_term', activeTerm: term };
      const figures = settle(one);
      const ref = sheets.length === 1 && calc.activeTerms.length === 1 ? editingRef : null;
      const built = buildSettlementHtml(one, figures, ref, one.includeSchoolShareDoc !== false ? 'both' : 'account', false, false, x.year);
      return {
        term,
        year: x.year,
        ref: built.docRef,
        title: built.titleLabel,
        html: built.html,
        amount: figures.grand.rillcod,
        studentCount: figures.grand.count,
        config: one,
      };
    })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheets, editingRef, schoolName, bankAccounts, currency, startYr, pageOrientation],
  );
  const registerPapers = useMemo(
    () => sheets.flatMap((x) => setDocumentsToSave(sourceFor(x.cfg, x.year), x.buckets, { statement: true, schedule: true })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheets, bankAccounts, currency, schoolName, preparedBy, logoSrc],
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
          ownTerm: settlementPapers.length > 1 ? { academicYear: String(paper.year), termNumber: paper.term } : undefined,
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

  const countRows = (year: number, terms: SettlementTermKey[], section: SettlementSection | 'all') =>
    readTermBuckets({ schoolId, academicYear: String(year), terms, section }).reduce((n, b) => n + b.rows.length, 0);
  const countPaid = (section: SettlementSection) => [[startYr, calc.activeTerms] as const, ...Object.entries(others).map(([y, terms]) => [Number(y), terms] as const)]
    .reduce((n, [year, terms]) => n + countRows(year, [...terms], section), 0);

  const fileSlug = `${(cfg.documentTitle || 'settlement').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}-${startYr}`;

  const buildStructuredTables = ({ cfg, calc }: Sheet) => {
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
    const books = sheets.flatMap((x): XlsxSheetSpec[] => {
    const { cfg, calc } = x;
    const tag = sheets.length > 1 ? `${SHORT[x.cfg.section]} ${x.year} ` : '';
    const { periodHeading, accHead, accBody, adminHead, adminBody, perTermAdminTables, sigs } = buildStructuredTables(x);
    const usePerTermDoc2 = cfg.doc2PerTerm !== false && calc.activeTerms.length > 1;
    const doc2Sheets: XlsxSheetSpec[] = !cfg.includeSchoolShareDoc
      ? []
      : usePerTermDoc2
        ? perTermAdminTables.map((pt) => ({
          name: `${tag}Doc 2 ${pt.tName}`,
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
          name: `${tag}Doc 2`,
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
    return [
      {
        name: `${tag}Doc 1`,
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
    });
    books.unshift(...onePaymentPages().map((t, i): XlsxSheetSpec => ({ name: i ? 'School part' : 'One payment', rows: [[t.title], [t.subtitle ?? ''], ...(t.summaryItems ?? []).map((s) => [s.label, s.value]), [], t.head, ...t.body, [], ...(t.signatories ?? []).map((s) => [s.role, s.name ?? '', 'Sign/Date'])] })));
    downloadXlsxWorkbook(`${fileSlug}.xlsx`, books);
    toast.success(`Downloaded Excel workbook (.xlsx) with ${books.length} sheet${books.length === 1 ? '' : 's'}.`);
  };

  const handleExportDoc = () => {
    const pages = sheets.flatMap((x): PdfTableSection[] => {
    const { cfg, calc } = x;
    const { periodHeading, accHead, accBody, adminHead, adminBody, perTermAdminTables, sigs } = buildStructuredTables(x);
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
    return [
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
    });
    pages.unshift(...onePaymentPages());
    downloadStructuredDocx(`${fileSlug}.docx`, pages, pageOrientation);
    toast.success(`Downloaded genuine Word document (.docx · ${pageOrientation}) with ${pages.length} page${pages.length === 1 ? '' : 's'}.`);
  };

  const handleExportPdf = async () => {
    const pages = sheets.flatMap((x): PdfTableSection[] => {
    const { cfg, calc } = x;
    const { periodHeading, accHead, accBody, adminHead, adminBody, perTermAdminTables, sigs } = buildStructuredTables(x);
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
    return [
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
    });
    pages.unshift(...onePaymentPages());
    await downloadStructuredPdf(`${fileSlug}.pdf`, pages, pageOrientation);
    toast.success(`Downloaded ${pages.length}-page PDF (.pdf · ${pageOrientation}).`);
  };

  const liveCanvasHtml = useMemo(
    () => (pickedCount > 0 ? buildSet(true) : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheets, picked.statement, picked.schedule, picked.account, picked.admin, bankAccounts, currency, startYr, pageOrientation, layout, received],
  );

  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4 shadow-sm">
      <PaperSteps step={2} onGo={onEditList && editList} />

      {/* What to print: any sections, any terms, from any session with a learner list */}
      <details open={choiceOpen} className="rounded-xl border border-border bg-muted/25">
        <summary
          onClick={(e) => { e.preventDefault(); setChoiceOpen((v) => !v); }}
          className="flex min-h-12 cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4"
        >
          <span className="text-sm font-bold text-foreground">Choose terms and sections</span>
          <span className="text-xs text-muted-foreground">
            {pickName}, {setTerms || calc.activeTerms.length} term{(setTerms || calc.activeTerms.length) === 1 ? '' : 's'} {choiceOpen ? '▴' : '▾'}
          </span>
        </summary>
        {choiceOpen && (
        <div className="space-y-4 border-t border-border p-3 sm:p-4">
        <div>
          <p className="mb-2 text-sm font-bold text-foreground">Section</p>
          <div className="flex flex-wrap gap-2">
            {(['primary', 'junior_secondary', 'senior_secondary', 'secondary'] as const).map((sec) => {
              const on = !allSections && (apart ? sec === 'secondary' : cfg.section === sec);
              const paid = countPaid(sec);
              return (
                <button key={sec} type="button" aria-pressed={on} onClick={() => { setAllSections(false); setApart(false); if (sec !== cfg.section) switchSection(sec); }} className={chip(on)}>
                  {SECTION_NAMES[sec]} <span className="font-semibold opacity-80">{paid}</span>
                </button>
              );
            })}
            <button type="button" aria-pressed={allSections} onClick={() => { setApart(isPart(cfg.section) || (!allSections && apart)); setAllSections((v) => !v); }} className={chip(allSections)}>All sections</button>
          </div>
          {(allSections || apart || cfg.section === 'secondary') && countPaid('secondary') > 0 && (
            <label className="mt-2 inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-foreground">
              <input type="checkbox" checked={apart} onChange={(e) => keepApart(e.target.checked)} className="h-5 w-5 accent-primary" /> Keep Junior and Senior apart
            </label>
          )}
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-foreground">Terms</p>
            {savedRegisterYears.reduce((n, y) => n + y.terms.length, 0) > 1 && (
              <button type="button" onClick={pickEveryTerm} className="min-h-11 px-2 text-sm font-bold text-primary">Pick every term</button>
            )}
          </div>
          <div className="space-y-2">
            {[...new Set([startYr, ...savedRegisterYears.map((y) => y.year)])].sort((a, b) => b - a).map((year) => {
              const open = year === startYr;
              const listed = savedRegisterYears.find((y) => y.year === year)?.terms ?? [];
              return (
                <div key={year} className="flex flex-wrap items-center gap-2">
                  <span className="w-24 text-sm font-semibold text-foreground">{year}/{year + 1}</span>
                  {TERM_KEYS.filter((k) => open || listed.includes(k)).map((k) => {
                    const also = open && (allSections || apart) && alsoTerms.includes(k);
                    const on = also || (open ? calc.activeTerms : others[year] ?? []).includes(k);
                    const paid = countRows(year, [k], allSections ? 'all' : apart ? 'secondary' : cfg.section);
                    return (
                      <button key={k} type="button" aria-pressed={on} onClick={() => (also ? setAlsoTerms((all) => all.filter((t) => t !== k)) : open ? toggleTerm(k) : toggleOther(year, k))} className={chip(on)}>
                        {k === '1' ? '1st' : k === '2' ? '2nd' : '3rd'} Term {paid > 0 && <span className="font-semibold opacity-80">{paid}</span>}
                      </button>
                    );
                  })}
                  {!open && onChangeYear && (
                    <button type="button" onClick={() => openYear(year)} className="min-h-11 px-2 text-sm font-bold text-primary">Edit its figures</button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        {sheets.length > 1 && (
          <p className="text-sm text-muted-foreground">
            {sheets.length} sheets will print together. “Change the figures” below is for {SECTION_NAMES[cfg.section]}, {startYr}/{startYr + 1}.
          </p>
        )}
        </div>
        )}
      </details>

      {/* The papers, by plain name, and one button for all of them */}
      <div className="space-y-3 rounded-xl border border-border p-3 sm:p-4">
        <p className="text-sm font-bold text-foreground">Papers to print</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {PAPERS.map((paper) => {
            const off = paper.id === 'admin' ? !hasDoc2 : paper.id === 'account' ? false : !hasRegister;
            const saved = savedByPart[paper.id];
            return (
              <label key={paper.id} className={`flex items-start gap-3 rounded-xl border p-3 ${off ? 'border-dashed border-border opacity-60' : picked[paper.id] ? 'cursor-pointer border-primary bg-primary/5' : 'cursor-pointer border-border'}`}>
                <input
                  type="checkbox"
                  checked={picked[paper.id]}
                  disabled={off}
                  onChange={(e) => { const on = e.target.checked; setParts((p) => ({ ...p, [paper.id]: on })); }}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-primary"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-foreground">{paper.name} <span className="font-semibold text-muted-foreground">({paper.code})</span></span>
                  <span className="block text-xs text-muted-foreground">
                    {off ? (paper.id === 'admin' ? 'Not used on this sheet' : 'Needs a learner list first') : paper.what}
                    {!off && onDocumentPrinted && saved !== 'none' && (saved === 'saved' ? ' · Saved' : ' · Changed since it was saved')}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      {(!hasRegister || !figuresAgree) && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2">
          <p className="min-w-[14rem] flex-1 text-sm font-semibold text-amber-900 dark:text-amber-200">
            {!hasRegister
              ? 'No learners are entered for this section and term yet, so only the settlement can print.'
              : `These do not match: the learner list has ${registerCount} learners and ${fmtNaira(registerAmount, currency)}, the settlement has ${calc.grand.count} and ${fmtNaira(calc.grand.amountPaid, currency)}.`}
          </p>
          {hasRegister && registerCount === calc.grand.count && listFeeUneven ? null : hasRegister ? (
            <button
              type="button"
              onClick={() => openSheet(cfg.section, resolveIncludedTerms(cfg))}
              className="min-h-10 sm:min-h-8 rounded-lg border border-amber-600/40 bg-card px-3 text-[11px] font-black text-amber-900 dark:text-amber-200 hover:bg-amber-500/15"
            >
              Use the learner list
            </button>
          ) : onEditList && (
            <button
              type="button"
              onClick={editList}
              className="min-h-10 sm:min-h-8 rounded-lg border border-amber-600/40 bg-card px-3 text-[11px] font-black text-amber-900 dark:text-amber-200 hover:bg-amber-500/15"
            >
              Add learners
            </button>
          )}
        </div>
      )}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <button type="button" onClick={printSet} disabled={pickedCount === 0} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
            <PrinterIcon className="h-5 w-5" /> {pickedCount > 1 || sheets.length > 1 ? 'Print all as one' : 'Print'}
          </button>
          {onDocumentPrinted && (
            <button type="button" onClick={saveSet} disabled={pickedCount === 0} className={`${QUIET} disabled:opacity-50`}>Save without printing</button>
          )}
          {!canvasOpen && (
            <button type="button" onClick={() => setCanvasOpen(true)} className={QUIET}>Show preview</button>
          )}
          <div className="flex items-center gap-2 sm:ml-auto">
            <select
              aria-label="File type for the settlement"
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value as typeof exportFormat)}
              className="min-h-11 flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm font-semibold text-foreground sm:flex-initial"
            >
              <option value="pdf">Settlement in PDF</option>
              <option value="docx">Settlement in Word</option>
              <option value="xlsx">Settlement in Excel</option>
            </select>
            <button
              type="button"
              onClick={() => {
                if (exportFormat === 'pdf') void handleExportPdf();
                else if (exportFormat === 'docx') handleExportDoc();
                else handleExportXlsx();
              }}
              className={`${QUIET} inline-flex items-center gap-1.5`}
            >
              <ArrowDownTrayIcon className="h-4 w-4" /> Download
            </button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Printing also saves the papers. To keep them all in one PDF, press print and choose “Save as PDF”.</p>
      </div>

      {/* Live Consolidated At-a-Glance Summary Strip */}
      <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10 p-3 space-y-2">
        <p className="text-sm font-bold text-emerald-950 dark:text-emerald-100">
          {sheets.length > 1 ? `The whole document, ${setTerms} term${setTerms === 1 ? '' : 's'}` : `${SECTION_NAMES[cfg.section]}, ${buildTermsSummary(calc.activeTerms)}`}
        </p>
        <div className={`grid grid-cols-2 ${setTotal.facilities > 0 ? 'sm:grid-cols-6' : 'sm:grid-cols-4'} gap-2.5`}>
          <div>
            <p className="text-xs font-semibold text-emerald-900/75 dark:text-emerald-300">
              Payments
            </p>
            <p className="text-lg font-bold text-emerald-950 dark:text-emerald-100 tabular-nums">{setTotal.count}</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-emerald-900/75 dark:text-emerald-300">Total paid</p>
            <p className="text-lg font-bold text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(setTotal.amountPaid, currency)}</p>
          </div>
          {setTotal.facilities > 0 && (
            <div>
              <p className="text-xs font-semibold text-emerald-900/75 dark:text-emerald-300">Facilities</p>
              <p className="text-lg font-bold text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(setTotal.facilities, currency)}</p>
            </div>
          )}
          <div>
            <p className="text-xs font-semibold text-emerald-900/75 dark:text-emerald-300">Rillcod’s part{splits.length > 1 ? '' : ` (${calc.rPct}%)`}</p>
            <p className="text-lg font-bold text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(setTotal.rillcod, currency)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-emerald-900/75 dark:text-emerald-300">School offices{splits.length > 1 ? '' : ` (${calc.sPct}%)`}</p>
            <p className="text-lg font-bold text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(setTotal.schoolOthers, currency)}</p>
          </div>
          {setTotal.facilities > 0 && (
            <div>
              <p className="text-xs font-semibold text-emerald-900/75 dark:text-emerald-300">School in all</p>
              <p className="text-lg font-bold text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(setTotal.totalSchoolRetained, currency)}</p>
            </div>
          )}
        </div>
        {inOne && (
          <div className="flex flex-wrap items-center gap-3 border-t border-emerald-300 pt-3 dark:border-emerald-500/30">
            <p className="min-w-[14rem] flex-1 text-sm text-emerald-950 dark:text-emerald-100">
              {received != null && received >= setTotal.rillcod
                ? <strong>Rillcod’s part is fully paid for these terms.</strong>
                : <>{setTerms > 1 ? 'Pay Rillcod once' : 'Pay Rillcod'}: <strong>{fmtNaira(setTotal.rillcod - (received ?? 0), currency)}</strong>{received ? ` (${fmtNaira(received, currency)} has been received already)` : ''}. When it comes, record it under Who has paid{setTerms > 1 ? ', one time. It pays the oldest term first' : ''}.</>}
            </p>
            <button type="button" onClick={printOnePayment} className={QUIET}>{setTerms > 1 ? 'Print the one-payment record' : 'Print the settlement summary'}</button>
          </div>
        )}
      </div>

      {agreed && unlike.length > 0 && (
        <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-3">
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
            The school’s price says {shareWords(agreed.pct, agreed.keep)}. {unlike.length === 1 ? 'One sheet is different' : `${unlike.length} sheets are different`}, so the totals will not match Who has paid.
          </p>
          <ul className="text-sm text-foreground">
            {unlike.map((x) => <li key={`${x.year}${x.cfg.section}`}><strong>{SECTION_NAMES[x.cfg.section]} {x.year}/{x.year + 1}</strong>: {splitWords(x)}</li>)}
          </ul>
          <button type="button" onClick={() => applySplit(asSplit(agreed), `Every sheet now uses this split: ${shareWords(agreed.pct, agreed.keep)}.`)} className={QUIET}>Use the school’s price on every sheet</button>
          <p className="text-xs text-muted-foreground">Leave it if that is what was agreed then. To change the school’s price, open Who has paid, then Price and sharing.</p>
        </div>
      )}
      {!agreed && splits.length > 1 && (
        <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-3">
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">The money is not shared the same way on every sheet. Pick the right one, or leave them if that is what was agreed.</p>
          {splits.map((group) => (
            <div key={splitWords(group[0]) + String(group[0].cfg.includeSchoolShareDoc)} className="flex flex-wrap items-center gap-2">
              <p className="min-w-[14rem] flex-1 text-sm text-foreground">
                <strong>{splitWords(group[0])}</strong>: {group.map((x) => `${SECTION_NAMES[x.cfg.section]} ${x.year}/${x.year + 1}`).join('; ')}
              </p>
              <button type="button" onClick={() => applyOneSplit(group[0])} className={QUIET}>Use this on every sheet</button>
            </div>
          ))}
        </div>
      )}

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
              <span className="text-sm font-bold text-foreground">What will print</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <div className="inline-flex items-center rounded-lg border border-border bg-background p-0.5">
                <button
                  type="button"
                  onClick={() => { setPageOrientation('portrait'); }}
                  className={`px-2 py-1 rounded-md text-[10px] font-black transition-colors ${pageOrientation === 'portrait' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  Portrait
                </button>
                <button
                  type="button"
                  onClick={() => { setPageOrientation('landscape'); }}
                  className={`px-2 py-1 rounded-md text-[10px] font-black transition-colors ${pageOrientation === 'landscape' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  Landscape
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPreviewFullscreen((v) => !v)}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-background hover:bg-muted px-2.5 py-1.5 text-[11px] font-black text-foreground transition-colors"
              >
                {previewFullscreen ? 'Exit Full' : 'Full Screen'}
              </button>
              {previewFullscreen && (
                <button type="button" onClick={printSet} disabled={pickedCount === 0} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground hover:bg-primary/90">
                  <PrinterIcon className="h-3.5 w-3.5" /> Print
                </button>
              )}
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

          <div className={`w-full bg-slate-200/90 dark:bg-slate-950/80 p-2.5 sm:p-4 ${previewFullscreen ? 'min-h-0 flex-1 overflow-auto rounded-b-xl' : ''}`}>
            <ScaledIframePreview html={liveCanvasHtml} label="Preview of the ticked documents" />
          </div>
        </div>
        );
        if (previewFullscreen && typeof document !== 'undefined') {
          return createPortal(previewNode, document.body);
        }
        return previewNode;
      })()}

      {/* How the statement and the learner list are laid out */}
      <details className="rounded-xl border border-border">
        <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <span className="text-sm font-bold text-foreground">Change how the papers look</span>
          <span className="text-xs text-muted-foreground">Account statement and learner list ▾</span>
        </summary>
        <div className="grid gap-3 border-t border-border p-3 text-sm font-semibold text-foreground sm:grid-cols-2 sm:p-4">
          <label>Totals on the account statement
            <select value={layout.totals} onChange={(e) => changeLayout({ totals: e.target.value as PaperLayout['totals'] })} className={`${QUIET} mt-1 w-full`}>
              <option value="embedded">On the same page as the list</option>
              <option value="separate_page">On a page of their own</option>
              <option value="summary_only">Only the totals, no names</option>
              <option value="none">No totals table</option>
            </select>
          </label>
          <label>Order when there are several terms
            <select value={layout.order} onChange={(e) => changeLayout({ order: e.target.value as PaperLayout['order'] })} className={`${QUIET} mt-1 w-full`}>
              <option value="term_section">By term, then section</option>
              <option value="section_term">By section, then term</option>
            </select>
          </label>
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" checked={layout.pagePerTerm} onChange={(e) => changeLayout({ pagePerTerm: e.target.checked })} className="h-5 w-5 accent-primary" /> Start each term on a new page
          </label>
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" checked={layout.bySection} onChange={(e) => changeLayout({ bySection: e.target.checked })} className="h-5 w-5 accent-primary" /> Keep Primary, JSS and SSS apart
          </label>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" checked={layout.showSplit} onChange={(e) => changeLayout({ showSplit: e.target.checked })} className="h-5 w-5 accent-primary" /> Show each side’s share on the account statement
            </label>
            {layout.showSplit && (
              <label className="flex items-center gap-2">Rillcod’s part %
                <input type="number" min={0} max={100} value={layout.rillcodPct} onChange={(e) => changeLayout({ rillcodPct: e.target.value })} className={`${QUIET} w-24`} />
              </label>
            )}
          </div>
        </div>
      </details>

      {/* Everything that is worked out by the system, kept out of the way until it must change */}
      <details open={figuresShown} className="rounded-xl border border-border">
        <summary
          onClick={(e) => { e.preventDefault(); setFiguresOpen(!figuresShown); }}
          className="flex min-h-12 cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4"
        >
          <span className="text-sm font-bold text-foreground">Change the figures</span>
          <span className="text-xs text-muted-foreground">Fee, learner numbers, split, offices, title and signatures {figuresShown ? '▴' : '▾'}</span>
        </summary>
        {figuresShown && (
          <div className="space-y-4 border-t border-border p-3 sm:p-4">
          {/* Verified Source Register Audit Link Banner */}
          {(() => {
            const linkedEntries = calc.activeTerms
              .map((t) => ({ term: t, audit: cfg.sourceAudits?.[t] }))
              .filter((x): x is { term: SettlementTermKey; audit: SettlementSourceAudit } => Boolean(x.audit && x.audit.receiptedCount > 0));
            if (linkedEntries.length === 0) return null;
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-xs text-foreground">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">From the learner list:</span>
                  {linkedEntries.map(({ term, audit }) => {
                    const pKey = term === '1' ? 't1' : term === '2' ? 't2' : 't3';
                    const entered = (parseInt(cfg.pupils[pKey], 10) || 0) + (calc.isSec ? (parseInt(cfg.sssPupils?.[pKey] || '', 10) || 0) : 0);
                    const matches = entered === audit.receiptedCount;
                    return (
                      <span key={term} className="font-bold text-foreground">
                        Term {term}: <strong>{audit.receiptedCount}</strong> paid
                        {audit.receiptRange ? ` (${audit.receiptRange})` : ''}
                        {audit.paymentPeriod ? ` · ${audit.paymentPeriod}` : ''}
                        {!matches && (
                          <span className="ml-1.5 inline-flex items-center rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 px-1.5 py-0.5 text-[9px] font-black">
                            Typed {entered}, list has {audit.receiptedCount}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })()}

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
                  {sheets.length > 1 && (
                    <button type="button" onClick={() => applySplit({ includeSchoolShareDoc: true, schoolShareRecipients: cfg.schoolShareRecipients.map((r) => ({ ...r })) }, `These offices and shares are now on all ${sheets.length} sheets.`)} className={QUIET}>
                      Use these offices on every sheet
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

          {/* Collapsible Document Title, Options & Signatories */}
          <details className="rounded-xl border border-border bg-muted/20 px-3.5 py-2.5">
            <summary className="flex flex-wrap items-center justify-between gap-2 cursor-pointer list-none select-none">
              <span className="text-xs font-black text-foreground">
                Title, split and signatures
              </span>
              <span className="text-[11px] text-muted-foreground">
                Rillcod {calc.rPct}%, school {calc.sPct}%
                {' · '}
                {cfg.enableDeduction !== false ? 'facilities taken out first' : 'nothing taken out first'}
                {' · '}
                {cfg.includeSchoolShareDoc !== false ? 'with the school share paper' : 'no school share paper'}
              </span>
            </summary>
            <div className="mt-3 pt-3 border-t border-border/70 space-y-3">
              <div className="flex flex-wrap gap-2">
                <button type="button" className={QUIET} onClick={() => {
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
                  toast.success('The standard split is on.');
                }}>Use the standard split</button>
                <button type="button" className={QUIET} onClick={() => {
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
                  toast.success('The Word of Faith split is on.');
                }}>Use the Word of Faith split</button>
                <button type="button" className={QUIET} onClick={saveAsSchoolTemplate}>Keep this as the school’s usual set-up</button>
                <button type="button" className={QUIET} onClick={startSheetAgain}>Start this sheet again</button>
              </div>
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
          </div>
        )}
      </details>
    </div>
  );
}
