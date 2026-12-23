'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { financeStore } from '@/lib/finance/workspace-sync';
import { brandContact } from '@/config/brand';
import {
  CheckCircleIcon,
  EyeIcon,
  PlusIcon,
  PrinterIcon,
  SparklesIcon,
  TrashIcon,
  XMarkIcon,
} from '@/lib/icons';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import {
  buildClassSummaryTableHtml,
  classifyBillingSection,
  collectionGradeRank,
  compareReceiptNumbers,
  extractParentGrade,
  groupBillingRowsByClass,
  matchesClassFilter,
  nextSequentialReceiptNo,
  normalizeCollectionClass,
  smartTitleCaseName,
} from '@/lib/billing/class-grouping';
import { normalizePaymentDate } from '@/lib/finance/parse-payment-upload';
import { downloadXlsxWorkbook, type XlsxSheetSpec } from '@/lib/finance/export-xlsx';
import { downloadStructuredDocx, downloadStructuredPdf } from '@/lib/billing/office-export';
import { ScaledIframePreview } from './ScaledIframePreview';
import type { AiPreloadRow } from './AiFinanceBatchImportModal';

const QUICK_CLASSES = [
  'Nursery 1', 'Nursery 2', 'Nursery 3',
  'Basic 1', 'Basic 2', 'Basic 3', 'Basic 4', 'Basic 5', 'Basic 6',
  'JSS 1', 'JSS 2', 'JSS 3',
  'SS 1', 'SS 2', 'SS 3',
];

export interface SheetBankAccount {
  id?: string;
  label?: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  payment_note?: string | null;
}

interface SystemStudent {
  id: string;
  portal_user_id?: string | null;
  full_name: string;
  grade: string | null;
  section_class: string | null;
  historical_grade?: string | null;
  historical_section?: string | null;
  source?: 'active_portal' | 'old_session_report' | 'inactive_alumni' | 'registration_only';
  is_active?: boolean;
  has_term_report?: boolean;
  existing_receipt_no?: string | null;
  existing_amount?: number | null;
}

export interface ManualSheetEntry {
  uid: string;
  student_id: string | null;
  full_name: string;
  class_label: string;
  amount: number;
  receipt_no: string;
  /** ISO YYYY-MM-DD date when the payment was actually made */
  payment_date?: string;
  on_system: boolean;
}

function todayIsoDate(): string {
  return new Date().toISOString().split('T')[0];
}

function formatPaymentDateShort(iso?: string | null): string {
  if (!iso) return '—';
  const raw = iso.trim();
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00` : raw);
  if (Number.isNaN(d.getTime())) return raw;
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

interface ManualCollectionSheetPanelProps {
  schoolId: string;
  schoolName: string;
  termLabel: string;
  academicYear: string;
  termNumber: string;
  defaultRate: string;
  currency: string;
  preparedBy: string;
  bankAccounts: SheetBankAccount[];
  logoSrc: string;
  selectedGrade?: string;
  showBottomSummary?: boolean;
  onToggleBottomSummary?: (next: boolean) => void;
  /** Recalled entries when editing/reversing a saved manual sheet from the Preserved Document Vault. */
  recalledEntries?: ManualSheetEntry[] | null;
  editingRef?: string | null;
  onSheetPrinted?: (info: { ref: string; amount: number; studentCount: number; html: string; entries: ManualSheetEntry[]; termSummary?: string }) => void;
  /** Mirrors student-linked payment rows into the parent billing panel's shared receipt ledger. */
  onSyncToSharedReceipts?: (entries: ManualSheetEntry[]) => void;
  /** Opens the unified AI Smart Import & Sort modal so there is only one AI upload system. */
  onOpenAiImport?: (preload?: AiPreloadRow[]) => void;
  /** When true (e.g. after saving a multi-term AI import), opens directly into the All Terms Master View. */
  initialAllTermsMode?: boolean;
  /** When true (e.g. immediately after AI Import Save & Open), auto-opens the live SBS Preview. */
  autoPreviewOnMount?: boolean;
  /** Switches the active academic term (1st / 2nd / 3rd Term) in-sync with the parent panel. */
  onChangeTerm?: (nextTerm: '1' | '2' | '3') => void;
  /** Switches the active academic year (e.g. '2025', '2026') in-sync with the parent panel. */
  onChangeYear?: (nextYear: string) => void;
  /** Direct bridge: syncs these exact register counts into Split & Settlement and opens it. */
  onOpenSettlement?: (targetYear?: string) => void;
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Order-insensitive normalized name tokens for smart fuzzy matching ("Okafor Adaeze" <-> "Adaeze Okafor"). */
function nameTokenKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1)
    .sort()
    .join(' ');
}

const GRADE_SECTIONS = [
  { id: 'nursery' as const, label: 'Nursery', classes: ['Creche', 'Nursery 1', 'Nursery 2', 'Nursery 3', 'Reception'] },
  { id: 'primary' as const, label: 'Primary', classes: ['Basic 1', 'Basic 2', 'Basic 3', 'Basic 4', 'Basic 5', 'Basic 6'] },
  { id: 'jss' as const, label: 'JSS', classes: ['JSS 1', 'JSS 2', 'JSS 3'] },
  { id: 'sss' as const, label: 'SSS', classes: ['SSS 1', 'SSS 2', 'SSS 3'] },
];
const STANDARD_GRADE_SET = new Set(GRADE_SECTIONS.flatMap((s) => s.classes.map((c) => c.toLowerCase())));
type GradeSectionId = (typeof GRADE_SECTIONS)[number]['id'];

export function ManualCollectionSheetPanel({
  schoolId,
  schoolName,
  termLabel,
  academicYear,
  termNumber,
  defaultRate,
  currency,
  preparedBy,
  bankAccounts,
  logoSrc,
  selectedGrade = '',
  showBottomSummary,
  onToggleBottomSummary,
  recalledEntries,
  editingRef,
  onSheetPrinted,
  onSyncToSharedReceipts,
  onOpenAiImport,
  initialAllTermsMode = false,
  autoPreviewOnMount = false,
  onChangeTerm,
  onChangeYear,
  onOpenSettlement,
}: ManualCollectionSheetPanelProps) {
  const [localShowBottomSummary, setLocalShowBottomSummary] = useState(true);
  const effectiveShowBottomSummary = showBottomSummary ?? localShowBottomSummary;
  const handleToggleBottomSummary = (next: boolean) => {
    setLocalShowBottomSummary(next);
    onToggleBottomSummary?.(next);
  };
  const [systemStudents, setSystemStudents] = useState<SystemStudent[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [termReportCount, setTermReportCount] = useState(0);

  // Entries (auto-persisted per school + year + term)
  const [entries, setEntries] = useState<ManualSheetEntry[]>([]);

  // Restore full saved rows when user clicks Edit on a saved Manual Sheet in the Preserved Document Vault
  const recalledAppliedRef = useRef<ManualSheetEntry[] | null>(null);
  useEffect(() => {
    if (Array.isArray(recalledEntries) && recalledEntries.length > 0) {
      recalledAppliedRef.current = recalledEntries;
      setEntries(recalledEntries);
    }
  }, [recalledEntries]);
  useEffect(() => {
    if (onSyncToSharedReceipts && entries.length > 0) {
      onSyncToSharedReceipts(entries);
    }
  }, [entries, onSyncToSharedReceipts]);
  const [lastSavedAt, setLastSavedAt] = useState<string>('');
  const [sheetSearch, setSheetSearch] = useState('');
  const [activeClassFilter, setActiveClassFilter] = useState(selectedGrade || '');
  const [sectionScope, setSectionScope] = useState<'all' | 'primary' | 'junior_secondary' | 'senior_secondary' | 'secondary'>('all');
  const [docRole, setDocRole] = useState<'billing_statement' | 'collection_schedule'>('billing_statement');
  const [allTermsMode, setAllTermsMode] = useState<boolean>(Boolean(initialAllTermsMode));
  const [allTermsVersion, setAllTermsVersion] = useState(0);
  const [excludedTermKeys, setExcludedTermKeys] = useState<string[]>([]);
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [segregateByTerm, setSegregateByTerm] = useState<boolean>(true);
  const [segregateByYear, setSegregateByYear] = useState<boolean>(true);
  const [segregateBySection, setSegregateBySection] = useState<boolean>(true);
  const [groupOrder, setGroupOrder] = useState<'term_section' | 'section_term'>('term_section');
  const [prefsReadyKey, setPrefsReadyKey] = useState('');
  const [splitTermsByPage, setSplitTermsByPage] = useState(false);
  const autoAllTermsInitRef = useRef(false);
  const [summaryPlacement, setSummaryPlacement] = useState<'embedded' | 'separate_page' | 'summary_only' | 'none'>('embedded');
  const [exportFormat, setExportFormat] = useState<'pdf' | 'docx' | 'xlsx' | 'whatsapp'>('pdf');
  const [onlyMissingReceipt, setOnlyMissingReceipt] = useState(false);
  const [masterAddBucketKey, setMasterAddBucketKey] = useState<string | null>(null);
  const [masterAddName, setMasterAddName] = useState('');
  const [masterAddClass, setMasterAddClass] = useState('Basic 1');
  const [masterAddAmount, setMasterAddAmount] = useState(defaultRate || '');
  const [masterAddReceipt, setMasterAddReceipt] = useState('');
  const [masterAddDate, setMasterAddDate] = useState(() => todayIsoDate());
  const [showAddTermPicker, setShowAddTermPicker] = useState(false);
  const [newTermYear, setNewTermYear] = useState(academicYear || String(new Date().getFullYear()));
  const [newTermNum, setNewTermNum] = useState<'1' | '2' | '3'>('1');
  const [masterEditingRow, setMasterEditingRow] = useState<{
    year: string;
    term: '1' | '2' | '3';
    uid: string;
    full_name: string;
    class_label: string;
    amount: string;
    receipt_no: string;
    payment_date: string;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onUpdated = (ev: Event) => {
      setAllTermsVersion((v) => v + 1);
      const detail = (ev as CustomEvent<{ openAllTerms?: boolean }>)?.detail;
      if (detail?.openAllTerms) setAllTermsMode(true);
    };
    window.addEventListener('rillcod-manual-sheet-updated', onUpdated);
    return () => window.removeEventListener('rillcod-manual-sheet-updated', onUpdated);
  }, []);
  const [groupByClass, setGroupByClass] = useState(false);
  const [autoIncrementReceipt, setAutoIncrementReceipt] = useState(true);

  // Pricing & Revenue Split
  const [unitPrice, setUnitPrice] = useState(defaultRate || '');
  const [classPrices, setClassPrices] = useState<Record<string, string>>({});
  // Revenue split is OPTIONAL: documents are clean (no percentages) unless you switch it on in "Revenue Split".
  const [showSplit, setShowSplit] = useState(false);
  const [rillcodPct, setRillcodPct] = useState('70');

  // Collapsible drawers
  const [openDrawer, setOpenDrawer] = useState<'none' | 'paste' | 'import' | 'class_fees' | 'options'>('none');
  const [pasteText, setPasteText] = useState('');
  const [batchReceiptStart, setBatchReceiptStart] = useState('');
  const [batchDate, setBatchDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [docRefInput, setDocRefInput] = useState('');
  const [sheetNote, setSheetNote] = useState('');
  const [blankRowCount, setBlankRowCount] = useState<number>(25);

  // Inline PDF Preview (works even when mobile browsers block pop-ups!)
  const [previewDoc, setPreviewDoc] = useState<{ title: string; html: string; mode: 'filled' | 'blank' } | null>(null);
  const autoPreviewFiredRef = useRef(false);
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const previewSectionRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!previewDoc) return;
    setTimeout(() => previewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }, [previewDoc]);
  const [pdfDisplayMode, setPdfDisplayMode] = useState<'detailed' | 'executive' | 'compact'>('detailed');
  const [sortBy, setSortBy] = useState<'class_name' | 'section_class' | 'name_asc' | 'date_desc' | 'date_asc' | 'amount_desc' | 'receipt_asc'>('class_name');

  // Quick-add inputs + keyboard autocomplete
  const [nameInput, setNameInput] = useState('');
  const [matchedStudentId, setMatchedStudentId] = useState<string | null>(null);
  const [classInput, setClassInput] = useState(selectedGrade || '');
  const [customClassMode, setCustomClassMode] = useState(false);
  const [activeGradeSection, setActiveGradeSection] = useState<GradeSectionId>(() => {
    const n = (schoolName || '').toLowerCase();
    if (/secondary|college|high\s+school|jss|sss/.test(n)) return 'jss';
    if (/nursery|kindergarten|creche|montessori/.test(n)) return 'nursery';
    return 'primary';
  });
  const [amountInput, setAmountInput] = useState(defaultRate || '');

  const extraSchoolClasses = useMemo(() => {
    const extras = new Set<string>();
    for (const s of systemStudents) {
      const lbl = normalizeCollectionClass(s.section_class || s.grade || '');
      if (lbl && lbl !== '—' && !STANDARD_GRADE_SET.has(lbl.toLowerCase())) extras.add(lbl);
    }
    for (const e of entries) {
      const lbl = normalizeCollectionClass(e.class_label || '');
      if (lbl && lbl !== '—' && !STANDARD_GRADE_SET.has(lbl.toLowerCase())) extras.add(lbl);
    }
    return Array.from(extras).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [systemStudents, entries]);
  const [receiptInput, setReceiptInput] = useState('');
  const [paymentDateInput, setPaymentDateInput] = useState(() => todayIsoDate());
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);

  const nameRef = useRef<HTMLInputElement | null>(null);
  const receiptRef = useRef<HTMLInputElement | null>(null);
  const comboRef = useRef<HTMLDivElement | null>(null);

  const storageKey = schoolId
    ? `rillcod_manual_collection_sheet_${schoolId}_${academicYear}_T${termNumber}`
    : '';
  const pricingStorageKey = schoolId ? `rillcod_manual_sheet_pricing_${schoolId}` : '';

  const fmtMoney = useCallback(
    (n: number) => `${currency === 'USD' ? '$' : '₦'}${n.toLocaleString('en-NG')}`,
    [currency],
  );

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (comboRef.current && !comboRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Sync Step 2 Class Level filter
  useEffect(() => {
    setActiveClassFilter(selectedGrade || '');
    if (selectedGrade) setClassInput(selectedGrade);
  }, [selectedGrade]);

  const resolveFeeForClass = useCallback(
    (cls: string): number => {
      const parent = extractParentGrade(cls);
      const exact = normalizeCollectionClass(cls);
      const override = classPrices[exact] || classPrices[parent] || '';
      const raw = override || unitPrice || defaultRate || '0';
      return Math.max(0, parseFloat(String(raw).replace(/,/g, '')) || 0);
    },
    [classPrices, unitPrice, defaultRate],
  );

  useEffect(() => {
    if (defaultRate && !unitPrice) {
      setUnitPrice(defaultRate);
      setAmountInput(defaultRate);
    }
  }, [defaultRate, unitPrice]);

  useEffect(() => {
    if (!pricingStorageKey || typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(pricingStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.unitPrice) {
          setUnitPrice(String(parsed.unitPrice));
          setAmountInput(String(parsed.unitPrice));
        }
        if (parsed.rillcodPct != null) setRillcodPct(String(parsed.rillcodPct));
        if (typeof parsed.showSplit === 'boolean') setShowSplit(parsed.showSplit);
        if (parsed.classPrices && typeof parsed.classPrices === 'object') setClassPrices(parsed.classPrices);
      }
    } catch { /* ignore */ }
  }, [pricingStorageKey]);

  const savePricingPrefs = (
    nextPrice: string,
    nextPct: string,
    nextShow: boolean,
    nextClassPrices: Record<string, string> = classPrices,
  ) => {
    if (!pricingStorageKey || typeof window === 'undefined') return;
    try {
      financeStore.setItem(
        pricingStorageKey,
        JSON.stringify({
          unitPrice: nextPrice,
          rillcodPct: nextPct,
          showSplit: nextShow,
          classPrices: nextClassPrices,
        }),
      );
    } catch { /* ignore */ }
  };

  useEffect(() => {
    if (recalledEntries && recalledEntries.length > 0 && recalledAppliedRef.current === recalledEntries) {
      return;
    }
    if (!storageKey || typeof window === 'undefined') {
      setEntries([]);
      setLastSavedAt('');
      return;
    }
    try {
      const raw = localStorage.getItem(storageKey);
      setEntries(raw ? (JSON.parse(raw) as ManualSheetEntry[]) : []);
    } catch {
      setEntries([]);
    }
  }, [storageKey, recalledEntries]);

  // Re-edit safety: when anything else (AI Review save, All Terms edit, Settlement bridge) changes this term's saved
  // register, reload it here so a later edit can never write an old copy back over the new data.
  useEffect(() => {
    if (!storageKey || typeof window === 'undefined') return;
    const resync = () => {
      if (Array.isArray(recalledEntries) && recalledEntries.length > 0) return;
      try {
        const raw = localStorage.getItem(storageKey) || '[]';
        setEntries((prev) => (JSON.stringify(prev) === raw ? prev : (JSON.parse(raw) as ManualSheetEntry[])));
      } catch { /* ignore */ }
    };
    window.addEventListener('rillcod-manual-sheet-updated', resync);
    return () => window.removeEventListener('rillcod-manual-sheet-updated', resync);
  }, [storageKey, recalledEntries]);

  const persistEntries = useCallback(
    (next: ManualSheetEntry[]) => {
      setEntries(next);
      if (storageKey && typeof window !== 'undefined') {
        try {
          financeStore.setItem(storageKey, JSON.stringify(next));
          setLastSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
          window.dispatchEvent(new Event('rillcod-manual-sheet-updated'));
        } catch { /* ignore */ }
      }
    },
    [storageKey],
  );

  const loadSchoolDirectory = useCallback(async () => {
    if (!schoolId) {
      setSystemStudents([]);
      setTermReportCount(0);
      return;
    }
    setLoadingStudents(true);
    try {
      const qs = new URLSearchParams({
        mode: 'collection_directory',
        schoolId,
        academicYear,
        termNumber,
      });
      const res = await fetch(`/api/billing/docs/data?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.data) {
        setSystemStudents((json.data.students ?? []) as SystemStudent[]);
        setTermReportCount(Number(json.data.termReportCount ?? 0));
        const agreedRate = json.data.billingRate?.rate;
        // Only adopt a school's agreed rate as the Rillcod share when it is a genuine percentage (1–100).
        // The split is always visible & editable in the "Revenue Split" control, so nothing is applied silently.
        if (typeof agreedRate === 'number' && agreedRate > 0 && agreedRate <= 100 && typeof window !== 'undefined') {
          const savedRaw = pricingStorageKey ? localStorage.getItem(pricingStorageKey) : null;
          if (!savedRaw) setRillcodPct(String(agreedRate));
        }
      }
    } catch { /* offline-tolerant */ } finally {
      setLoadingStudents(false);
    }
  }, [schoolId, academicYear, termNumber, pricingStorageKey]);

  useEffect(() => {
    void loadSchoolDirectory();
  }, [loadSchoolDirectory]);

  const studentClassLabel = useCallback((s: SystemStudent): string => {
    const idt = resolveReportClassIdentity({
      studentGrade: s.historical_grade || s.grade,
      sectionClass: s.historical_section || s.section_class,
    });
    return normalizeCollectionClass(idt.classLabel || idt.rawSection || '');
  }, []);

  const directoryMatchingActiveClass = useMemo(() => {
    if (!activeClassFilter) return [];
    return systemStudents.filter((s) => matchesClassFilter(studentClassLabel(s), activeClassFilter));
  }, [systemStudents, activeClassFilter, studentClassLabel]);

  // Duplicate receipt detector (highlights any receipt number used more than once!)
  const duplicateReceipts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of entries) {
      const key = e.receipt_no.trim().toLowerCase();
      if (!key) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return new Set(Array.from(counts.entries()).filter(([, c]) => c > 1).map(([k]) => k));
  }, [entries]);

  const missingReceiptCount = useMemo(
    () => entries.filter((e) => !e.receipt_no.trim()).length,
    [entries],
  );

  const unmatchedManualCount = useMemo(
    () => entries.filter((e) => !e.on_system).length,
    [entries],
  );

  // Smart Auto-Match: fuzzy-links manual rows to system records (handles reversed name order!)
  const autoMatchManualRows = () => {
    if (systemStudents.length === 0) {
      toast.info('Select a school first to match against system records.');
      return;
    }
    const byToken = new Map<string, SystemStudent>();
    for (const s of systemStudents) {
      const tk = nameTokenKey(s.full_name);
      if (tk && !byToken.has(tk)) byToken.set(tk, s);
    }
    let matched = 0;
    const updated = entries.map((e) => {
      if (e.on_system) return e;
      const tk = nameTokenKey(e.full_name);
      const hit = byToken.get(tk);
      if (!hit) return e;
      matched++;
      const cls = studentClassLabel(hit);
      return {
        ...e,
        student_id: hit.portal_user_id ?? hit.id,
        full_name: hit.full_name,
        class_label: e.class_label && e.class_label !== '—' ? e.class_label : (cls || '—'),
        receipt_no: e.receipt_no || hit.existing_receipt_no || '',
        on_system: true,
      };
    });
    if (matched === 0) {
      toast.info('No additional manual entries matched the school directory.');
      return;
    }
    persistEntries(updated);
    toast.success(`Linked ${matched} manual student${matched === 1 ? '' : 's'} to system records.`);
  };

  // ── CRUD Actions ──────────────────────────────────────────────────
  const handleAddEntry = (allowDuplicate = false) => {
    const cleanName = nameInput.trim();
    if (!cleanName) {
      toast.error('Enter the student name first.');
      nameRef.current?.focus();
      return;
    }

    const trimmedReceipt = receiptInput.trim();

    // Smart duplicate student check
    if (!allowDuplicate) {
      const existing = entries.find(
        (e) =>
          (matchedStudentId && e.student_id === matchedStudentId) ||
          nameTokenKey(e.full_name) === nameTokenKey(cleanName),
      );
      if (existing) {
        toast.warning(`${existing.full_name} is already on this sheet.`, {
          action: {
            label: 'Update Row',
            onClick: () => {
              const parsedAmt = Math.max(
                0,
                parseFloat((amountInput || '').replace(/,/g, '')) || existing.amount,
              );
              const nextCls = normalizeCollectionClass(classInput) || existing.class_label;
              updateEntry(existing.uid, {
                class_label: nextCls,
                amount: parsedAmt,
                receipt_no: trimmedReceipt || existing.receipt_no,
              });
              setNameInput('');
              setMatchedStudentId(null);
              setReceiptInput(autoIncrementReceipt && trimmedReceipt ? nextSequentialReceiptNo(trimmedReceipt) : '');
              toast.success(`Updated ${existing.full_name}.`);
              nameRef.current?.focus();
            },
          },
        });
        return;
      }
    }

    // Warn on duplicate receipt number (still allows entry if intentional family receipt)
    if (trimmedReceipt) {
      const rcptHolder = entries.find((e) => e.receipt_no.trim().toLowerCase() === trimmedReceipt.toLowerCase());
      if (rcptHolder) {
        toast.info(`Note: Receipt ${trimmedReceipt} is also on ${rcptHolder.full_name} (sibling/shared receipt).`);
      }
    }

    let resolvedId = matchedStudentId;
    let resolvedClass = normalizeCollectionClass(classInput) || normalizeCollectionClass(activeClassFilter);
    if (!resolvedId) {
      const exact = systemStudents.find(
        (s) => nameTokenKey(s.full_name) === nameTokenKey(cleanName),
      );
      if (exact) {
        resolvedId = exact.portal_user_id || exact.id;
        if (!resolvedClass) resolvedClass = studentClassLabel(exact);
      }
    }
    const parsedAmt = Math.max(
      0,
      parseFloat((amountInput || '').replace(/,/g, '')) || resolveFeeForClass(resolvedClass),
    );
    const nextEntry: ManualSheetEntry = {
      uid: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      student_id: resolvedId,
      full_name: cleanName,
      class_label: resolvedClass || '—',
      amount: parsedAmt,
      receipt_no: trimmedReceipt,
      payment_date: paymentDateInput || todayIsoDate(),
      on_system: Boolean(resolvedId),
    };
    persistEntries([...entries, nextEntry]);
    setNameInput('');
    setMatchedStudentId(null);
    setReceiptInput(autoIncrementReceipt && trimmedReceipt ? nextSequentialReceiptNo(trimmedReceipt) : '');
    const nextFee = resolveFeeForClass(resolvedClass);
    if (nextFee > 0) setAmountInput(String(nextFee));
    setShowSuggestions(false);
    setHighlightedIdx(0);
    nameRef.current?.focus();
  };

  const updateEntry = (uid: string, patch: Partial<ManualSheetEntry>) => {
    persistEntries(entries.map((e) => (e.uid === uid ? { ...e, ...patch } : e)));
  };

  const duplicateEntry = (entry: ManualSheetEntry) => {
    const copy: ManualSheetEntry = {
      ...entry,
      uid: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      student_id: null,
      on_system: false,
      receipt_no: autoIncrementReceipt && entry.receipt_no ? nextSequentialReceiptNo(entry.receipt_no) : '',
    };
    const idx = entries.findIndex((e) => e.uid === entry.uid);
    const next = [...entries];
    next.splice(idx + 1, 0, copy);
    persistEntries(next);
    toast.success(`Duplicated row for ${entry.full_name}.`);
  };

  const addBlankRowsToCurrentSheet = (count: number) => {
    const defaultCls = normalizeCollectionClass(classInput || activeClassFilter) || 'Basic 1';
    const defaultAmt = resolveFeeForClass(defaultCls) || Number(unitPrice) || 0;
    const defaultDt = paymentDateInput || todayIsoDate();
    const created: ManualSheetEntry[] = Array.from({ length: count }).map((_, k) => ({
      uid: `blank-${Date.now()}-${k}-${Math.random().toString(36).slice(2, 6)}`,
      student_id: null,
      full_name: '',
      class_label: defaultCls,
      amount: defaultAmt,
      receipt_no: '',
      payment_date: defaultDt,
      on_system: false,
    }));
    persistEntries([...entries, ...created]);
    toast.success(`Added ${count} editable row${count === 1 ? '' : 's'} to this sheet.`);
  };

  const handleAddRowToTermBucket = (year: string, term: '1' | '2' | '3', label: string) => {
    const cleanName = masterAddName.trim();
    if (!cleanName) {
      toast.error('Enter the student name first.');
      return;
    }
    if (!schoolId || typeof window === 'undefined') return;
    const key = `rillcod_manual_collection_sheet_${schoolId}_${year}_T${term}`;
    let existing: ManualSheetEntry[] = [];
    try {
      const raw = localStorage.getItem(key);
      if (raw) existing = JSON.parse(raw) as ManualSheetEntry[];
    } catch { /* ignore */ }
    const normCls = normalizeCollectionClass(masterAddClass) || masterAddClass || '—';
    const amt = Math.max(0, parseFloat((masterAddAmount || '').replace(/,/g, '')) || resolveFeeForClass(normCls));
    const nextRow: ManualSheetEntry = {
      uid: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      student_id: null,
      full_name: smartTitleCaseName(cleanName),
      class_label: normCls,
      amount: amt,
      receipt_no: masterAddReceipt.trim(),
      payment_date: masterAddDate || todayIsoDate(),
      on_system: false,
    };
    const nextList = [...existing, nextRow];
    try {
      financeStore.setItem(key, JSON.stringify(nextList));
      if (year === academicYear && term === termNumber) {
        setEntries(nextList);
      }
      setAllTermsVersion((v) => v + 1);
      window.dispatchEvent(new Event('rillcod-manual-sheet-updated'));
    } catch { /* ignore */ }
    setMasterAddName('');
    setMasterAddReceipt((prev) => (autoIncrementReceipt && prev ? nextSequentialReceiptNo(prev) : ''));
    toast.success(`Added ${nextRow.full_name} to ${label}.`);
  };

  const handleSaveMasterInlineEdit = () => {
    if (!masterEditingRow || !schoolId || typeof window === 'undefined') return;
    const cleanName = masterEditingRow.full_name.trim();
    if (!cleanName) {
      toast.error('Student name cannot be empty.');
      return;
    }
    const { year, term, uid } = masterEditingRow;
    const key = `rillcod_manual_collection_sheet_${schoolId}_${year}_T${term}`;
    try {
      const raw = localStorage.getItem(key);
      const existing: ManualSheetEntry[] = raw ? JSON.parse(raw) : [];
      const normCls = normalizeCollectionClass(masterEditingRow.class_label) || masterEditingRow.class_label || '—';
      const nextAmt = Math.max(0, parseFloat(masterEditingRow.amount.replace(/,/g, '')) || 0);
      const nextList = existing.map((r) =>
        r.uid === uid
          ? {
            ...r,
            full_name: cleanName,
            class_label: normCls,
            amount: nextAmt,
            receipt_no: masterEditingRow.receipt_no.trim(),
            payment_date: masterEditingRow.payment_date || '',
          }
          : r,
      );
      financeStore.setItem(key, JSON.stringify(nextList));
      if (year === academicYear && term === termNumber) setEntries(nextList);
      setAllTermsVersion((v) => v + 1);
      window.dispatchEvent(new Event('rillcod-manual-sheet-updated'));
      setMasterEditingRow(null);
      toast.success(`Updated ${cleanName}.`);
    } catch { /* ignore */ }
  };

  const handleClearAllSavedRegisters = () => {
    if (!schoolId || typeof window === 'undefined') return;
    if (!window.confirm('Clear ALL saved payment registers and settlement figures for this school, on every device?\n\nYou can bring them back from "Saved records & history".')) return;
    try {
      const toRemove: string[] = [];
      const p1 = `rillcod_manual_collection_sheet_${schoolId}_`;
      const p2 = `rillcod_manual_sheet_v1_${schoolId}_`;
      const p3 = `rillcod_special_settlement_${schoolId}_`;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (k.startsWith(p1) || k.startsWith(p2) || k.startsWith(p3)) {
          toRemove.push(k);
        }
      }
      toRemove.forEach((k) => financeStore.removeItem(k));
    } catch { /* ignore */ }
    setEntries([]);
    setExcludedTermKeys([]);
    setPreviewDoc(null);
    setAllTermsVersion((v) => v + 1);
    window.dispatchEvent(new Event('rillcod-manual-sheet-updated'));
    toast.success('All registers and settlement figures cleared. Bring them back any time from Saved records & history.');
  };

  const handleRemoveRowFromTermBucket = (year: string, term: '1' | '2' | '3', rowUid: string, studentName: string) => {
    if (!schoolId || typeof window === 'undefined') return;
    const key = `rillcod_manual_collection_sheet_${schoolId}_${year}_T${term}`;
    try {
      const raw = localStorage.getItem(key);
      const existing: ManualSheetEntry[] = raw ? JSON.parse(raw) : [];
      const nextList = existing.filter((r) => r.uid !== rowUid);
      financeStore.setItem(key, JSON.stringify(nextList));
      if (year === academicYear && term === termNumber) setEntries(nextList);
      setAllTermsVersion((v) => v + 1);
      window.dispatchEvent(new Event('rillcod-manual-sheet-updated'));
      toast(`Removed ${studentName}`, {
        action: {
          label: 'Undo',
          onClick: () => {
            try {
              financeStore.setItem(key, JSON.stringify(existing));
              if (year === academicYear && term === termNumber) setEntries(existing);
              setAllTermsVersion((v) => v + 1);
              window.dispatchEvent(new Event('rillcod-manual-sheet-updated'));
            } catch { /* ignore */ }
          },
        },
      });
    } catch { /* ignore */ }
  };

  const removeEntry = (entry: ManualSheetEntry) => {
    const snapshot = [...entries];
    persistEntries(entries.filter((e) => e.uid !== entry.uid));
    toast(`Removed ${entry.full_name}`, {
      action: { label: 'Undo', onClick: () => persistEntries(snapshot) },
    });
  };

  const applyUnitPriceToVisible = () => {
    const rateNum = Math.max(0, parseFloat(unitPrice.replace(/,/g, '')) || 0);
    if (rateNum <= 0 && Object.values(classPrices).every((v) => !v)) {
      toast.error('Enter a valid fee per student first.');
      return;
    }
    setAmountInput(String(resolveFeeForClass(classInput || activeClassFilter)));
    if (entries.length > 0) {
      persistEntries(
        entries.map((e) => {
          if (activeClassFilter && !matchesClassFilter(e.class_label, activeClassFilter)) return e;
          return { ...e, amount: resolveFeeForClass(e.class_label) || rateNum };
        }),
      );
      toast.success('Updated student amounts.');
    }
  };

  const sortEntriesByClass = () => {
    const sorted = [...entries]
      .map((e) => ({ ...e, class_label: normalizeCollectionClass(e.class_label) || e.class_label || '—' }))
      .sort((a, b) => {
        const ra = collectionGradeRank(a.class_label);
        const rb = collectionGradeRank(b.class_label);
        if (ra !== rb) return ra - rb;
        const clsCmp = a.class_label.localeCompare(b.class_label);
        if (clsCmp !== 0) return clsCmp;
        return a.full_name.localeCompare(b.full_name);
      });
    persistEntries(sorted);
    toast.success('Sorted in school class order.');
  };

  const importFromDirectory = (mode: 'term_reports' | 'all_school' | 'active_class') => {
    const pool =
      mode === 'active_class'
        ? directoryMatchingActiveClass
        : mode === 'term_reports'
          ? systemStudents.filter(
            (s) => s.has_term_report && (!activeClassFilter || matchesClassFilter(studentClassLabel(s), activeClassFilter)),
          )
          : systemStudents;
    if (pool.length === 0) {
      toast.info('No matching students found to import.');
      return;
    }
    const existingKeys = new Set(entries.map((e) => nameTokenKey(e.full_name)));
    const existingIds = new Set(entries.map((e) => e.student_id).filter(Boolean) as string[]);
    const additions: ManualSheetEntry[] = [];
    for (const s of pool) {
      const canonicalId = s.portal_user_id || s.id;
      if (existingIds.has(canonicalId) || existingKeys.has(nameTokenKey(s.full_name))) continue;
      const cls = studentClassLabel(s) || normalizeCollectionClass(activeClassFilter) || '—';
      additions.push({
        uid: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${additions.length}`,
        student_id: s.portal_user_id ?? s.id,
        full_name: s.full_name,
        class_label: cls,
        amount: s.existing_amount && s.existing_amount > 0 ? s.existing_amount : resolveFeeForClass(cls),
        receipt_no: s.existing_receipt_no || '',
        on_system: true,
      });
    }
    if (additions.length === 0) {
      toast.info('All matching students are already on your sheet.');
      return;
    }
    persistEntries([...entries, ...additions]);
    setOpenDrawer('none');
    toast.success(`Imported ${additions.length} student${additions.length === 1 ? '' : 's'}.`);
  };

  const handleBulkPaste = () => {
    const lines = pasteText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) {
      toast.error('Paste at least one student line first.');
      return;
    }
    const fallbackAmt = Math.max(0, parseFloat((unitPrice || amountInput).replace(/,/g, '')) || parseFloat(defaultRate) || 0);
    const created: ManualSheetEntry[] = [];
    for (const line of lines) {
      const parts = line.split(/[\t|,]+/).map((p) => p.trim()).filter(Boolean);
      const rawName = (parts[0] || '').replace(/^\d+[\.\)\-]\s*/, '').trim();
      if (!rawName) continue;
      let rawClass = parts[1] || '';
      let rawAmount = fallbackAmt;
      let rawReceipt = '';
      if (parts.length === 2 && /^\d+(?:[.,]\d+)?$/.test(parts[1].replace(/,/g, ''))) {
        rawAmount = parseFloat(parts[1].replace(/,/g, '')) || fallbackAmt;
        rawClass = classInput.trim();
      } else if (parts.length === 3) {
        const p2Num = parseFloat(parts[2].replace(/[,₦$]/g, ''));
        if (!Number.isNaN(p2Num) && /^\d/.test(parts[2].replace(/[₦$]/g, ''))) rawAmount = p2Num;
        else rawReceipt = parts[2];
      } else if (parts.length >= 4) {
        const p2Num = parseFloat(parts[2].replace(/[,₦$]/g, ''));
        if (!Number.isNaN(p2Num)) rawAmount = p2Num;
        rawReceipt = parts[3];
      }
      const sysHit = systemStudents.find((s) => nameTokenKey(s.full_name) === nameTokenKey(rawName));
      const normalizedCls = normalizeCollectionClass(rawClass || (sysHit ? studentClassLabel(sysHit) : '') || classInput || activeClassFilter) || '—';
      created.push({
        uid: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${created.length}`,
        student_id: sysHit?.portal_user_id ?? sysHit?.id ?? null,
        full_name: sysHit?.full_name ?? rawName,
        class_label: normalizedCls,
        amount: rawAmount > 0 ? rawAmount : (resolveFeeForClass(normalizedCls) || fallbackAmt),
        receipt_no: rawReceipt,
        on_system: Boolean(sysHit),
      });
    }
    if (created.length === 0) {
      toast.error('Could not read any rows from that paste.');
      return;
    }
    persistEntries([...entries, ...created]);
    setPasteText('');
    setOpenDrawer('none');
    toast.success(`Added ${created.length} student${created.length === 1 ? '' : 's'}.`);
  };

  // ── Autocomplete & Filtering ──────────────────────────────────────
  const addedStudentIds = useMemo(
    () => new Set(entries.map((e) => e.student_id).filter(Boolean) as string[]),
    [entries],
  );
  const activeGradeScope = activeClassFilter || classInput.trim();

  const suggestions = useMemo(() => {
    const q = nameInput.trim().toLowerCase();
    if (q.length < 2) return [];
    const hits = systemStudents.filter((s) => {
      if (addedStudentIds.has(s.id) || (s.portal_user_id && addedStudentIds.has(s.portal_user_id))) return false;
      const cls = studentClassLabel(s);
      return (
        s.full_name.toLowerCase().includes(q) ||
        cls.toLowerCase().includes(q) ||
        (s.grade || '').toLowerCase().includes(q)
      );
    });
    if (activeGradeScope) {
      hits.sort((a, b) => {
        const aMatch = matchesClassFilter(studentClassLabel(a), activeGradeScope) ? 0 : 1;
        const bMatch = matchesClassFilter(studentClassLabel(b), activeGradeScope) ? 0 : 1;
        return aMatch !== bMatch ? aMatch - bMatch : a.full_name.localeCompare(b.full_name);
      });
    }
    return hits.slice(0, 6);
  }, [nameInput, systemStudents, addedStudentIds, activeGradeScope, studentClassLabel]);

  const selectSuggestion = (s: SystemStudent) => {
    const resolvedCls = studentClassLabel(s);
    setNameInput(s.full_name);
    setMatchedStudentId(s.portal_user_id || s.id);
    if (resolvedCls) {
      setClassInput(resolvedCls);
      const classFee = resolveFeeForClass(resolvedCls);
      if (s.existing_amount && s.existing_amount > 0) setAmountInput(String(s.existing_amount));
      else if (classFee > 0) setAmountInput(String(classFee));
    }
    if (s.existing_receipt_no && !receiptInput) setReceiptInput(s.existing_receipt_no);
    setShowSuggestions(false);
    setHighlightedIdx(0);
    // Fluid UX: jump focus straight to Receipt No. so user just types receipt & hits Enter!
    setTimeout(() => receiptRef.current?.focus(), 10);
  };

  const allClassGroups = useMemo(
    () =>
      groupBillingRowsByClass(entries, {
        getClass: (e) => e.class_label,
        getName: (e) => e.full_name,
        getAmount: (e) => Number(e.amount) || 0,
        hasReceipt: (e) => Boolean(e.receipt_no.trim()),
        groupByParentGrade: true,
      }),
    [entries],
  );

  const classifyEntrySection = useCallback(
    (cls: string): 'primary' | 'junior_secondary' | 'senior_secondary' => classifyBillingSection(cls),
    [],
  );

  const sectionScopeLabel = useMemo(() => {
    switch (sectionScope) {
      case 'primary':
        return 'Primary Section';
      case 'junior_secondary':
        return 'Junior Secondary (JSS 1–3)';
      case 'senior_secondary':
        return 'Senior Secondary (SSS 1–3)';
      case 'secondary':
        return 'Secondary Section (JSS & SSS)';
      default:
        return '';
    }
  }, [sectionScope]);

  const termCountsSummary = useMemo(() => {
    void allTermsVersion;
    const out: Record<'1' | '2' | '3', { count: number; total: number; resolvedYear: string }> = {
      '1': { count: 0, total: 0, resolvedYear: academicYear },
      '2': { count: 0, total: 0, resolvedYear: academicYear },
      '3': { count: 0, total: 0, resolvedYear: academicYear },
    };
    if (!schoolId || typeof window === 'undefined') return out;
    const prefix = `rillcod_manual_collection_sheet_${schoolId}_`;

    // Discover latest saved batch per term across ALL academic years for this school
    const latestByTerm: Record<'1' | '2' | '3', { year: string; count: number; total: number } | null> = {
      '1': null,
      '2': null,
      '3': null,
    };
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(prefix)) continue;
        const m = k.slice(prefix.length).match(/^(\d{4})_T([123])$/);
        if (!m) continue;
        const yr = m[1];
        const tm = m[2] as '1' | '2' | '3';
        try {
          const raw = localStorage.getItem(k);
          const parsed = raw ? (JSON.parse(raw) as ManualSheetEntry[]) : [];
          if (!Array.isArray(parsed) || parsed.length === 0) continue;
          const prev = latestByTerm[tm];
          if (!prev || yr > prev.year) {
            latestByTerm[tm] = {
              year: yr,
              count: parsed.length,
              total: parsed.reduce((s, r) => s + (Number(r.amount) || 0), 0),
            };
          }
        } catch { /* ignore */ }
      }
    } catch { /* ignore */ }

    (['1', '2', '3'] as const).forEach((t) => {
      if (t === termNumber && entries.length > 0) {
        out[t] = {
          count: entries.length,
          total: entries.reduce((s, r) => s + (Number(r.amount) || 0), 0),
          resolvedYear: academicYear,
        };
        return;
      }
      try {
        const raw = localStorage.getItem(`${prefix}${academicYear}_T${t}`);
        const parsed = raw ? (JSON.parse(raw) as ManualSheetEntry[]) : [];
        if (Array.isArray(parsed) && parsed.length > 0) {
          out[t] = {
            count: parsed.length,
            total: parsed.reduce((s, r) => s + (Number(r.amount) || 0), 0),
            resolvedYear: academicYear,
          };
          return;
        }
      } catch { /* ignore */ }
      // Intelligent fallback: if current year has 0 for Term t, surface the saved Term t from its actual session
      const fallback = latestByTerm[t];
      if (fallback) {
        out[t] = { count: fallback.count, total: fallback.total, resolvedYear: fallback.year };
      }
    });
    return out;
  }, [schoolId, academicYear, termNumber, entries, allTermsVersion]);

  const sortPaymentRows = useCallback(
    (
      rows: ManualSheetEntry[],
      mode: 'class_name' | 'section_class' | 'name_asc' | 'date_desc' | 'date_asc' | 'amount_desc' | 'receipt_asc' = sortBy,
    ): ManualSheetEntry[] => {
      const sectionOrder: Record<'primary' | 'junior_secondary' | 'senior_secondary', number> = {
        primary: 0,
        junior_secondary: 1,
        senior_secondary: 2,
      };
      const copy = [...rows];
      copy.sort((a, b) => {
        if (mode === 'name_asc') return a.full_name.localeCompare(b.full_name, undefined, { sensitivity: 'base' });
        if (mode === 'date_desc' || mode === 'date_asc') {
          const da = (a.payment_date || '').trim();
          const db = (b.payment_date || '').trim();
          if (da && !db) return -1;
          if (!da && db) return 1;
          if (da !== db) return mode === 'date_desc' ? db.localeCompare(da) : da.localeCompare(db);
          return a.full_name.localeCompare(b.full_name, undefined, { sensitivity: 'base' });
        }
        if (mode === 'amount_desc') {
          const diff = (Number(b.amount) || 0) - (Number(a.amount) || 0);
          return diff !== 0 ? diff : a.full_name.localeCompare(b.full_name, undefined, { sensitivity: 'base' });
        }
        if (mode === 'receipt_asc') {
          const rc = compareReceiptNumbers(a.receipt_no, b.receipt_no);
          return rc !== 0 ? rc : a.full_name.localeCompare(b.full_name, undefined, { sensitivity: 'base' });
        }
        if (mode === 'section_class') {
          const sa = sectionOrder[classifyBillingSection(a.class_label)];
          const sb = sectionOrder[classifyBillingSection(b.class_label)];
          if (sa !== sb) return sa - sb;
        }
        // Default: class_name (Nursery -> Basic -> JSS -> SS, then exact class arm, then A-Z)
        const rankDiff = collectionGradeRank(a.class_label) - collectionGradeRank(b.class_label);
        if (rankDiff !== 0) return rankDiff;
        const clsDiff = normalizeCollectionClass(a.class_label).localeCompare(
          normalizeCollectionClass(b.class_label),
          undefined,
          { numeric: true, sensitivity: 'base' },
        );
        if (clsDiff !== 0) return clsDiff;
        return a.full_name.localeCompare(b.full_name, undefined, { sensitivity: 'base' });
      });
      return copy;
    },
    [sortBy],
  );

  const handleSmartCleanSheet = () => {
    if (entries.length === 0) return;
    const snapshot = [...entries];
    const byToken = new Map<string, SystemStudent>();
    for (const s of systemStudents) {
      const tk = nameTokenKey(s.full_name);
      if (tk && !byToken.has(tk)) byToken.set(tk, s);
    }

    const seenKeys = new Set<string>();
    const cleaned: ManualSheetEntry[] = [];
    let fixedCount = 0;
    let removedDups = 0;
    let linkedCount = 0;

    for (const e of entries) {
      const cleanName = smartTitleCaseName(e.full_name) || e.full_name.trim();
      const rawClass = normalizeCollectionClass(e.class_label);
      const cleanRcpt = (e.receipt_no || '').trim();
      const cleanDate = normalizePaymentDate(e.payment_date || '') || e.payment_date || '';

      let studentId = e.student_id;
      let onSystem = e.on_system;
      let finalName = cleanName;
      let finalClass = rawClass || e.class_label || '—';
      let finalRcpt = cleanRcpt;

      if (!onSystem && systemStudents.length > 0) {
        const hit = byToken.get(nameTokenKey(cleanName));
        if (hit) {
          studentId = hit.portal_user_id ?? hit.id;
          finalName = hit.full_name;
          if (!rawClass) finalClass = studentClassLabel(hit) || '—';
          if (!finalRcpt && hit.existing_receipt_no) finalRcpt = hit.existing_receipt_no;
          onSystem = true;
          linkedCount++;
        }
      }

      const dupKey = finalRcpt
        ? `${nameTokenKey(finalName)}|${finalRcpt.toLowerCase()}`
        : `${nameTokenKey(finalName)}|${finalClass.toLowerCase()}|${Number(e.amount) || 0}`;
      if (seenKeys.has(dupKey)) {
        removedDups++;
        continue;
      }
      seenKeys.add(dupKey);

      if (
        finalName !== e.full_name ||
        finalClass !== e.class_label ||
        finalRcpt !== e.receipt_no ||
        cleanDate !== (e.payment_date || '')
      ) {
        fixedCount++;
      }

      cleaned.push({
        ...e,
        student_id: studentId,
        full_name: finalName,
        class_label: finalClass,
        receipt_no: finalRcpt,
        payment_date: cleanDate,
        on_system: onSystem,
      });
    }

    const sorted = sortPaymentRows(cleaned, sortBy);
    persistEntries(sorted);
    const parts: string[] = [];
    if (fixedCount > 0) parts.push(`${fixedCount} cleaned`);
    if (linkedCount > 0) parts.push(`${linkedCount} matched`);
    if (removedDups > 0) parts.push(`${removedDups} duplicate${removedDups === 1 ? '' : 's'} removed`);
    toast.success(
      parts.length > 0 ? `Smart Clean done: ${parts.join(', ')} & sorted.` : 'Register is already clean & sorted.',
      { action: { label: 'Undo', onClick: () => persistEntries(snapshot) } },
    );
  };

  const visibleEntries = useMemo(() => {
    const q = sheetSearch.trim().toLowerCase();
    const filtered = entries.filter((e) => {
      if (sectionScope !== 'all') {
        const sec = classifyEntrySection(e.class_label);
        if (sectionScope === 'secondary') {
          if (sec !== 'junior_secondary' && sec !== 'senior_secondary') return false;
        } else if (sec !== sectionScope) {
          return false;
        }
      }
      if (activeClassFilter && !matchesClassFilter(e.class_label, activeClassFilter)) return false;
      if (onlyMissingReceipt && e.receipt_no.trim()) return false;
      if (!q) return true;
      return (
        e.full_name.toLowerCase().includes(q) ||
        e.class_label.toLowerCase().includes(q) ||
        e.receipt_no.toLowerCase().includes(q) ||
        (e.payment_date || '').toLowerCase().includes(q)
      );
    });
    return sortPaymentRows(filtered, sortBy);
  }, [entries, activeClassFilter, onlyMissingReceipt, sheetSearch, sectionScope, classifyEntrySection, sortPaymentRows, sortBy]);

  const visibleClassGroups = useMemo(
    () =>
      groupBillingRowsByClass(visibleEntries, {
        getClass: (e) => e.class_label,
        getName: (e) => e.full_name,
        getAmount: (e) => Number(e.amount) || 0,
        hasReceipt: (e) => Boolean(e.receipt_no.trim()),
        groupByParentGrade: true,
      }),
    [visibleEntries],
  );

  const totals = useMemo(() => {
    const totalAmount = visibleEntries.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const rPct = Math.min(100, Math.max(0, parseFloat(rillcodPct) || 0));
    const sPct = Math.max(0, Math.round((100 - rPct) * 100) / 100);
    const rillcodAmount = Math.round((totalAmount * rPct) / 100);
    const schoolAmount = Math.max(0, totalAmount - rillcodAmount);
    return { totalAmount, rPct, sPct, rillcodAmount, schoolAmount };
  }, [visibleEntries, rillcodPct]);

  // Scalable All-Terms auto-discovery across ANY academic year & term saved for this school
  const allSavedTermBuckets = useMemo(() => {
    void allTermsVersion;
    if (!schoolId || typeof window === 'undefined') return [];
    const prefix = `rillcod_manual_collection_sheet_${schoolId}_`;
    const found: Array<{
      key: string;
      year: string;
      term: '1' | '2' | '3';
      label: string;
      rows: ManualSheetEntry[];
      totalAmount: number;
    }> = [];
    const q = sheetSearch.trim().toLowerCase();
    const matchSec = (cls: string) => {
      if (sectionScope === 'all') return true;
      const sec = classifyBillingSection(cls);
      if (sectionScope === 'secondary') return sec === 'junior_secondary' || sec === 'senior_secondary';
      return sec === sectionScope;
    };

    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(prefix)) continue;
        const m = k.slice(prefix.length).match(/^(\d{4})_T([123])$/);
        if (!m) continue;
        const yr = m[1];
        const tm = m[2] as '1' | '2' | '3';
        let parsed: ManualSheetEntry[] = [];
        try {
          const raw = localStorage.getItem(k);
          parsed = raw ? (JSON.parse(raw) as ManualSheetEntry[]) : [];
        } catch {
          continue;
        }
        if (!Array.isArray(parsed) || parsed.length === 0) continue;
        const filtered = parsed.filter((e) => {
          if (!matchSec(e.class_label || '')) return false;
          if (onlyMissingReceipt && e.receipt_no.trim()) return false;
          if (q) {
            const hay = `${e.full_name} ${e.class_label} ${e.receipt_no} ${e.payment_date || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
        if (filtered.length === 0) continue;
        const yrNum = parseInt(yr, 10);
        const termName = tm === '1' ? '1st Term' : tm === '2' ? '2nd Term' : '3rd Term';
        found.push({
          key: `${yr}|${tm}`,
          year: yr,
          term: tm,
          label: `${yr}/${yrNum + 1} · ${termName}`,
          rows: filtered,
          totalAmount: filtered.reduce((s, r) => s + (Number(r.amount) || 0), 0),
        });
      }
    } catch { /* ignore */ }
    return found.sort((a, b) => `${a.year}-${a.term}`.localeCompare(`${b.year}-${b.term}`));
  }, [schoolId, entries, allTermsVersion, sectionScope, sheetSearch, onlyMissingReceipt]);

  const availableYears = useMemo(
    () => Array.from(new Set(allSavedTermBuckets.map((b) => b.year))).sort(),
    [allSavedTermBuckets],
  );

  // Auto-reset yearFilter if that year was deleted
  useEffect(() => {
    if (yearFilter !== 'all' && !availableYears.includes(yearFilter)) {
      setYearFilter('all');
    }
  }, [yearFilter, availableYears]);

  // Smart auto-All-Terms on mount: if multiple terms are saved for this school, show all terms cleanly instead of collapsing to 1 term
  useEffect(() => {
    if (autoAllTermsInitRef.current) return;
    if (allSavedTermBuckets.length > 1) {
      autoAllTermsInitRef.current = true;
      setAllTermsMode(true);
    }
  }, [allSavedTermBuckets.length]);

  const yearFilteredBuckets = useMemo(
    () => (yearFilter === 'all' ? allSavedTermBuckets : allSavedTermBuckets.filter((b) => b.year === yearFilter)),
    [allSavedTermBuckets, yearFilter],
  );

  const selectedTermBuckets = useMemo(
    () => yearFilteredBuckets.filter((b) => !excludedTermKeys.includes(b.key)),
    [yearFilteredBuckets, excludedTermKeys],
  );

  const selectedBucketsByYear = useMemo(() => {
    const map = new Map<string, typeof selectedTermBuckets>();
    for (const b of selectedTermBuckets) {
      const list = map.get(b.year);
      if (list) list.push(b);
      else map.set(b.year, [b]);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([yr, buckets]) => ({
        year: yr,
        sessionLabel: `${yr}/${parseInt(yr, 10) + 1} Academic Session`,
        buckets,
        studentCount: buckets.reduce((s, b) => s + b.rows.length, 0),
        totalAmount: buckets.reduce((s, b) => s + b.totalAmount, 0),
      }));
  }, [selectedTermBuckets]);

  const showAllTermsView = allTermsMode && allSavedTermBuckets.length > 0;

  // Remember view choices (filters, grouping, summary placement) per school so edit ↔ master round trips and
  // post-import remounts never reset the workspace.
  const viewPrefsKey = schoolId ? `rillcod_sbs_view_prefs_${schoolId}` : '';
  useEffect(() => {
    if (!viewPrefsKey || typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(viewPrefsKey);
      if (raw) {
        const p = JSON.parse(raw) as Record<string, unknown>;
        if (typeof p.yearFilter === 'string') setYearFilter(p.yearFilter);
        if (typeof p.sectionScope === 'string') setSectionScope(p.sectionScope as typeof sectionScope);
        if (typeof p.segregateByTerm === 'boolean') setSegregateByTerm(p.segregateByTerm);
        if (typeof p.segregateByYear === 'boolean') setSegregateByYear(p.segregateByYear);
        if (typeof p.segregateBySection === 'boolean') setSegregateBySection(p.segregateBySection);
        if (p.groupOrder === 'term_section' || p.groupOrder === 'section_term') setGroupOrder(p.groupOrder);
        if (typeof p.splitTermsByPage === 'boolean') setSplitTermsByPage(p.splitTermsByPage);
        if (typeof p.summaryPlacement === 'string') setSummaryPlacement(p.summaryPlacement as typeof summaryPlacement);
        if (Array.isArray(p.excludedTermKeys)) setExcludedTermKeys(p.excludedTermKeys.filter((k): k is string => typeof k === 'string'));
      }
    } catch { /* ignore */ }
    setPrefsReadyKey(viewPrefsKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewPrefsKey]);
  useEffect(() => {
    if (!viewPrefsKey || prefsReadyKey !== viewPrefsKey || typeof window === 'undefined') return;
    try {
      financeStore.setItem(viewPrefsKey, JSON.stringify({
        yearFilter,
        sectionScope,
        segregateByTerm,
        segregateByYear,
        segregateBySection,
        groupOrder,
        splitTermsByPage,
        summaryPlacement,
        excludedTermKeys,
      }));
    } catch { /* ignore */ }
  }, [viewPrefsKey, prefsReadyKey, yearFilter, sectionScope, segregateByTerm, segregateByYear, segregateBySection, groupOrder, splitTermsByPage, summaryPlacement, excludedTermKeys]);

  // Unfiltered saved Year · Term navigation (so pills always show the real year and never vanish when a filter is on)
  const navPills = useMemo(() => {
    void allTermsVersion;
    const out: Array<{ key: string; year: string; term: '1' | '2' | '3'; count: number }> = [];
    if (!schoolId || typeof window === 'undefined') return out;
    const prefix = `rillcod_manual_collection_sheet_${schoolId}_`;
    const seen = new Set<string>();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(prefix)) continue;
        const m = k.slice(prefix.length).match(/^(\d{4})_T([123])$/);
        if (!m) continue;
        const key = `${m[1]}|${m[2]}`;
        let count = 0;
        if (m[1] === academicYear && m[2] === termNumber) {
          count = entries.length;
        } else {
          try {
            const parsed = JSON.parse(localStorage.getItem(k) || '[]');
            count = Array.isArray(parsed) ? parsed.length : 0;
          } catch { count = 0; }
        }
        if (count === 0 && !(m[1] === academicYear)) continue;
        seen.add(key);
        out.push({ key, year: m[1], term: m[2] as '1' | '2' | '3', count });
      }
    } catch { /* ignore */ }
    (['1', '2', '3'] as const).forEach((t) => {
      const key = `${academicYear}|${t}`;
      if (seen.has(key)) return;
      out.push({ key, year: academicYear, term: t, count: t === termNumber ? entries.length : 0 });
    });
    return out.sort((a, b) => `${a.year}-${a.term}`.localeCompare(`${b.year}-${b.term}`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, academicYear, termNumber, entries, allTermsVersion]);
  const allTermsTotalCount = useMemo(
    () => selectedTermBuckets.reduce((s, b) => s + b.rows.length, 0),
    [selectedTermBuckets],
  );
  const allTermsGrandAmount = useMemo(
    () => selectedTermBuckets.reduce((s, b) => s + b.totalAmount, 0),
    [selectedTermBuckets],
  );

  const toggleTermBucket = (key: string) => {
    setExcludedTermKeys((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (allSavedTermBuckets.length - prev.length <= 1) {
        toast.info('Keep at least one term checked.');
        return prev;
      }
      return [...prev, key];
    });
  };

  const handleDeleteTermBatch = (year: string, term: '1' | '2' | '3', label: string) => {
    if (!schoolId || typeof window === 'undefined') return;
    const key = `rillcod_manual_collection_sheet_${schoolId}_${year}_T${term}`;
    const bucketKey = `${year}|${term}`;
    const backup = localStorage.getItem(key);
    try {
      financeStore.removeItem(key);
      const remaining = allSavedTermBuckets.filter((b) => b.key !== bucketKey);
      setExcludedTermKeys((prev) => {
        const cleaned = prev.filter((k) => k !== bucketKey);
        const stillChecked = remaining.filter((b) => !cleaned.includes(b.key));
        // Never leave 0 checked buckets when remaining terms still exist
        return stillChecked.length === 0 ? [] : cleaned;
      });
      if (year === academicYear && term === termNumber) {
        setEntries([]);
      }
      if (remaining.length === 0) {
        setAllTermsMode(false);
        setPreviewDoc(null);
      }
      setAllTermsVersion((v) => v + 1);
      window.dispatchEvent(new Event('rillcod-manual-sheet-updated'));
      toast(`Deleted ${label} batch`, {
        action: backup
          ? {
            label: 'Undo',
            onClick: () => {
              try {
                financeStore.setItem(key, backup);
                if (year === academicYear && term === termNumber) {
                  setEntries(JSON.parse(backup) as ManualSheetEntry[]);
                }
                setAllTermsVersion((v) => v + 1);
                window.dispatchEvent(new Event('rillcod-manual-sheet-updated'));
              } catch { /* ignore */ }
            },
          }
          : undefined,
      });
    } catch { /* ignore */ }
  };

  const handleBridgeToSettlement = () => {
    if (!schoolId || typeof window === 'undefined') {
      toast.error('Select a partner school first.');
      return;
    }
    const targetBuckets = allTermsMode ? selectedTermBuckets : [{
      key: `${academicYear}|${termNumber}`,
      year: academicYear,
      term: (termNumber === '2' || termNumber === '3' ? termNumber : '1') as '1' | '2' | '3',
      label: termLabel,
      rows: visibleEntries,
      totalAmount: totals.totalAmount,
    }];
    const totalRows = targetBuckets.reduce((s, b) => s + b.rows.length, 0);
    if (totalRows === 0) {
      toast.error('Add or import students first before linking to Split & Settlement.');
      return;
    }

    // Write exact checked counts & verified audit hashes into Split & Settlement storage,
    // DROPPING any stale/deleted term counts or old audits so Settlement aligns 100% to the current registers.
    const classifySec = classifyBillingSection;
    const primaryYear = targetBuckets[0].year;
    const sections: Array<'primary' | 'junior_secondary' | 'senior_secondary' | 'secondary'> = [
      'primary',
      'junior_secondary',
      'senior_secondary',
      'secondary',
    ];
    for (const sec of sections) {
      const key = `rillcod_special_settlement_${schoolId}_${primaryYear}_${sec}`;
      let prev: Record<string, any> = {};
      try {
        const raw = localStorage.getItem(key);
        if (raw) prev = JSON.parse(raw);
      } catch { /* ignore */ }

      // Always start clean for pupils, sssPupils, and sourceAudits so old/deleted terms are dropped
      const pupils: { t1: string; t2: string; t3: string } = { t1: '', t2: '', t3: '' };
      const sssPupils: { t1: string; t2: string; t3: string } = { t1: '', t2: '', t3: '' };
      const sourceAudits: Record<string, any> = {};
      const filledTerms: Array<'1' | '2' | '3'> = [];

      // Group checked buckets by term number (1, 2, 3) so cross-session checked terms still bridge cleanly
      (['1', '2', '3'] as const).forEach((t) => {
        const termRows = targetBuckets.filter((b) => b.term === t).flatMap((b) => b.rows);
        if (termRows.length === 0) return;
        const secRows = sec === 'secondary'
          ? termRows.filter((r) => {
            const c = classifySec(r.class_label || '');
            return c === 'junior_secondary' || c === 'senior_secondary';
          })
          : termRows.filter((r) => classifySec(r.class_label || '') === sec);
        if (secRows.length === 0) return;
        const pKey = t === '1' ? 't1' : t === '2' ? 't2' : 't3';
        filledTerms.push(t);
        let jssC: number | undefined;
        let sssC: number | undefined;
        if (sec === 'secondary') {
          jssC = secRows.filter((r) => classifySec(r.class_label || '') === 'junior_secondary').length;
          sssC = secRows.filter((r) => classifySec(r.class_label || '') === 'senior_secondary').length;
          pupils[pKey] = String(jssC);
          sssPupils[pKey] = String(sssC);
        } else {
          pupils[pKey] = String(secRows.length);
        }
        const receipts = secRows.map((r) => (r.receipt_no || '').trim()).filter(Boolean).sort();
        const dates = secRows.map((r) => (r.payment_date || '').trim()).filter(Boolean).sort();
        const amtSum = secRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const fp = `${schoolId}|${primaryYear}|${t}|${secRows.length}|${amtSum}|${receipts.join(',')}`;
        let h = 2166136261;
        for (let i = 0; i < fp.length; i++) {
          h ^= fp.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        sourceAudits[t] = {
          termNumber: t,
          receiptedCount: secRows.length,
          totalAmount: amtSum,
          receiptRange: receipts.length === 0 ? undefined : receipts.length === 1 ? receipts[0] : `${receipts[0]} – ${receipts[receipts.length - 1]}`,
          paymentPeriod: dates.length === 0 ? undefined : dates[0] === dates[dates.length - 1] ? formatPaymentDateShort(dates[0]) : `${formatPaymentDateShort(dates[0])} – ${formatPaymentDateShort(dates[dates.length - 1])}`,
          ...(sec === 'secondary' ? { jssCount: jssC, sssCount: sssC } : {}),
          checksum: `AUD-${(h >>> 0).toString(16).toUpperCase().padStart(8, '0')}`,
          linkedAt: new Date().toISOString(),
        };
      });

      const orderedTerms = (['1', '2', '3'] as const).filter((t) => filledTerms.includes(t));
      const secAllRows = targetBuckets
        .flatMap((b) => b.rows)
        .filter((r) => {
          const c = classifySec(r.class_label || '');
          return sec === 'secondary' ? (c === 'junior_secondary' || c === 'senior_secondary') : c === sec;
        });
      const positiveAmts = secAllRows.map((r) => Number(r.amount) || 0).filter((a) => a > 0);
      const modalAmt = positiveAmts.length > 0 ? positiveAmts[0] : (parseFloat(unitPrice) || 0);
      try {
        financeStore.setItem(key, JSON.stringify({
          ...prev,
          section: sec,
          pupils,
          sssPupils,
          ...(modalAmt > 0 ? { grossPerPupil: String(modalAmt) } : {}),
          ...(showSplit && rillcodPct ? { rillcodPct } : {}),
          includedTerms: orderedTerms.length > 0 ? orderedTerms : ['1'],
          scopeMode: orderedTerms.length <= 1 ? 'single_term' : 'full_session',
          activeTerm: orderedTerms[0] ?? '1',
          sourceAudits,
        }));
      } catch { /* ignore */ }
    }

    window.dispatchEvent(new Event('rillcod-manual-sheet-updated'));
    onOpenSettlement?.(primaryYear);
    toast.success(`Synced & linked ${totalRows} student${totalRows === 1 ? '' : 's'} across ${targetBuckets.length} term${targetBuckets.length === 1 ? '' : 's'} into Split & Settlement (old stale counts cleared).`);
  };

  // ── Build Clean, Professional Print-Friendly PDF HTML (Detailed | Executive | Compact) ──
  const buildSheetHtml = (
    mode: 'filled' | 'blank',
    forceAllClasses: boolean,
    autoPrint: boolean,
    overrideDisplay?: 'detailed' | 'executive' | 'compact',
    overrideSort?: 'class_name' | 'section_class' | 'name_asc' | 'date_desc' | 'date_asc' | 'amount_desc' | 'receipt_asc',
  ) => {
    const activeDisplay = mode === 'blank' ? 'detailed' : (overrideDisplay ?? pdfDisplayMode);
    const activeSort = overrideSort ?? sortBy;
    const isCombinedMaster = mode === 'filled' && allTermsMode && selectedTermBuckets.length > 0;
    const combinedBuckets = isCombinedMaster
      ? selectedTermBuckets.map((b) => ({ ...b, rows: sortPaymentRows(b.rows, activeSort) }))
      : [];
    const rawScope = isCombinedMaster
      ? combinedBuckets.flatMap((b) => b.rows)
      : (forceAllClasses ? entries : visibleEntries);
    const printScope = isCombinedMaster ? rawScope : sortPaymentRows(rawScope, activeSort);
    const scopeClass = forceAllClasses || isCombinedMaster ? '' : activeClassFilter;
    const now = new Date();
    const today = `${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()}`;
    const schoolWords = (schoolName || 'SCH')
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((w) => w.length > 0 && !/^(of|the|and|for|school|schools|group)$/i.test(w));
    const schoolPrefix =
      schoolWords.length === 0
        ? 'SCH'
        : schoolWords.length === 1
          ? schoolWords[0].slice(0, 4).toUpperCase()
          : schoolWords.map((w) => w[0]).join('').slice(0, 4).toUpperCase();
    const yrShort = String(academicYear || new Date().getFullYear()).slice(-2);
    const secRefTag =
      sectionScope === 'primary'
        ? '-PRI'
        : sectionScope === 'junior_secondary'
          ? '-JNR'
          : sectionScope === 'senior_secondary'
            ? '-SNR'
            : sectionScope === 'secondary'
              ? '-SEC'
              : '';
    const roleTag = docRole === 'billing_statement' ? 'STMT' : 'COLL';
    const docRef = docRefInput.trim() || `${schoolPrefix}-${isCombinedMaster ? 'ALL' : `${yrShort}T${termNumber || '1'}`}${secRefTag}-${roleTag}`;
    const rateNum = resolveFeeForClass(scopeClass || classInput) || parseFloat(unitPrice.replace(/,/g, '')) || 0;

    const printTotalAmt = printScope.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const rPct = Math.min(100, Math.max(0, parseFloat(rillcodPct) || 0));
    const sPct = Math.max(0, Math.round((100 - rPct) * 100) / 100);
    const printRillcodAmt = Math.round((printTotalAmt * rPct) / 100);
    const printSchoolAmt = Math.max(0, printTotalAmt - printRillcodAmt);

    const printGroups = groupBillingRowsByClass(printScope, {
      getClass: (e) => e.class_label,
      getName: (e) => e.full_name,
      getAmount: (e) => Number(e.amount) || 0,
      hasReceipt: (e) => Boolean(e.receipt_no.trim()),
      groupByParentGrade: true,
    });

    const isCompact = activeDisplay === 'compact';
    const isExecutive = activeDisplay === 'executive';
    const isShortSinglePage = mode === 'filled' && printScope.length > 0 && printScope.length <= 20 && !isCompact;
    const useClassGrouping = groupByClass && activeSort === 'class_name' && printGroups.length > 1;

    const datedRows = printScope
      .map((e) => (e.payment_date || '').trim())
      .filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d))
      .sort();
    const smartDateSpan =
      datedRows.length === 0
        ? ''
        : datedRows[0] === datedRows[datedRows.length - 1]
          ? formatPaymentDateShort(datedRows[0])
          : `${formatPaymentDateShort(datedRows[0])} – ${formatPaymentDateShort(datedRows[datedRows.length - 1])}`;

    const receiptedCount = printScope.filter((e) => Boolean(e.receipt_no?.trim())).length;
    const tfootHtml = mode === 'filled' && printScope.length > 0
      ? `<tfoot>
          <tr style="background:#f1f5f9;font-weight:900;border-top:2px solid #0f172a">
            <td style="text-align:center;border:1px solid #64748b">—</td>
            <td style="font-weight:900;text-transform:uppercase;color:#0f172a;border:1px solid #64748b">GRAND TOTAL (${printScope.length} STUDENT${printScope.length === 1 ? '' : 'S'})</td>
            <td style="text-align:center;color:#334155;border:1px solid #64748b">${escapeHtml(sectionScopeLabel || 'All')}</td>
            <td style="text-align:right;font-weight:900;color:#0f172a;font-size:13px;border:1px solid #64748b">${fmtMoney(printTotalAmt)}</td>
            <td style="text-align:center;color:#0f172a;font-weight:800;border:1px solid #64748b">${receiptedCount} Receipted</td>
            <td style="text-align:center;color:#475569;border:1px solid #64748b">${escapeHtml(smartDateSpan || today)}</td>
          </tr>
        </tfoot>`
      : '';

    const renderRow = (e: ManualSheetEntry, num: number) => `<tr>
      <td style="text-align:center;color:#64748b;font-weight:700">${num}</td>
      <td style="font-weight:700;color:#0f172a">${escapeHtml(e.full_name)}</td>
      <td style="text-align:center;font-weight:600">${escapeHtml(normalizeCollectionClass(e.class_label) || e.class_label || '—')}</td>
      <td style="text-align:right;font-weight:700">${e.amount > 0 ? fmtMoney(e.amount) : '—'}</td>
      <td style="text-align:center;font-family:monospace;font-weight:700">${e.receipt_no ? escapeHtml(e.receipt_no) : '<span style="display:inline-block;width:85%;border-bottom:1px solid #94a3b8;height:11px">&nbsp;</span>'}</td>
      <td style="text-align:center;font-size:${isCompact ? '11px' : '12px'};font-weight:800;color:#0f172a;white-space:nowrap">${e.payment_date ? escapeHtml(formatPaymentDateShort(e.payment_date)) : '<span style="color:#94a3b8">—</span>'}</td>
    </tr>`;

    const SEC_KEYS = ['primary', 'junior_secondary', 'senior_secondary'] as const;
    const secTitleOf = (k: (typeof SEC_KEYS)[number]) =>
      k === 'primary' ? 'Primary Section' : k === 'junior_secondary' ? 'Junior Secondary (JNR)' : 'Senior Secondary (SNR)';
    const termNameOf = (t: string) => (t === '1' ? '1st Term' : t === '2' ? '2nd Term' : '3rd Term');
    const sessionTagOf = (yr: string) => `${yr}/${(parseInt(yr, 10) || 0) + 1}`;
    const sumAmt = (rows: ManualSheetEntry[]) => rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const countRcpt = (rows: ManualSheetEntry[]) => rows.filter((r) => Boolean(r.receipt_no?.trim())).length;
    // Section band that always carries the Term · Year it belongs to
    const sectionBandHtml = (title: string, ctx: string, rows: ManualSheetEntry[]) => `
      <tr class="class-band">
        <td colspan="6" style="background:#f1f5f9 !important;color:#0f172a !important;font-weight:800;font-size:9.5px;text-transform:uppercase;letter-spacing:.35px;padding:4.5px 9px;border:1px solid #94a3b8">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <span>${escapeHtml(title)} · ${escapeHtml(ctx)}</span>
            <span style="font-weight:700;color:#475569">${rows.length} Student${rows.length === 1 ? '' : 's'} · ${countRcpt(rows)} Receipted · ${fmtMoney(sumAmt(rows))}</span>
          </div>
        </td>
      </tr>`;
    const renderRowsBySection = (rows: ManualSheetEntry[], ctx: string) => {
      const groups = SEC_KEYS
        .map((k) => ({ k, rows: rows.filter((r) => classifyBillingSection(r.class_label || '') === k) }))
        .filter((g) => g.rows.length > 0);
      if (!segregateBySection || groups.length <= 1) return rows.map((e, idx) => renderRow(e, idx + 1)).join('');
      return groups
        .map((g) => sectionBandHtml(secTitleOf(g.k), ctx, g.rows) + g.rows.map((e, idx) => renderRow(e, idx + 1)).join(''))
        .join('');
    };

    const rowsHtml =
      mode === 'blank'
        ? Array.from({ length: blankRowCount })
          .map(
            (_, i) => `<tr>
                <td style="text-align:center;color:#64748b;font-weight:700;height:27px">${i + 1}</td>
                <td style="height:27px">&nbsp;</td>
                <td style="height:27px">&nbsp;</td>
                <td style="height:27px">&nbsp;</td>
                <td style="height:27px">&nbsp;</td>
                <td style="height:27px">&nbsp;</td>
              </tr>`,
          )
          .join('')
        : isCombinedMaster && !splitTermsByPage
          ? !segregateByTerm
            ? printScope.map((e, i) => renderRow(e, i + 1)).join('')
            : groupOrder === 'section_term'
              ? (() => {
                // Section first (Primary → JNR → SNR); inside each section every Term · Year with its own subtotal
                const parts: string[] = [];
                for (const secKey of SEC_KEYS) {
                  const perBucket = combinedBuckets
                    .map((b) => ({ b, rows: b.rows.filter((r) => classifyBillingSection(r.class_label || '') === secKey) }))
                    .filter((x) => x.rows.length > 0);
                  if (perBucket.length === 0) continue;
                  const secRows = perBucket.flatMap((x) => x.rows);
                  parts.push(`
                    <tr class="class-band">
                      <td colspan="6" style="background:#0f172a !important;color:#ffffff !important;font-weight:900;font-size:11px;text-transform:uppercase;letter-spacing:.5px;padding:7px 10px;border:1.5px solid #0f172a">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                          <span>${escapeHtml(secTitleOf(secKey))} (${perBucket.length} Term${perBucket.length === 1 ? '' : 's'})</span>
                          <span style="font-weight:800;color:#e2e8f0">${secRows.length} Student${secRows.length === 1 ? '' : 's'} · ${countRcpt(secRows)} Receipted · Section Total: ${fmtMoney(sumAmt(secRows))}</span>
                        </div>
                      </td>
                    </tr>`);
                  for (const { b, rows } of perBucket) {
                    const ctx = `${termNameOf(b.term)} · ${sessionTagOf(b.year)}`;
                    parts.push(`
                      <tr class="class-band">
                        <td colspan="6" style="background:#e2e8f0 !important;color:#0f172a !important;font-weight:900;font-size:10.5px;text-transform:uppercase;letter-spacing:.4px;padding:6px 9px;border:1.25px solid #64748b">
                          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                            <span>${escapeHtml(secTitleOf(secKey))} · ${escapeHtml(ctx)}</span>
                            <span style="font-weight:800;color:#334155">${rows.length} Student${rows.length === 1 ? '' : 's'} · ${countRcpt(rows)} Receipted · ${fmtMoney(sumAmt(rows))}</span>
                          </div>
                        </td>
                      </tr>
                      ${rows.map((e, idx) => renderRow(e, idx + 1)).join('')}
                      <tr style="background:#f8fafc;font-weight:900;border-top:1.5px solid #334155;border-bottom:1.5px solid #334155">
                        <td style="text-align:center;color:#475569">—</td>
                        <td style="font-weight:900;text-transform:uppercase;color:#0f172a">${escapeHtml(secTitleOf(secKey))} · ${escapeHtml(ctx)} SUBTOTAL (${rows.length})</td>
                        <td style="text-align:center;color:#475569">—</td>
                        <td style="text-align:right;font-weight:900;color:#0f172a">${fmtMoney(sumAmt(rows))}</td>
                        <td style="text-align:center;font-weight:800;color:#334155">${countRcpt(rows)} Receipted</td>
                        <td style="text-align:center;color:#475569">—</td>
                      </tr>`);
                  }
                  if (perBucket.length > 1) {
                    parts.push(`
                      <tr style="background:#e2e8f0;font-weight:900;border-top:2px solid #0f172a;border-bottom:2px solid #0f172a">
                        <td style="text-align:center;color:#0f172a">∑</td>
                        <td style="font-weight:900;text-transform:uppercase;color:#0f172a">${escapeHtml(secTitleOf(secKey))} · ALL TERMS SUBTOTAL (${secRows.length})</td>
                        <td style="text-align:center;color:#0f172a">${perBucket.length} Terms</td>
                        <td style="text-align:right;font-weight:900;color:#0f172a">${fmtMoney(sumAmt(secRows))}</td>
                        <td style="text-align:center;font-weight:800;color:#0f172a">${countRcpt(secRows)} Receipted</td>
                        <td style="text-align:center;color:#0f172a">—</td>
                      </tr>`);
                  }
                }
                return parts.join('');
              })()
              : (() => {
                const yearGroups = new Map<string, typeof combinedBuckets>();
                for (const b of combinedBuckets) {
                  const list = yearGroups.get(b.year);
                  if (list) list.push(b);
                  else yearGroups.set(b.year, [b]);
                }
                const sortedGroups = Array.from(yearGroups.entries()).sort(([a], [b]) => a.localeCompare(b));
                const multiYear = sortedGroups.length > 1;
                return sortedGroups.map(([yr, yrBuckets]) => {
                  const yrNum = parseInt(yr, 10);
                  const yrStudents = yrBuckets.reduce((s, x) => s + x.rows.length, 0);
                  const yrReceipted = yrBuckets.reduce((s, x) => s + x.rows.filter((r) => Boolean(r.receipt_no?.trim())).length, 0);
                  const yrTotal = yrBuckets.reduce((s, x) => s + x.totalAmount, 0);
                  const yearBanner = segregateByYear
                    ? `<tr class="class-band">
                    <td colspan="6" style="background:#0f172a !important;color:#ffffff !important;font-weight:900;font-size:11px;text-transform:uppercase;letter-spacing:.5px;padding:7px 10px;border:1.5px solid #0f172a">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                        <span>${yr}/${yrNum + 1} ACADEMIC SESSION (${yrBuckets.length} Term${yrBuckets.length === 1 ? '' : 's'})</span>
                        <span style="font-weight:800;color:#e2e8f0">${yrStudents} Student${yrStudents === 1 ? '' : 's'} · ${yrReceipted} Receipted · Session Total: ${fmtMoney(yrTotal)}</span>
                      </div>
                    </td>
                  </tr>`
                    : '';
                  const termBlocks = yrBuckets.map((b) => {
                    const bReceipted = b.rows.filter((x) => Boolean(x.receipt_no?.trim())).length;
                    const shortTerm = b.term === '1' ? '1st Term' : b.term === '2' ? '2nd Term' : '3rd Term';
                    const headingText = segregateByYear ? `${shortTerm} · ${yr}/${yrNum + 1}` : b.label;
                    const secBuckets = (['primary', 'junior_secondary', 'senior_secondary'] as const)
                      .map((secKey) => ({
                        secKey,
                        secTitle: secKey === 'primary' ? 'Primary Section' : secKey === 'junior_secondary' ? 'Junior Secondary (JNR)' : 'Senior Secondary (SNR)',
                        rows: b.rows.filter((r) => classifyBillingSection(r.class_label || '') === secKey),
                      }))
                      .filter((sb) => sb.rows.length > 0);
                    const splitSections = segregateBySection && secBuckets.length > 1;
                    const termBodyHtml = splitSections
                      ? secBuckets.map((sb) => {
                        const sbTotal = sb.rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
                        const sbRec = sb.rows.filter((x) => Boolean(x.receipt_no?.trim())).length;
                        return `
                      <tr class="class-band">
                        <td colspan="6" style="background:#f1f5f9 !important;color:#0f172a !important;font-weight:800;font-size:9.5px;text-transform:uppercase;letter-spacing:.35px;padding:4.5px 9px;border:1px solid #94a3b8">
                          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                            <span>${escapeHtml(sb.secTitle)} · ${escapeHtml(shortTerm)} · ${yr}/${yrNum + 1}</span>
                            <span style="font-weight:700;color:#475569">${sb.rows.length} Student${sb.rows.length === 1 ? '' : 's'} · ${sbRec} Receipted · ${fmtMoney(sbTotal)}</span>
                          </div>
                        </td>
                      </tr>
                      ${sb.rows.map((e, idx) => renderRow(e, idx + 1)).join('')}
                    `;
                      }).join('')
                      : b.rows.map((e, idx) => renderRow(e, idx + 1)).join('');
                    return `
                  <tr class="class-band">
                    <td colspan="6" style="background:#e2e8f0 !important;color:#0f172a !important;font-weight:900;font-size:10.5px;text-transform:uppercase;letter-spacing:.4px;padding:6px 9px;border:1.25px solid #64748b">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                        <span>${escapeHtml(headingText)}</span>
                        <span style="font-weight:800;color:#334155">${b.rows.length} Student${b.rows.length === 1 ? '' : 's'} · ${bReceipted} Receipted · Term Total: ${fmtMoney(b.totalAmount)}</span>
                      </div>
                    </td>
                  </tr>
                  ${termBodyHtml}
                  <tr style="background:#f8fafc;font-weight:900;border-top:1.5px solid #334155;border-bottom:1.5px solid #334155">
                    <td style="text-align:center;color:#475569">—</td>
                    <td style="font-weight:900;text-transform:uppercase;color:#0f172a">${escapeHtml(headingText)} SUBTOTAL (${b.rows.length} Student${b.rows.length === 1 ? '' : 's'})</td>
                    <td style="text-align:center;color:#475569">${escapeHtml(sectionScopeLabel || 'All')}</td>
                    <td style="text-align:right;font-weight:900;color:#0f172a">${fmtMoney(b.totalAmount)}</td>
                    <td style="text-align:center;font-weight:800;color:#334155">${bReceipted} Receipted</td>
                    <td style="text-align:center;color:#475569">—</td>
                  </tr>
                `;
                  }).join('');
                  const yearSubtotal = segregateByYear && multiYear
                    ? `<tr style="background:#e2e8f0;font-weight:900;border-top:2px solid #0f172a;border-bottom:2px solid #0f172a">
                    <td style="text-align:center;color:#0f172a">∑</td>
                    <td style="font-weight:900;text-transform:uppercase;color:#0f172a">${yr}/${yrNum + 1} SESSION SUBTOTAL (${yrStudents} Students)</td>
                    <td style="text-align:center;color:#0f172a">${yrBuckets.length} Term${yrBuckets.length === 1 ? '' : 's'}</td>
                    <td style="text-align:right;font-weight:900;color:#0f172a">${fmtMoney(yrTotal)}</td>
                    <td style="text-align:center;font-weight:800;color:#0f172a">${yrReceipted} Receipted</td>
                    <td style="text-align:center;color:#0f172a">—</td>
                  </tr>`
                    : '';
                  return yearBanner + termBlocks + yearSubtotal;
                }).join('');
              })()
          : isCombinedMaster && splitTermsByPage
            ? ''
            : useClassGrouping
              ? printGroups
                .map(
                  (grp) => `
                  <tr class="class-band">
                    <td colspan="6" style="background:${isCompact ? '#f1f5f9' : '#ccfbf1'};color:${isCompact ? '#0f172a' : '#115e59'};font-weight:900;font-size:${isCompact ? '8.5px' : '9.5px'};text-transform:uppercase;letter-spacing:.4px;padding:${isCompact ? '3.5px 6px' : '5px 8px'};border:1px solid ${isCompact ? '#64748b' : '#0f766e'}">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                        <span>${escapeHtml(grp.classLabel)}</span>
                        <span style="font-weight:800;color:${isCompact ? '#0f172a' : '#0f766e'}">${grp.studentCount} Student${grp.studentCount === 1 ? '' : 's'} · ${fmtMoney(grp.totalAmount)}</span>
                      </div>
                    </td>
                  </tr>
                  ${grp.rows.map((e, idx) => renderRow(e, idx + 1)).join('')}
                `,
                )
                .join('')
              : renderRowsBySection(printScope, `${termNameOf(termNumber)} · ${sessionTagOf(academicYear)}`);

    // Executive Term × Section (Primary / JNR / SNR) Summary Matrix
    const classifyRowSec = (cls: string): 'primary' | 'jss' | 'sss' => {
      const sec = classifyBillingSection(cls);
      return sec === 'senior_secondary' ? 'sss' : sec === 'junior_secondary' ? 'jss' : 'primary';
    };
    const summaryBuckets = isCombinedMaster
      ? combinedBuckets
      : [{ key: 'cur', label: termLabel, rows: printScope, totalAmount: printTotalAmt }];

    const secMatrixRows = summaryBuckets.map((b) => {
      let priC = 0, priA = 0, jssC = 0, jssA = 0, sssC = 0, sssA = 0;
      for (const r of b.rows) {
        const amt = Number(r.amount) || 0;
        const sec = classifyRowSec(r.class_label || '');
        if (sec === 'sss') { sssC++; sssA += amt; }
        else if (sec === 'jss') { jssC++; jssA += amt; }
        else { priC++; priA += amt; }
      }
      return {
        year: 'year' in b ? b.year : academicYear,
        label: b.label,
        priC, priA, jssC, jssA, sssC, sssA,
        totC: b.rows.length,
        totA: b.totalAmount,
      };
    });
    const mPriC = secMatrixRows.reduce((s, x) => s + x.priC, 0);
    const mPriA = secMatrixRows.reduce((s, x) => s + x.priA, 0);
    const mJssC = secMatrixRows.reduce((s, x) => s + x.jssC, 0);
    const mJssA = secMatrixRows.reduce((s, x) => s + x.jssA, 0);
    const mSssC = secMatrixRows.reduce((s, x) => s + x.sssC, 0);
    const mSssA = secMatrixRows.reduce((s, x) => s + x.sssA, 0);
    const hasPri = mPriC > 0;
    const hasJss = mJssC > 0;
    const hasSss = mSssC > 0;
    const fmtCell = (c: number, a: number) => c > 0 ? `<strong>${c}</strong> · ${fmtMoney(a)}` : '<span style="color:#94a3b8">—</span>';

    const showSectionMatrix = mode === 'filled' && printScope.length > 0 && summaryPlacement !== 'none' && (isCombinedMaster || hasJss || hasSss);
    const separateSummaryPage = summaryPlacement === 'separate_page' && showSectionMatrix;
    const isSummaryOnly = summaryPlacement === 'summary_only' && mode === 'filled' && printScope.length > 0;

    const termBreakdownHtml =
      showSectionMatrix
        ? `<div class="class-summary-section" style="${separateSummaryPage ? 'break-before:page;page-break-before:always;padding-top:4px;' : 'margin:10px 0'}">
            ${separateSummaryPage ? `
              <div style="border-bottom:2px solid #0f172a;padding-bottom:6px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:flex-end">
                <div>
                  <div style="font-size:14px;font-weight:900;text-transform:uppercase;color:#0f172a">Executive Term &amp; Section Summary Sheet</div>
                  <div style="font-size:10.5px;color:#475569;font-weight:700">${escapeHtml(schoolName || 'Partner School')} · Ref ${escapeHtml(docRef)} · ${today}</div>
                </div>
                <div style="font-size:10.5px;font-weight:800;color:#0f172a">${printScope.length} Students · ${fmtMoney(printTotalAmt)}</div>
              </div>
            ` : `<div style="font-size:10.5px;font-weight:900;text-transform:uppercase;letter-spacing:.5px;color:#0f172a;margin-bottom:5px">Term-by-Term Section Summary (Primary · JNR · SNR)</div>`}
            <table>
              <thead>
                <tr>
                  <th>Session &amp; Term</th>
                  ${hasPri ? '<th style="text-align:center">Primary</th>' : ''}
                  ${hasJss ? '<th style="text-align:center">Junior Sec (JNR)</th>' : ''}
                  ${hasSss ? '<th style="text-align:center">Senior Sec (SNR)</th>' : ''}
                  <th style="text-align:right">Term Total</th>
                </tr>
              </thead>
              <tbody>
                ${(() => {
          const uniqueYrs = Array.from(new Set(secMatrixRows.map((r) => r.year))).sort();
          const groupSummaryByYear = segregateByYear && uniqueYrs.length > 1;
          if (!groupSummaryByYear) {
            return secMatrixRows.map((row) => `<tr>
                      <td style="font-weight:800;color:#0f172a">${escapeHtml(row.label)}</td>
                      ${hasPri ? `<td style="text-align:center">${fmtCell(row.priC, row.priA)}</td>` : ''}
                      ${hasJss ? `<td style="text-align:center">${fmtCell(row.jssC, row.jssA)}</td>` : ''}
                      ${hasSss ? `<td style="text-align:center">${fmtCell(row.sssC, row.sssA)}</td>` : ''}
                      <td style="text-align:right;font-weight:900;color:#0f172a">${row.totC} · ${fmtMoney(row.totA)}</td>
                    </tr>`).join('');
          }
          const colCount = 2 + (hasPri ? 1 : 0) + (hasJss ? 1 : 0) + (hasSss ? 1 : 0);
          return uniqueYrs.map((yr) => {
            const yRows = secMatrixRows.filter((r) => r.year === yr);
            const yPriC = yRows.reduce((s, x) => s + x.priC, 0);
            const yPriA = yRows.reduce((s, x) => s + x.priA, 0);
            const yJssC = yRows.reduce((s, x) => s + x.jssC, 0);
            const yJssA = yRows.reduce((s, x) => s + x.jssA, 0);
            const ySssC = yRows.reduce((s, x) => s + x.sssC, 0);
            const ySssA = yRows.reduce((s, x) => s + x.sssA, 0);
            const yTotC = yRows.reduce((s, x) => s + x.totC, 0);
            const yTotA = yRows.reduce((s, x) => s + x.totA, 0);
            const yrNum = parseInt(yr, 10);
            return `
                      <tr style="background:#0f172a;color:#fff">
                        <td colspan="${colCount}" style="font-weight:900;font-size:10px;text-transform:uppercase;letter-spacing:.4px;padding:5px 8px;color:#fff">${yr}/${yrNum + 1} ACADEMIC SESSION</td>
                      </tr>
                      ${yRows.map((row) => `<tr>
                        <td style="font-weight:800;color:#0f172a">${escapeHtml(row.label)}</td>
                        ${hasPri ? `<td style="text-align:center">${fmtCell(row.priC, row.priA)}</td>` : ''}
                        ${hasJss ? `<td style="text-align:center">${fmtCell(row.jssC, row.jssA)}</td>` : ''}
                        ${hasSss ? `<td style="text-align:center">${fmtCell(row.sssC, row.sssA)}</td>` : ''}
                        <td style="text-align:right;font-weight:900;color:#0f172a">${row.totC} · ${fmtMoney(row.totA)}</td>
                      </tr>`).join('')}
                      <tr style="background:#f8fafc;font-weight:900;border-top:1.25px solid #475569">
                        <td style="font-weight:900;color:#0f172a">${yr}/${yrNum + 1} Session Subtotal</td>
                        ${hasPri ? `<td style="text-align:center">${fmtCell(yPriC, yPriA)}</td>` : ''}
                        ${hasJss ? `<td style="text-align:center">${fmtCell(yJssC, yJssA)}</td>` : ''}
                        ${hasSss ? `<td style="text-align:center">${fmtCell(ySssC, ySssA)}</td>` : ''}
                        <td style="text-align:right;font-weight:900;color:#0f172a">${yTotC} · ${fmtMoney(yTotA)}</td>
                      </tr>
                    `;
          }).join('');
        })()}
              </tbody>
              <tfoot>
                <tr style="background:#f1f5f9;font-weight:900;border-top:2px solid #0f172a">
                  <td style="text-transform:uppercase">CONSOLIDATED TOTAL</td>
                  ${hasPri ? `<td style="text-align:center">${fmtCell(mPriC, mPriA)}</td>` : ''}
                  ${hasJss ? `<td style="text-align:center">${fmtCell(mJssC, mJssA)}</td>` : ''}
                  ${hasSss ? `<td style="text-align:center">${fmtCell(mSssC, mSssA)}</td>` : ''}
                  <td style="text-align:right;font-size:12.5px">${printScope.length} · ${fmtMoney(printTotalAmt)}</td>
                </tr>
              </tfoot>
            </table>
            ${showSplit ? `
              <table style="margin-top:8px">
                <thead>
                  <tr>
                    <th>Section Revenue Split (${rPct}% Rillcod / ${sPct}% School)</th>
                    <th style="text-align:center">Students</th>
                    <th style="text-align:right">Gross Total</th>
                    <th style="text-align:right">School (${sPct}%)</th>
                    <th style="text-align:right">Net to Rillcod (${rPct}%)</th>
                  </tr>
                </thead>
                <tbody>
                  ${[
            hasPri ? { name: 'Primary Section', c: mPriC, a: mPriA } : null,
            hasJss ? { name: 'Junior Secondary (JNR)', c: mJssC, a: mJssA } : null,
            hasSss ? { name: 'Senior Secondary (SNR)', c: mSssC, a: mSssA } : null,
          ].filter((x): x is { name: string; c: number; a: number } => Boolean(x)).map((sRow) => {
            const ril = Math.round((sRow.a * rPct) / 100);
            const sch = Math.max(0, sRow.a - ril);
            return `<tr>
                      <td style="font-weight:800">${sRow.name}</td>
                      <td style="text-align:center;font-weight:700">${sRow.c}</td>
                      <td style="text-align:right;font-weight:700">${fmtMoney(sRow.a)}</td>
                      <td style="text-align:right">${fmtMoney(sch)}</td>
                      <td style="text-align:right;font-weight:800">${fmtMoney(ril)}</td>
                    </tr>`;
          }).join('')}
                </tbody>
                <tfoot>
                  <tr style="background:#f1f5f9;font-weight:900;border-top:2px solid #0f172a">
                    <td>GRAND TOTAL</td>
                    <td style="text-align:center">${printScope.length}</td>
                    <td style="text-align:right">${fmtMoney(printTotalAmt)}</td>
                    <td style="text-align:right">${fmtMoney(printSchoolAmt)}</td>
                    <td style="text-align:right">${fmtMoney(printRillcodAmt)}</td>
                  </tr>
                </tfoot>
              </table>
            ` : ''}
          </div>`
        : '';

    const classSummaryHtml =
      termBreakdownHtml ||
      (mode === 'filled' && summaryPlacement !== 'none' && (isExecutive || (useClassGrouping && printGroups.length > 1))
        ? buildClassSummaryTableHtml(printGroups, {
          accentHex: isCompact ? '1e293b' : '0f766e',
          fmtMoney,
          mode: 'collection',
          showSplit,
          rillcodPct: rPct,
        })
        : '');

    const firstBank = bankAccounts[0];
    const compactBankHtml =
      mode === 'filled' && firstBank
        ? `<div class="bank-line keep"><strong>Remittance Account:</strong> ${escapeHtml(firstBank.bank_name)} · <span style="font-family:monospace;font-weight:900">${escapeHtml(firstBank.account_number)}</span> · ${escapeHtml(firstBank.account_name)}</div>`
        : '';

    const docHeading =
      mode === 'blank'
        ? 'Blank Fee Collection Register'
        : docRole === 'billing_statement'
          ? (isExecutive ? 'Executive Billing Statement' : 'School Billing Statement')
          : isExecutive
            ? 'Executive Fee Collection Summary'
            : 'Fee Collection Schedule';

    const accentColor = '#0f172a';
    const tintBg = '#f8fafc';

    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<title>${docHeading} — ${escapeHtml(schoolName || 'School')}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:auto;width:100%}
body{font-family:'Segoe UI',system-ui,-apple-system,Arial,sans-serif;background:#fff;color:#0f172a;padding:${isShortSinglePage ? '12px 14px' : isCompact ? '6px 8px' : '8px 10px'};font-size:${isShortSinglePage ? '13px' : isCompact ? '10.5px' : '11.5px'};line-height:${isShortSinglePage ? '1.4' : '1.3'};display:block;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-variant-numeric:tabular-nums}
@page{
  size:A4 portrait;
  margin:${isShortSinglePage ? '9mm 9mm 11mm 9mm' : '6mm 7mm 9mm 7mm'};
  @bottom-left{content:"${brandContact.legalName} · Ref ${escapeHtml(docRef).replace(/["'\\]/g, '')}";font-family:'Segoe UI',Arial,sans-serif;font-size:7.5pt;color:#475569;font-weight:700}
  @bottom-right{content:"Page " counter(page) " of " counter(pages);font-family:'Segoe UI',Arial,sans-serif;font-size:7.5pt;color:#0f172a;font-weight:800}
}
@media print{
  html,body{width:100% !important;height:auto !important;margin:0 !important;padding:0 !important;overflow:visible !important;display:block !important}
  .keep{break-inside:avoid;page-break-inside:avoid}
  .class-summary-section{break-inside:auto !important;page-break-inside:auto !important}
  thead{display:table-header-group}
  thead tr{background:#f1f5f9 !important;color:#0f172a !important}
  thead th{color:#0f172a !important;border:1px solid #0f172a !important}
  tfoot{display:table-row-group}
  tr{break-inside:avoid;page-break-inside:avoid}
  tr.class-band{break-after:avoid;page-break-after:avoid}
  table{width:100% !important;break-inside:auto !important;page-break-inside:auto !important;border-collapse:collapse}
  .totals-bar{overflow:visible !important}
}
.sheet-bottom{margin-top:${isShortSinglePage ? '16px' : '8px'};padding-top:2px;break-inside:avoid;page-break-inside:avoid}
.header{display:flex;align-items:center;justify-content:space-between;gap:10px;border-top:${isShortSinglePage ? '4px' : '3px'} solid ${accentColor};border-bottom:1.5px solid #64748b;padding:${isShortSinglePage ? '8px 0' : '5px 0'};margin-bottom:${isShortSinglePage ? '10px' : '6px'}}
.logo-block{display:flex;align-items:center;gap:10px}
.logo{width:${isShortSinglePage ? '44px' : '32px'};height:${isShortSinglePage ? '44px' : '32px'};object-fit:contain}
.org-name{font-size:${isShortSinglePage ? '17.5px' : '14.5px'};font-weight:900;color:${accentColor}}
.org-sub{font-size:${isShortSinglePage ? '10px' : '9px'};color:#475569;font-weight:600;margin-top:1px}
.doc-right{text-align:right}
.doc-title{font-size:${isShortSinglePage ? '16px' : '13.5px'};font-weight:900;text-transform:uppercase;color:#0f172a}
.doc-ref{font-size:${isShortSinglePage ? '10.5px' : '9.5px'};color:#334155;font-weight:700;margin-top:2px}
.meta-line{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px;padding:${isShortSinglePage ? '8px 10px' : '5px 8px'};background:#f1f5f9;border:1.5px solid #475569;border-radius:4px;margin-bottom:${isShortSinglePage ? '10px' : '6px'};font-size:${isShortSinglePage ? '11.5px' : '10px'};color:#0f172a}
table{width:100%;border-collapse:collapse;table-layout:auto;margin-bottom:${isShortSinglePage ? '10px' : '6px'};font-size:${isShortSinglePage ? '13px' : isCompact ? '10px' : '11.5px'}}
thead tr{background:${isCompact ? '#f1f5f9' : accentColor};color:${isCompact ? '#0f172a' : '#fff'}}
thead th{padding:${isShortSinglePage ? '8px 9px' : '5.5px 7px'};text-align:left;font-size:${isShortSinglePage ? '11px' : '10px'};font-weight:800;text-transform:uppercase;letter-spacing:.25px;border:1px solid ${isCompact ? '#475569' : accentColor};white-space:nowrap}
tbody td{padding:${isShortSinglePage ? '7.5px 9px' : isCompact ? '3.5px 5px' : '4.5px 7px'};border:1px solid #94a3b8;font-weight:700;color:#0f172a;vertical-align:middle;word-wrap:break-word;overflow-wrap:break-word}
tbody tr:nth-child(even){background:${isCompact ? '#fff' : '#f1f5f9'}}
tbody tr.class-band td{background:#e2e8f0 !important;font-weight:900;color:#0f172a;padding:${isShortSinglePage ? '7px 9px' : '5px 7px'} !important;font-size:${isShortSinglePage ? '11.5px' : '10.5px'} !important}
.totals-bar{display:flex;flex-wrap:wrap;border:1.5px solid #0f172a;border-radius:5px;margin:${isShortSinglePage ? '10px 0' : '6px 0'};background:#f1f5f9;overflow:hidden}
.t-cell{flex:1;min-width:95px;padding:${isShortSinglePage ? '8px 10px' : '5.5px 8px'};text-align:center;border-right:1px solid #64748b}
.t-cell:last-child{border-right:none}
.t-cell.hi{background:#0f172a;color:#fff}
.t-lbl{font-size:${isShortSinglePage ? '9.5px' : '8.5px'};font-weight:800;text-transform:uppercase;color:#334155}
.t-cell.hi .t-lbl{color:#cbd5e1}
.t-val{font-size:${isShortSinglePage ? '15.5px' : '13.5px'};font-weight:900;margin-top:2px;color:#0f172a}
.t-cell.hi .t-val{color:#ffffff}
.bank-line{padding:${isShortSinglePage ? '7px 10px' : '5px 8px'};border:1px solid #94a3b8;border-radius:4px;background:#f8fafc;font-size:${isShortSinglePage ? '11px' : '10px'};color:#0f172a;font-weight:600;margin-bottom:6px}
.note-line{padding:${isShortSinglePage ? '7px 10px' : '5px 8px'};border:1px solid #d97706;border-radius:4px;background:#fffbeb;font-size:${isShortSinglePage ? '11px' : '10px'};color:#78350f;font-weight:600;margin-bottom:6px}
.sigs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:22px;margin-top:${isShortSinglePage ? '24px' : '12px'}}
.sig{text-align:center}
.sig-line{border-bottom:1.5px solid #0f172a;height:${isShortSinglePage ? '36px' : '26px'};margin-bottom:5px}
.sig-lbl{font-size:${isShortSinglePage ? '10.5px' : '9.5px'};font-weight:800;text-transform:uppercase;color:#1e293b}
</style></head><body>
<div class="header keep">
  <div class="logo-block">
    <img src="${logoSrc}" class="logo" onerror="this.style.display='none'" />
    <div>
      <div class="org-name">${brandContact.legalName}</div>
      <div class="org-sub">${brandContact.web} · ${brandContact.phone}</div>
    </div>
  </div>
  <div class="doc-right">
    <div class="doc-title">${docHeading}</div>
    <div class="doc-ref">Ref: <strong style="font-family:monospace;color:${accentColor}">${escapeHtml(docRef)}</strong> · ${today}</div>
  </div>
</div>

<div class="meta-line keep">
  <div><strong>School:</strong> ${escapeHtml(schoolName || '____________________________')}</div>
  ${sectionScopeLabel ? `<div><strong>Section:</strong> ${escapeHtml(sectionScopeLabel)}</div>` : ''}
  <div><strong>Session &amp; Term:</strong> ${escapeHtml(isCombinedMaster ? (() => {
      const byYr = new Map<string, string[]>();
      for (const b of combinedBuckets) {
        const tName = b.term === '1' ? '1st Term' : b.term === '2' ? '2nd Term' : '3rd Term';
        const arr = byYr.get(b.year) ?? [];
        arr.push(tName);
        byYr.set(b.year, arr);
      }
      return Array.from(byYr.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([yr, terms]) => `${yr}/${parseInt(yr, 10) + 1} (${terms.join(' · ')})`)
        .join(' | ');
    })() : termLabel)}</div>
  ${scopeClass ? `<div><strong>Class:</strong> ${escapeHtml(scopeClass)}</div>` : ''}
  ${mode === 'filled' && smartDateSpan ? `<div><strong>Payment Period:</strong> ${escapeHtml(smartDateSpan)}</div>` : ''}
  ${mode === 'filled' && rateNum > 0 ? `<div><strong>Rate:</strong> ${fmtMoney(rateNum)}</div>` : ''}
</div>

${!isExecutive && !isSummaryOnly ? (isCombinedMaster && splitTermsByPage ? combinedBuckets.map((b, bIdx) => {
      const bRec = b.rows.filter((x) => Boolean(x.receipt_no?.trim())).length;
      return `<div style="${bIdx > 0 ? 'break-before:page;page-break-before:always;padding-top:4px;' : ''}">
    <div style="display:flex;justify-content:space-between;align-items:center;background:#0f172a;color:#fff;padding:7px 10px;border-radius:5px 5px 0 0;font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:.4px">
      <span>${escapeHtml(b.label)}</span>
      <span style="color:#e2e8f0;font-weight:800">${b.rows.length} Student${b.rows.length === 1 ? '' : 's'} · ${bRec} Receipted · ${fmtMoney(b.totalAmount)}</span>
    </div>
    <table style="margin-top:0">
      <thead>
        <tr>
          <th style="width:4%;text-align:center">#</th>
          <th style="width:34%">Student Full Name</th>
          <th style="width:14%;text-align:center">Class</th>
          <th style="width:15%;text-align:right">Amount (${currency === 'USD' ? '$' : '₦'})</th>
          <th style="width:17%;text-align:center">Receipt No.</th>
          <th style="width:16%;text-align:center">Date of Payment</th>
        </tr>
      </thead>
      <tbody>${renderRowsBySection(b.rows, `${termNameOf(b.term)} · ${sessionTagOf(b.year)}`)}</tbody>
      <tfoot>
        <tr style="background:#f1f5f9;font-weight:900;border-top:2px solid #0f172a">
          <td style="text-align:center;border:1px solid #64748b">—</td>
          <td style="font-weight:900;text-transform:uppercase;color:#0f172a;border:1px solid #64748b">${escapeHtml(b.label)} TOTAL (${b.rows.length})</td>
          <td style="text-align:center;border:1px solid #64748b">${escapeHtml(sectionScopeLabel || 'All')}</td>
          <td style="text-align:right;font-weight:900;color:#0f172a;border:1px solid #64748b">${fmtMoney(b.totalAmount)}</td>
          <td style="text-align:center;font-weight:800;border:1px solid #64748b">${bRec} Receipted</td>
          <td style="text-align:center;border:1px solid #64748b">—</td>
        </tr>
      </tfoot>
    </table>
  </div>`;
    }).join('') : `
<table>
  <thead>
    <tr>
      <th style="width:4%;text-align:center">#</th>
      <th style="width:34%">Student Full Name</th>
      <th style="width:14%;text-align:center">Class</th>
      <th style="width:15%;text-align:right">Amount (${currency === 'USD' ? '$' : '₦'})</th>
      <th style="width:17%;text-align:center">Receipt No.</th>
      <th style="width:16%;text-align:center">Date of Payment</th>
    </tr>
  </thead>
  <tbody>${rowsHtml}</tbody>
  ${tfootHtml}
</table>
`) : ''}

${effectiveShowBottomSummary ? (mode === 'filled' ? `
<div class="totals-bar keep">
  <div class="t-cell"><div class="t-lbl">Students</div><div class="t-val">${printScope.length}</div></div>
  <div class="t-cell"><div class="t-lbl">Receipted</div><div class="t-val">${receiptedCount}/${printScope.length}</div></div>
  <div class="t-cell"><div class="t-lbl">Gross Total</div><div class="t-val">${fmtMoney(printTotalAmt)}</div></div>
  ${showSplit ? `
    <div class="t-cell"><div class="t-lbl">School (${sPct}%)</div><div class="t-val">${fmtMoney(printSchoolAmt)}</div></div>
    <div class="t-cell hi"><div class="t-lbl">Net to Rillcod (${rPct}%)</div><div class="t-val">${fmtMoney(printRillcodAmt)}</div></div>
  ` : ''}
</div>
` : `
<div class="totals-bar keep">
  <div class="t-cell"><div class="t-lbl">Total Students</div><div class="t-val" style="color:#94a3b8">______</div></div>
  <div class="t-cell"><div class="t-lbl">Gross Collected (${currency === 'USD' ? '$' : '₦'})</div><div class="t-val" style="color:#94a3b8">____________</div></div>
  ${showSplit ? `<div class="t-cell"><div class="t-lbl">School (${sPct}%)</div><div class="t-val" style="color:#94a3b8">__________</div></div>` : ''}
  <div class="t-cell"><div class="t-lbl">${showSplit ? `Rillcod Due (${rPct}%)` : 'Verified Total'}</div><div class="t-val" style="color:#94a3b8">____________</div></div>
</div>
`) : ''}

${classSummaryHtml}

<div class="sheet-bottom">
${sheetNote.trim() ? `<div class="note-line keep"><strong>Note:</strong> ${escapeHtml(sheetNote.trim())}</div>` : ''}
${compactBankHtml}

<div class="sigs keep">
  <div class="sig"><div class="sig-line"></div><div class="sig-lbl">Prepared By (${escapeHtml(preparedBy)})</div></div>
  <div class="sig"><div class="sig-line"></div><div class="sig-lbl">School Bursar / Principal</div></div>
  <div class="sig"><div class="sig-line"></div><div class="sig-lbl">Date &amp; Stamp</div></div>
</div>
</div>
${autoPrint ? '<script>window.onload = () => { setTimeout(() => window.print(), 400); }</script>' : ''}
</body></html>`;

    return { html, docRef, amount: printTotalAmt, studentCount: printScope.length };
  };

  const handleExportXlsx = () => {
    const activeList = allTermsMode ? selectedTermBuckets.flatMap((b) => sortPaymentRows(b.rows, sortBy)) : sortPaymentRows(visibleEntries, sortBy);
    if (activeList.length === 0) {
      toast.error('Add at least one student first.');
      return;
    }
    const curSym = currency === 'USD' ? '$' : '₦';
    const slug = (schoolName || 'school').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (allTermsMode && selectedTermBuckets.length > 0) {
      const multiSheets: XlsxSheetSpec[] = selectedTermBuckets.map((b) => {
        const bRows = sortPaymentRows(b.rows, sortBy);
        const bRec = bRows.filter((e) => Boolean(e.receipt_no.trim())).length;
        return {
          name: b.label.slice(0, 31),
          title: `${schoolName || 'Partner School'} — ${b.label}`,
          subtitle: `${bRows.length} Students · ${bRec} Receipted`,
          headers: ['#', 'Student Full Name', 'Class', `Amount (${curSym})`, 'Receipt No.', 'Date Paid'],
          rows: bRows.map((e, i) => [
            i + 1,
            e.full_name,
            normalizeCollectionClass(e.class_label) || e.class_label || '',
            Number(e.amount) || 0,
            e.receipt_no || '',
            e.payment_date ? formatPaymentDateShort(e.payment_date) : '',
          ]),
          totalsRow: ['', `TOTAL (${bRows.length})`, '', b.totalAmount, `${bRec} Receipted`, ''],
          columnWidths: [6, 30, 14, 15, 16, 14],
        };
      });
      downloadXlsxWorkbook(`master-register-${slug}.xlsx`, multiSheets);
      toast.success(`Downloaded Master Excel workbook (${activeList.length} rows across ${multiSheets.length} term sheet${multiSheets.length === 1 ? '' : 's'}).`);
      return;
    }
    const sorted = activeList;
    const totalAmt = sorted.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const rPct = Math.min(100, Math.max(0, parseFloat(rillcodPct) || 0));
    const sPct = Math.max(0, Math.round((100 - rPct) * 100) / 100);

    const sheets: XlsxSheetSpec[] = [
      {
        name: 'Payments',
        title: `${schoolName || 'School'} — Fee Collection Schedule`,
        subtitle: `${termLabel}${activeClassFilter ? ` · ${activeClassFilter}` : ''} · Exported ${new Date().toLocaleDateString('en-GB')}`,
        headers: ['#', 'Student Full Name', 'Class', `Amount (${curSym})`, 'Receipt No.', 'Date of Payment'],
        rows: sorted.map((e, idx) => [
          idx + 1,
          e.full_name,
          normalizeCollectionClass(e.class_label) || e.class_label || '',
          Number(e.amount) || 0,
          e.receipt_no || '',
          e.payment_date ? formatPaymentDateShort(e.payment_date) : '',
        ]),
        totalsRow: ['', `GRAND TOTAL (${sorted.length} Students)`, '', totalAmt, '', ''],
        columnWidths: [6, 30, 14, 16, 18, 16],
      },
    ];

    const groups = groupBillingRowsByClass(sorted, {
      getClass: (e) => e.class_label,
      getName: (e) => e.full_name,
      getAmount: (e) => Number(e.amount) || 0,
      hasReceipt: (e) => Boolean(e.receipt_no.trim()),
      groupByParentGrade: true,
    });

    if (groups.length > 1 || showSplit) {
      const rTotal = Math.round((totalAmt * rPct) / 100);
      const sTotal = Math.max(0, totalAmt - rTotal);
      sheets.push({
        name: 'Class Summary',
        title: `${schoolName || 'School'} — Class Summary`,
        subtitle: `${termLabel}${showSplit ? ` · Split: ${rPct}% Rillcod / ${sPct}% School` : ''}`,
        headers: showSplit
          ? ['Class', 'Students', `Gross (${curSym})`, `School ${sPct}% (${curSym})`, `Rillcod ${rPct}% (${curSym})`]
          : ['Class', 'Students', `Gross (${curSym})`],
        rows: groups.map((g) => {
          const rAmt = Math.round((g.totalAmount * rPct) / 100);
          const sAmt = Math.max(0, g.totalAmount - rAmt);
          return showSplit
            ? [g.classLabel, g.studentCount, g.totalAmount, sAmt, rAmt]
            : [g.classLabel, g.studentCount, g.totalAmount];
        }),
        totalsRow: showSplit
          ? ['GRAND TOTAL', sorted.length, totalAmt, sTotal, rTotal]
          : ['GRAND TOTAL', sorted.length, totalAmt],
        columnWidths: showSplit ? [18, 12, 18, 18, 18] : [20, 14, 18],
      });
    }

    downloadXlsxWorkbook(`fee-collection-${slug}.xlsx`, sheets);
    toast.success(`Downloaded Excel workbook (${sorted.length} rows, ${sheets.length} sheet${sheets.length === 1 ? '' : 's'}).`);
  };

  const printSheet = (mode: 'filled' | 'blank', forceAllClasses = false) => {
    const activeCount = allTermsMode ? allTermsTotalCount : (forceAllClasses ? entries.length : visibleEntries.length);
    if (mode === 'filled' && activeCount === 0) {
      toast.error('Add at least one student first, or print a blank sheet.');
      return;
    }
    const built = buildSheetHtml(mode, forceAllClasses, true);
    if (mode === 'filled' && onSheetPrinted) {
      onSheetPrinted({
        ref: editingRef || built.docRef,
        amount: built.amount,
        studentCount: built.studentCount,
        html: built.html,
        entries: allTermsMode ? selectedTermBuckets.flatMap((b) => b.rows) : entries,
        termSummary: allTermsMode ? `Master Register (${selectedTermBuckets.length} Terms)` : undefined,
      });
    }
    const isMobileScreen = typeof window !== 'undefined' && window.innerWidth < 768;
    if (isMobileScreen) {
      // Never kick mobile users out of the app into a blank browser tab — open crisp in-app preview with Print / PDF
      setPreviewDoc({
        title: mode === 'blank' ? 'Blank Collection Sheet Preview' : (allTermsMode ? `Master All-Terms ${docRole === 'billing_statement' ? 'Statement' : 'Register'} Preview` : (docRole === 'billing_statement' ? 'School Billing Statement Preview' : 'Fee Collection Schedule Preview')),
        html: buildSheetHtml(mode, forceAllClasses, false).html,
        mode,
      });
      toast.success(`Preview ready (${built.studentCount} students) — tap Print / PDF at the top.`);
      return;
    }
    const w = window.open('', '_blank', 'width=940,height=820');
    if (!w) {
      // Fluid mobile fallback: open inline preview modal instead of failing!
      setPreviewDoc({
        title: mode === 'blank' ? 'Blank Collection Sheet Preview' : (allTermsMode ? `Master All-Terms ${docRole === 'billing_statement' ? 'Statement' : 'Register'} Preview` : (docRole === 'billing_statement' ? 'School Billing Statement Preview' : 'Fee Collection Schedule Preview')),
        html: buildSheetHtml(mode, forceAllClasses, false).html,
        mode,
      });
      toast.info('Opened inline preview — tap Print / PDF inside.');
      return;
    }
    w.document.write(built.html);
    w.document.close();
    toast.success(`Opened print view (${built.studentCount} students).`);
  };

  const openInlinePreview = (
    mode: 'filled' | 'blank',
    overrideDisplay?: 'detailed' | 'executive' | 'compact',
    overrideSort?: 'class_name' | 'section_class' | 'name_asc' | 'date_desc' | 'date_asc' | 'amount_desc' | 'receipt_asc',
  ) => {
    const activeCount = allTermsMode ? allTermsTotalCount : visibleEntries.length;
    if (mode === 'filled' && activeCount === 0) {
      toast.error('Add at least one student first.');
      return;
    }
    const built = buildSheetHtml(mode, false, false, overrideDisplay, overrideSort);
    setPreviewDoc({
      title: mode === 'blank' ? 'Blank Collection Sheet Preview' : (allTermsMode ? `Master All-Terms ${docRole === 'billing_statement' ? 'Statement' : 'Register'} Preview` : (docRole === 'billing_statement' ? 'School Billing Statement Preview' : 'Fee Collection Schedule Preview')),
      html: built.html,
      mode,
    });
  };

  // Live reactive Preview HTML: every edit, delete, sort, term checkbox, split, or section change updates the open Preview immediately!
  const livePreviewHtml = useMemo(() => {
    if (!previewDoc) return '';
    return buildSheetHtml(previewDoc.mode, false, false).html;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    previewDoc?.mode,
    entries,
    visibleEntries,
    selectedTermBuckets,
    allTermsMode,
    allTermsVersion,
    excludedTermKeys,
    yearFilter,
    segregateByTerm,
    segregateByYear,
    segregateBySection,
    groupOrder,
    splitTermsByPage,
    summaryPlacement,
    sectionScope,
    activeClassFilter,
    sheetSearch,
    onlyMissingReceipt,
    docRole,
    sortBy,
    groupByClass,
    effectiveShowBottomSummary,
    showSplit,
    rillcodPct,
    unitPrice,
    docRefInput,
    sheetNote,
    blankRowCount,
    schoolName,
    termLabel,
    academicYear,
    termNumber,
    currency,
  ]);

  // Auto-open the live SBS Preview right after AI Import Save & Open so the finished document is immediately visible
  useEffect(() => {
    if (!autoPreviewOnMount || autoPreviewFiredRef.current) return;
    const count = allTermsMode ? allTermsTotalCount : visibleEntries.length;
    if (count > 0) {
      autoPreviewFiredRef.current = true;
      setPreviewDoc({
        title: allTermsMode
          ? `Master All-Terms ${docRole === 'billing_statement' ? 'Statement' : 'Register'} Preview`
          : (docRole === 'billing_statement' ? 'School Billing Statement Preview' : 'Fee Collection Schedule Preview'),
        html: '',
        mode: 'filled',
      });
    }
  }, [autoPreviewOnMount, allTermsMode, allTermsTotalCount, visibleEntries.length, docRole]);

  const handleCopySummary = () => {
    if (visibleEntries.length === 0) {
      toast.error('Add students first.');
      return;
    }
    const lines: string[] = [];
    if (groupByClass && visibleClassGroups.length > 1) {
      for (const grp of visibleClassGroups) {
        lines.push(`*${grp.classLabel}* (${grp.studentCount} · ${fmtMoney(grp.totalAmount)})`);
        grp.rows.forEach((e, i) =>
          lines.push(`  ${i + 1}. ${e.full_name} — ${fmtMoney(e.amount)}${e.receipt_no ? ` · Rcpt: ${e.receipt_no}` : ''}`),
        );
      }
    } else {
      visibleEntries.forEach((e, i) =>
        lines.push(`${i + 1}. ${e.full_name} (${e.class_label}) — ${fmtMoney(e.amount)}${e.receipt_no ? ` · Rcpt: ${e.receipt_no}` : ''}`),
      );
    }
    const text = [
      `RILLCOD TECHNOLOGIES — Fee Collection Sheet${activeClassFilter ? ` (${activeClassFilter})` : ''}`,
      `School: ${schoolName || 'Partner School'} · ${termLabel}`,
      `Students: ${visibleEntries.length} · Gross: ${fmtMoney(totals.totalAmount)}`,
      showSplit ? `School (${totals.sPct}%): ${fmtMoney(totals.schoolAmount)} · Rillcod (${totals.rPct}%): ${fmtMoney(totals.rillcodAmount)}` : null,
      '',
      ...lines,
    ]
      .filter((l) => l !== null)
      .join('\n');
    navigator.clipboard.writeText(text);
    toast.success('Copied for WhatsApp.');
  };

  const handleBatchSequentialReceipts = () => {
    const start = batchReceiptStart.trim();
    if (!start) {
      toast.error('Enter a starting receipt number (e.g. WOF-001).');
      return;
    }
    const visibleSet = new Set(visibleEntries);
    let current = start;
    let filled = 0;
    const nextList = entries.map((row) => {
      if (!visibleSet.has(row) || row.receipt_no?.trim()) return row;
      const assigned = current;
      filled++;
      const nxt = nextSequentialReceiptNo(current);
      if (nxt) current = nxt;
      return { ...row, receipt_no: assigned };
    });
    if (filled === 0) {
      toast.info('All visible rows already have a receipt number.');
      return;
    }
    persistEntries(nextList);
    setBatchReceiptStart(current);
    toast.success(`Auto-numbered ${filled} receipt${filled === 1 ? '' : 's'}.`);
  };

  const handleBatchDateApply = () => {
    if (!batchDate) return;
    const visibleSet = new Set(visibleEntries);
    let updated = 0;
    const nextList = entries.map((row) => {
      if (!visibleSet.has(row)) return row;
      updated++;
      return { ...row, payment_date: batchDate };
    });
    persistEntries(nextList);
    toast.success(`Applied date ${batchDate} to ${updated} student${updated === 1 ? '' : 's'}.`);
  };

  const buildStructuredExportSections = () => {
    const formalTitle = docRole === 'billing_statement' ? 'SCHOOL BILLING STATEMENT' : 'FEE COLLECTION SCHEDULE';
    const exportBuckets = allTermsMode
      ? selectedTermBuckets.map((b) => ({ label: b.label, rows: sortPaymentRows(b.rows, sortBy), total: b.totalAmount }))
      : [{ label: termLabel, rows: sortPaymentRows(visibleEntries, sortBy), total: totals.totalAmount }];
    const rPct = Math.min(100, Math.max(0, parseFloat(rillcodPct) || 0));
    const sPct = Math.max(0, Math.round((100 - rPct) * 100) / 100);
    const signatories = [
      { role: 'Prepared By', name: preparedBy },
      { role: 'School Bursar / Principal', name: '' },
    ];

    // Single Doc mode: ONE continuous well-organized document (NO unnecessary page splits between terms!)
    if (!allTermsMode || !splitTermsByPage) {
      const allRows = exportBuckets.flatMap((b) => b.rows);
      const grandAmt = exportBuckets.reduce((s, b) => s + b.total, 0);
      const totalRec = allRows.filter((r) => Boolean(r.receipt_no?.trim())).length;
      const gRil = Math.round((grandAmt * rPct) / 100);
      const gSch = Math.max(0, grandAmt - gRil);
      const bodyRows: Array<Array<string | number>> = [];

      exportBuckets.forEach((b) => {
        const bRec = b.rows.filter((r) => Boolean(r.receipt_no?.trim())).length;
        if (exportBuckets.length > 1) {
          bodyRows.push([`=== ${b.label} (${b.rows.length} Students · ${bRec} Receipted · Subtotal: ${fmtMoney(b.total)}) ===`]);
        }
        b.rows.forEach((r, i) => {
          bodyRows.push([
            i + 1,
            r.full_name,
            normalizeCollectionClass(r.class_label) || r.class_label || '—',
            fmtMoney(r.amount),
            r.receipt_no || '—',
            formatPaymentDateShort(r.payment_date),
          ]);
        });
        if (exportBuckets.length > 1) {
          bodyRows.push(['', `SUBTOTAL (${b.label})`, `${b.rows.length} students`, fmtMoney(b.total), `${bRec} receipted`, '']);
        }
      });

      bodyRows.push(['', 'GRAND TOTAL', `${allRows.length} students`, fmtMoney(grandAmt), `${totalRec} receipted`, '']);
      if (showSplit && grandAmt > 0) {
        bodyRows.push(['', `School Share (${sPct}%)`, '', fmtMoney(gSch), '', '']);
        bodyRows.push(['', `Net Due to Rillcod (${rPct}%)`, '', fmtMoney(gRil), '', '']);
      }

      return [
        {
          title: `${(schoolName || 'PARTNER SCHOOL').toUpperCase()} — ${formalTitle}`,
          subtitle: `${exportBuckets.map((b) => b.label).join(' · ')}${sectionScopeLabel ? ` · ${sectionScopeLabel}` : ''} · ${allRows.length} Students`,
          leftLogoUrl: logoSrc || undefined,
          summaryItems: [
            { label: 'Students', value: String(allRows.length) },
            { label: 'Receipted', value: `${totalRec}/${allRows.length}` },
            { label: 'Gross Total', value: fmtMoney(grandAmt) },
            ...(showSplit && grandAmt > 0
              ? [
                { label: `School (${sPct}%)`, value: fmtMoney(gSch) },
                { label: `Rillcod (${rPct}%)`, value: fmtMoney(gRil) },
              ]
              : []),
          ],
          head: ['#', 'Student Name', 'Class', 'Amount', 'Receipt No.', 'Date Paid'],
          body: bodyRows,
          signatories,
        },
      ];
    }

    // Split by Page mode: intentional 1 page per term
    return exportBuckets.map((b) => {
      const recCount = b.rows.filter((r) => Boolean(r.receipt_no?.trim())).length;
      const bRil = Math.round((b.total * rPct) / 100);
      const bSch = Math.max(0, b.total - bRil);
      return {
        title: `${(schoolName || 'PARTNER SCHOOL').toUpperCase()} — ${formalTitle}`,
        subtitle: `${b.label}${sectionScopeLabel ? ` · ${sectionScopeLabel}` : ''} · ${b.rows.length} Students`,
        summaryItems: [
          { label: 'Students', value: String(b.rows.length) },
          { label: 'Receipted', value: `${recCount}/${b.rows.length}` },
          { label: 'Gross Total', value: fmtMoney(b.total) },
          ...(showSplit && b.total > 0
            ? [
              { label: `School (${sPct}%)`, value: fmtMoney(bSch) },
              { label: `Rillcod (${rPct}%)`, value: fmtMoney(bRil) },
            ]
            : []),
        ],
        head: ['#', 'Student Name', 'Class', 'Amount', 'Receipt No.', 'Date Paid'],
        body: [
          ...b.rows.map((r, i) => [
            i + 1,
            r.full_name,
            normalizeCollectionClass(r.class_label) || r.class_label || '—',
            fmtMoney(r.amount),
            r.receipt_no || '—',
            formatPaymentDateShort(r.payment_date),
          ]),
          ['', 'GRAND TOTAL', `${b.rows.length} students`, fmtMoney(b.total), `${recCount} receipted`, ''],
          ...(showSplit && b.total > 0
            ? [
              ['', `School Share (${sPct}%)`, '', fmtMoney(bSch), '', ''],
              ['', `Net Due to Rillcod (${rPct}%)`, '', fmtMoney(bRil), '', ''],
            ]
            : []),
        ],
        signatories,
      };
    });
  };

  const handleExportDoc = () => {
    const activeCount = allTermsMode ? allTermsTotalCount : visibleEntries.length;
    if (activeCount === 0) {
      toast.error('No rows to export.');
      return;
    }
    const slug = (schoolName || 'school').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadStructuredDocx(
      `${allTermsMode ? 'master-register' : (docRole === 'billing_statement' ? 'billing-statement' : 'collection-schedule')}-${slug}.docx`,
      buildStructuredExportSections(),
      'portrait',
    );
    toast.success(`Downloaded genuine Word document (.docx · ${activeCount} rows).`);
  };

  const handleExportPdf = async () => {
    const activeCount = allTermsMode ? allTermsTotalCount : visibleEntries.length;
    if (activeCount === 0) {
      toast.error('No rows to export.');
      return;
    }
    const slug = (schoolName || 'school').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    await downloadStructuredPdf(
      `${allTermsMode ? 'master-register' : (docRole === 'billing_statement' ? 'billing-statement' : 'collection-schedule')}-${slug}.pdf`,
      buildStructuredExportSections(),
      'portrait',
    );
    toast.success(`Downloaded PDF (.pdf · ${activeCount} rows).`);
  };

  // Fluid mobile 2-row compact card + clean desktop 12-col row
  const renderEditableRow = (entry: ManualSheetEntry, idx: number) => {
    const isDupReceipt =
      entry.receipt_no.trim() !== '' && duplicateReceipts.has(entry.receipt_no.trim().toLowerCase());
    return (
      <div key={entry.uid} className="p-2.5 space-y-2 sm:space-y-0 sm:grid sm:grid-cols-12 sm:gap-2 sm:items-center hover:bg-muted/20">
        {/* Top line on mobile / left cols on desktop: # + Editable Name + Status + Actions */}
        <div className="sm:col-span-4 flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-bold text-muted-foreground w-5 shrink-0">{idx + 1}.</span>
          <div className="min-w-0 flex-1 flex items-center gap-1.5">
            <input
              type="text"
              aria-label={`Student name for row ${idx + 1}`}
              value={entry.full_name}
              onChange={(e) => updateEntry(entry.uid, { full_name: e.target.value })}
              className="flex-1 min-w-0 px-2 py-1 rounded-md border border-transparent hover:border-border focus:border-teal-600 bg-transparent focus:bg-background text-sm font-bold text-foreground focus:outline-none"
            />
            <span
              className={`shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase ${entry.on_system
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                }`}
            >
              {entry.on_system ? <><CheckCircleIcon className="w-2.5 h-2.5" /> Sys</> : 'Manual'}
            </span>
          </div>
          {/* Mobile-only quick actions */}
          <div className="flex sm:hidden items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => removeEntry(entry)}
              aria-label={`Remove ${entry.full_name}`}
              className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
            >
              <TrashIcon className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Bottom 2x2 strip on mobile / inline cols on desktop: Class | Amount | Receipt No. | Date of Payment */}
        <div className="grid grid-cols-2 gap-1.5 sm:contents">
          <div className="sm:col-span-2">
            {(() => {
              const curVal = entry.class_label && entry.class_label !== '—' ? entry.class_label : '';
              const isKnown =
                !curVal ||
                STANDARD_GRADE_SET.has(curVal.toLowerCase()) ||
                extraSchoolClasses.some((c) => c.toLowerCase() === curVal.toLowerCase());
              return (
                <select
                  aria-label={`Class for ${entry.full_name}`}
                  value={curVal}
                  onChange={(e) => {
                    const nextCls = e.target.value;
                    const nextFee = resolveFeeForClass(nextCls);
                    updateEntry(entry.uid, {
                      class_label: nextCls || '—',
                      ...(entry.amount <= 0 && nextFee > 0 ? { amount: nextFee } : {}),
                    });
                  }}
                  className="w-full min-h-9 px-2 py-1.5 rounded-lg border border-border bg-background text-xs font-bold text-foreground focus:border-teal-600 focus:outline-none"
                >
                  <option value="">Class…</option>
                  {!isKnown && curVal && <option value={curVal}>{curVal}</option>}
                  {GRADE_SECTIONS.map((sec) => (
                    <optgroup key={sec.id} label={sec.label}>
                      {sec.classes.map((cls) => (
                        <option key={cls} value={cls}>{cls}</option>
                      ))}
                    </optgroup>
                  ))}
                  {extraSchoolClasses.length > 0 && (
                    <optgroup label="School Classes">
                      {extraSchoolClasses.map((cls) => (
                        <option key={cls} value={cls}>{cls}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
              );
            })()}
          </div>
          <div className="sm:col-span-1">
            <input
              type="number"
              aria-label={`Amount for ${entry.full_name}`}
              min={0}
              value={entry.amount || ''}
              onChange={(e) => updateEntry(entry.uid, { amount: parseFloat(e.target.value) || 0 })}
              placeholder="Amount"
              className="w-full px-2 py-1.5 rounded-lg border border-border bg-background text-xs font-bold text-foreground"
            />
          </div>
          <div className="sm:col-span-2">
            <input
              type="text"
              aria-label={`Receipt number for ${entry.full_name}`}
              value={entry.receipt_no}
              onChange={(e) => updateEntry(entry.uid, { receipt_no: e.target.value })}
              placeholder="Receipt #"
              title={isDupReceipt ? 'Duplicate receipt number on this sheet' : 'Receipt number'}
              className={`w-full px-2 py-1.5 rounded-lg border bg-background font-mono text-xs font-bold text-foreground ${isDupReceipt ? 'border-amber-500 ring-1 ring-amber-500/40' : 'border-border'
                }`}
            />
          </div>
          <div className="sm:col-span-2">
            <input
              type="date"
              aria-label={`Date of payment for ${entry.full_name}`}
              value={entry.payment_date || ''}
              onChange={(e) => updateEntry(entry.uid, { payment_date: e.target.value })}
              title="Date of Payment"
              className="w-full px-2 py-1.5 rounded-lg border border-border bg-background text-xs font-semibold text-foreground"
            />
          </div>
        </div>

        {/* Desktop actions */}
        <div className="hidden sm:flex sm:col-span-1 items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => duplicateEntry(entry)}
            title="Duplicate row"
            className="px-1.5 py-1 rounded-md border border-border bg-card hover:bg-muted text-[10px] font-bold text-muted-foreground hover:text-foreground"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => removeEntry(entry)}
            aria-label={`Remove ${entry.full_name}`}
            className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
          >
            <TrashIcon className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Always-visible workspace identity: exactly which school / session / term / section you are working in */}
      <div className="rounded-2xl border-2 border-primary/30 bg-primary/5 px-4 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <div className="text-[11px] font-black uppercase tracking-widest text-muted-foreground">
            {showAllTermsView ? 'Master Register · All Terms' : 'Editing Register'}
          </div>
          <div className="text-base sm:text-lg font-black text-foreground leading-snug break-words">
            {schoolName || 'Partner School'}
          </div>
          <div className="text-sm sm:text-base font-bold text-foreground/90">
            {showAllTermsView
              ? (() => {
                const yrs = Array.from(new Set(selectedTermBuckets.map((b) => b.year))).sort();
                return yrs.length === 0
                  ? 'No terms selected'
                  : yrs.map((yr) => {
                    const terms = selectedTermBuckets.filter((b) => b.year === yr).map((b) => (b.term === '1' ? '1st' : b.term === '2' ? '2nd' : '3rd'));
                    return `${yr}/${(parseInt(yr, 10) || 0) + 1} (${terms.join(' · ')} Term)`;
                  }).join('  |  ');
              })()
              : `${academicYear}/${(parseInt(academicYear, 10) || 0) + 1} · ${termNumber === '1' ? '1st' : termNumber === '2' ? '2nd' : '3rd'} Term`}
            {sectionScope !== 'all' && sectionScopeLabel ? ` · ${sectionScopeLabel}` : ' · All Sections'}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm font-black text-foreground">
          <span className="rounded-lg border border-border bg-card px-2.5 py-1">
            {showAllTermsView ? allTermsTotalCount : visibleEntries.length} Student{(showAllTermsView ? allTermsTotalCount : visibleEntries.length) === 1 ? '' : 's'}
          </span>
          <span className="rounded-lg border border-border bg-card px-2.5 py-1 tabular-nums">
            {fmtMoney(showAllTermsView ? allTermsGrandAmount : totals.totalAmount)}
          </span>
          {onOpenAiImport && (
            <button
              type="button"
              onClick={() => {
                // Hand the saved rows (UNFILTERED, so nothing is lost) to AI Review for bulk edit, then save back here
                const buckets = showAllTermsView
                  ? selectedTermBuckets.map((b) => ({ year: b.year, term: b.term }))
                  : [{ year: academicYear, term: termNumber as '1' | '2' | '3' }];
                const preload: AiPreloadRow[] = [];
                for (const bk of buckets) {
                  let list: ManualSheetEntry[] = [];
                  if (!showAllTermsView) {
                    list = entries;
                  } else {
                    try {
                      const raw = localStorage.getItem(`rillcod_manual_collection_sheet_${schoolId}_${bk.year}_T${bk.term}`);
                      list = raw ? (JSON.parse(raw) as ManualSheetEntry[]) : [];
                    } catch { list = []; }
                  }
                  for (const r of list) {
                    preload.push({
                      uid: r.uid,
                      student_id: r.student_id,
                      on_system: r.on_system,
                      student_name: r.full_name,
                      class_label: r.class_label,
                      term_number: bk.term,
                      academic_year: bk.year,
                      amount: Number(r.amount) || 0,
                      receipt_no: r.receipt_no || '',
                      payment_date: r.payment_date || '',
                    });
                  }
                }
                if (preload.length === 0) {
                  toast.info('Nothing saved here yet — opening AI Import for new files.');
                  onOpenAiImport();
                  return;
                }
                onOpenAiImport(preload);
              }}
              className="min-h-10 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-sm font-black text-primary hover:bg-primary/15"
              title="Open these saved rows in AI Review to regroup by term/year/section, bulk-fix, add rows, then save back"
            >
              Review in AI Import
            </button>
          )}
          {!showAllTermsView && allSavedTermBuckets.length > 1 && (
            <button
              type="button"
              onClick={() => setAllTermsMode(true)}
              className="min-h-10 rounded-lg bg-primary px-3 py-1.5 text-sm font-black text-primary-foreground hover:bg-primary/90"
            >
              ← Back to All Terms ({allSavedTermBuckets.length})
            </button>
          )}
          {!showAllTermsView && (
            <button
              type="button"
              onClick={() => setSegregateBySection((v) => !v)}
              className={`min-h-10 rounded-lg border px-3 py-1.5 text-sm font-black transition-colors ${segregateBySection
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              title="Show Primary / JNR / SNR bands (with Term · Year) on the document"
            >
              {segregateBySection ? '✓ By Section' : 'By Section'}
            </button>
          )}
        </div>
      </div>

      {/* 1. Clean Scope Bar: Term, Document Mode, Section & Default Fee */}
      <div className="rounded-2xl border border-border bg-card p-3.5 space-y-2.5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1">
            {allSavedTermBuckets.length > 0 && (
              <button
                type="button"
                onClick={() => setAllTermsMode(true)}
                className={`shrink-0 min-h-10 px-3.5 py-1.5 rounded-xl border text-xs font-black whitespace-nowrap transition-all ${allTermsMode
                  ? 'bg-primary text-primary-foreground border-primary ring-2 ring-primary/35 shadow-sm'
                  : 'bg-primary/10 text-primary border-primary/35 hover:bg-primary/15'
                  }`}
                title="View and print ALL saved terms and sessions together as ONE master document separated by terms"
              >
                {allTermsMode ? '✓ ' : ''}All Terms ({allTermsTotalCount})
              </button>
            )}
            {navPills.map((p) => {
              const active = !allTermsMode && academicYear === p.year && termNumber === p.term;
              const yrTag = `${p.year.slice(-2)}/${String(((parseInt(p.year, 10) || 0) + 1) % 100).padStart(2, '0')}`;
              const multiYear = new Set(navPills.map((x) => x.year)).size > 1;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    setAllTermsMode(false);
                    if (p.year !== academicYear) onChangeYear?.(p.year);
                    onChangeTerm?.(p.term);
                  }}
                  title={`${p.year}/${(parseInt(p.year, 10) || 0) + 1} · ${p.term === '1' ? '1st' : p.term === '2' ? '2nd' : '3rd'} Term`}
                  className={`shrink-0 min-h-11 px-3.5 py-1.5 rounded-xl border text-sm font-black whitespace-nowrap transition-all ${active
                    ? 'bg-primary text-primary-foreground border-primary ring-2 ring-primary/35 shadow-sm'
                    : p.count > 0
                      ? 'bg-background text-foreground border-border hover:bg-muted'
                      : 'bg-background text-muted-foreground border-dashed border-border hover:bg-muted'
                    }`}
                >
                  {active ? '✓ ' : ''}{p.term === '1' ? '1st Term' : p.term === '2' ? '2nd Term' : '3rd Term'}
                  {(multiYear || active) && (
                    <span className={`ml-1.5 text-xs font-bold ${active ? 'opacity-90' : 'text-muted-foreground'}`}>· {yrTag}</span>
                  )}
                  {p.count > 0 && (
                    <span className={`ml-1.5 text-xs font-bold ${active ? 'opacity-90' : 'text-muted-foreground'}`}>
                      ({p.count})
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 sm:inline-flex rounded-xl border border-border bg-muted/40 p-0.5 gap-0.5 w-full sm:w-auto shrink-0">
            {([
              { id: 'billing_statement' as const, label: 'Billing Statement' },
              { id: 'collection_schedule' as const, label: 'Collection Schedule' },
            ]).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setDocRole(r.id);
                  if (previewDoc?.mode === 'filled') openInlinePreview('filled', pdfDisplayMode, sortBy);
                }}
                className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-black text-center transition-colors ${docRole === r.id
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-border/60">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1">
            {([
              { id: 'all' as const, label: 'All' },
              { id: 'primary' as const, label: 'Primary' },
              { id: 'junior_secondary' as const, label: 'JSS' },
              { id: 'senior_secondary' as const, label: 'SSS' },
              { id: 'secondary' as const, label: 'Secondary' },
            ]).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSectionScope(s.id);
                  setActiveClassFilter('');
                }}
                className={`shrink-0 min-h-9 px-3 py-1 rounded-xl border text-xs font-bold whitespace-nowrap transition-all ${sectionScope === s.id
                  ? 'bg-primary text-primary-foreground border-primary ring-2 ring-primary/35 shadow-sm'
                  : 'bg-background text-foreground border-border hover:bg-muted'
                  }`}
              >
                {sectionScope === s.id ? '✓ ' : ''}{s.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="number"
              aria-label="Default fee per student"
              inputMode="numeric"
              min={0}
              value={unitPrice}
              onChange={(e) => {
                setUnitPrice(e.target.value);
                setAmountInput(e.target.value);
                savePricingPrefs(e.target.value, rillcodPct, showSplit);
              }}
              placeholder="Fee (20000)"
              className="w-28 min-h-9 px-2.5 py-1 rounded-lg border border-border bg-background text-xs font-black text-foreground"
            />
            {schoolId && (
              <button
                type="button"
                onClick={() => setOpenDrawer(openDrawer === 'import' ? 'none' : 'import')}
                className={`min-h-9 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${openDrawer === 'import' ? 'bg-slate-900 text-white border-slate-900 dark:bg-primary dark:text-primary-foreground' : 'bg-muted/40 text-foreground border-border hover:bg-muted'
                  }`}
              >
                {loadingStudents ? 'Loading…' : `Roster (${systemStudents.length})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpenDrawer(openDrawer === 'options' ? 'none' : 'options')}
              className={`min-h-9 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${openDrawer === 'options' ? 'bg-slate-900 text-white border-slate-900 dark:bg-primary dark:text-primary-foreground' : 'bg-muted/40 text-foreground border-border hover:bg-muted'
                }`}
            >
              Options ▾
            </button>
          </div>
        </div>

        {/* Always-visible Revenue Split control (Rillcod : School) — edits flow live into Preview, Print, PDF, Word & Excel */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-black text-foreground">
            <input
              type="checkbox"
              aria-label="Show revenue split on document"
              checked={showSplit}
              onChange={(e) => {
                setShowSplit(e.target.checked);
                savePricingPrefs(unitPrice, rillcodPct, e.target.checked);
              }}
              className="h-4 w-4 accent-primary"
            />
            <span>Revenue Split</span>
          </label>
          {showSplit && (
            <>
              <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-0.5">
                <span className="text-[10px] font-black uppercase text-muted-foreground">Rillcod</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  step="0.5"
                  aria-label="Rillcod percentage"
                  value={rillcodPct}
                  onChange={(e) => {
                    const v = e.target.value;
                    setRillcodPct(v);
                    savePricingPrefs(unitPrice, v, showSplit);
                  }}
                  className="w-14 min-h-8 bg-transparent text-center text-sm font-black text-foreground tabular-nums focus:outline-none"
                />
                <span className="text-xs font-black text-muted-foreground">%</span>
              </div>
              <span className="text-xs font-black text-muted-foreground">:</span>
              <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 px-2 py-0.5">
                <span className="text-[10px] font-black uppercase text-muted-foreground">School</span>
                <span className="w-14 text-center text-sm font-black text-foreground tabular-nums">
                  {Math.max(0, Math.round((100 - (Math.min(100, Math.max(0, parseFloat(rillcodPct) || 0)))) * 100) / 100)}
                </span>
                <span className="text-xs font-black text-muted-foreground">%</span>
              </div>
              <div className="flex items-center gap-1">
                {['15', '20', '30', '50', '70'].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setRillcodPct(p);
                      savePricingPrefs(unitPrice, p, showSplit);
                      toast.success(`Split set: Rillcod ${p}% · School ${100 - Number(p)}%`);
                    }}
                    className={`min-h-8 px-2 rounded-lg border text-[11px] font-black transition-colors ${rillcodPct === p ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-foreground border-border hover:bg-muted'}`}
                    title={`Rillcod ${p}% / School ${100 - Number(p)}%`}
                  >
                    {p}:{100 - Number(p)}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Collapsible Optional Drawers */}
        {openDrawer === 'import' && (
          <div className="rounded-xl border border-violet-500/25 bg-violet-500/[0.05] p-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-foreground">
              Load students from <strong>{schoolName || 'this school'}</strong> (active, old-term &amp; alumni):
            </span>
            <div className="flex flex-wrap gap-1.5">
              {activeClassFilter && directoryMatchingActiveClass.length > 0 && (
                <button
                  type="button"
                  onClick={() => importFromDirectory('active_class')}
                  className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-black uppercase"
                >
                  Load {activeClassFilter} ({directoryMatchingActiveClass.length})
                </button>
              )}
              {termReportCount > 0 && (
                <button
                  type="button"
                  onClick={() => importFromDirectory('term_reports')}
                  className="px-3 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-[10px] font-black uppercase"
                >
                  Load {termLabel} ({termReportCount})
                </button>
              )}
              <button
                type="button"
                onClick={() => importFromDirectory('all_school')}
                className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-[10px] font-black uppercase"
              >
                Load All ({systemStudents.length})
              </button>
            </div>
          </div>
        )}

        {openDrawer === 'paste' && (
          <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
            <p className="text-[11px] text-muted-foreground">
              One per line: <code className="font-mono text-foreground">Name, Class, Amount, Receipt No</code>
            </p>
            <textarea
              rows={3}
              aria-label="Paste students and receipt numbers"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={'Adaeze Okafor, JSS 2, 15000, WOF-041\nChidi Eze, Basic 5, 15000, WOF-042'}
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono text-foreground"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleBulkPaste}
                className="px-4 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-black"
              >
                Add Pasted Rows
              </button>
            </div>
          </div>
        )}

        {openDrawer === 'class_fees' && (
          <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-muted-foreground">Optional per-class fee overrides:</span>
              <button
                type="button"
                onClick={() => {
                  setClassPrices({});
                  savePricingPrefs(unitPrice, rillcodPct, showSplit, {});
                }}
                className="text-[10px] font-black text-rose-600 dark:text-rose-400 hover:underline"
              >
                Reset
              </button>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {QUICK_CLASSES.map((cls) => (
                <div key={cls}>
                  <label className="block text-[9px] font-black uppercase text-muted-foreground mb-0.5">{cls}</label>
                  <input
                    type="number"
                    aria-label={`Fee for ${cls}`}
                    min={0}
                    value={classPrices[cls] || ''}
                    onChange={(e) => {
                      const next = { ...classPrices, [cls]: e.target.value };
                      if (!e.target.value) delete next[cls];
                      setClassPrices(next);
                      savePricingPrefs(unitPrice, rillcodPct, showSplit, next);
                    }}
                    placeholder={unitPrice || 'Default'}
                    className="w-full px-2 py-1 rounded-md border border-border bg-background text-xs font-bold text-foreground"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {openDrawer === 'options' && (
          <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] font-black uppercase text-muted-foreground mb-1">Ref No. (optional)</label>
                <input
                  type="text"
                  aria-label="Document reference number"
                  value={docRefInput}
                  onChange={(e) => setDocRefInput(e.target.value)}
                  placeholder="Auto-generated"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-mono text-foreground"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-muted-foreground mb-1">Footer Note (optional)</label>
                <input
                  type="text"
                  aria-label="Note on printed collection sheet"
                  value={sheetNote}
                  onChange={(e) => setSheetNote(e.target.value)}
                  placeholder="e.g. Old-term arrears"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs text-foreground"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-muted-foreground mb-1">Blank Sheet Rows</label>
                <select
                  aria-label="Blank paper row count"
                  value={blankRowCount}
                  onChange={(e) => setBlankRowCount(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-bold text-foreground"
                >
                  <option value={15}>15 rows (1 page, spacious)</option>
                  <option value={25}>25 rows (1 page, standard)</option>
                  <option value={40}>40 rows (2 pages)</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-border/60 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-bold text-foreground">
                <input
                  type="checkbox"
                  checked={groupByClass}
                  onChange={(e) => setGroupByClass(e.target.checked)}
                  className="h-3.5 w-3.5 accent-teal-600"
                />
                <span>Group by Class</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-bold text-foreground">
                <input
                  type="checkbox"
                  checked={effectiveShowBottomSummary}
                  onChange={(e) => handleToggleBottomSummary(e.target.checked)}
                  className="h-3.5 w-3.5 accent-teal-600"
                />
                <span>Show Bottom Summary</span>
              </label>
              {entries.length > 0 && unitPrice && (
                <button
                  type="button"
                  onClick={applyUnitPriceToVisible}
                  className="px-2.5 py-1 rounded-lg border border-emerald-600/35 bg-emerald-500/10 text-[11px] font-black text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20"
                >
                  Apply Fee ({unitPrice}) to All Rows
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Fast Phone-First Add Row (Hidden in Master All-Terms Mode to keep workspace calm & uncrowded) */}
      {!showAllTermsView && (
        <div className="rounded-2xl border-2 border-teal-500/30 bg-teal-500/[0.03] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-teal-800 dark:text-teal-300">
                Quick Entry
              </span>
              {lastSavedAt && (
                <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                  ✓ Saved {lastSavedAt}
                </span>
              )}
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10px] font-bold text-muted-foreground">
              <input
                type="checkbox"
                aria-label="Auto-increment receipt number after adding student"
                checked={autoIncrementReceipt}
                onChange={(e) => setAutoIncrementReceipt(e.target.checked)}
                className="h-3 w-3 accent-teal-600"
              />
              <span>Auto +1 Receipt</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div ref={comboRef} className="sm:col-span-4 relative">
              <input
                ref={nameRef}
                type="text"
                aria-label="Student name"
                value={nameInput}
                onFocus={() => setShowSuggestions(true)}
                onChange={(e) => {
                  setNameInput(e.target.value);
                  setMatchedStudentId(null);
                  setHighlightedIdx(0);
                  setShowSuggestions(true);
                }}
                onKeyDown={(e) => {
                  if (showSuggestions && suggestions.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setHighlightedIdx((i) => (i + 1) % suggestions.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setHighlightedIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
                      return;
                    }
                    if (e.key === 'Escape') {
                      setShowSuggestions(false);
                      return;
                    }
                    if (e.key === 'Enter' && !matchedStudentId) {
                      e.preventDefault();
                      selectSuggestion(suggestions[highlightedIdx] ?? suggestions[0]);
                      return;
                    }
                  }
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddEntry();
                  }
                }}
                placeholder="Type student name (↑↓ + Enter to pick)…"
                className="w-full min-h-11 px-3 py-2 bg-card border border-border rounded-xl text-sm font-semibold text-foreground focus:outline-none focus:border-teal-600"
              />
              {showSuggestions && suggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-xl border border-border bg-card shadow-xl overflow-hidden divide-y divide-border">
                  {suggestions.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectSuggestion(s);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${idx === highlightedIdx ? 'bg-teal-500/15' : 'hover:bg-teal-500/10'
                        }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground truncate">{s.full_name}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {studentClassLabel(s) || 'No class'}
                          {s.existing_receipt_no ? ` · Rcpt: ${s.existing_receipt_no}` : ''}
                        </p>
                      </div>
                      <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-400">Select</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:contents">
              <div className="sm:col-span-2">
                {customClassMode ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      aria-label="Custom class or section"
                      value={classInput}
                      onChange={(e) => setClassInput(e.target.value)}
                      placeholder="Type class…"
                      className="w-full min-h-11 px-2.5 py-2 bg-card border border-teal-600 rounded-xl text-base sm:text-xs font-semibold text-foreground focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setCustomClassMode(false)}
                      aria-label="Switch back to class dropdown"
                      className="shrink-0 min-h-11 px-2 rounded-xl border border-border bg-card text-[10px] font-black text-muted-foreground hover:text-foreground"
                    >
                      List
                    </button>
                  </div>
                ) : (
                  <select
                    aria-label="Student class or section"
                    value={classInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__custom__') {
                        setCustomClassMode(true);
                        return;
                      }
                      setClassInput(val);
                      const fee = resolveFeeForClass(val);
                      if (fee > 0) setAmountInput(String(fee));
                    }}
                    className="w-full min-h-11 px-2.5 py-2 bg-card border border-border rounded-xl text-base sm:text-xs font-bold text-foreground focus:outline-none focus:border-teal-600"
                  >
                    <option value="">Select Class…</option>
                    {classInput &&
                      !STANDARD_GRADE_SET.has(classInput.toLowerCase()) &&
                      !extraSchoolClasses.some((c) => c.toLowerCase() === classInput.toLowerCase()) && (
                        <option value={classInput}>{classInput}</option>
                      )}
                    {GRADE_SECTIONS.map((sec) => (
                      <optgroup key={sec.id} label={sec.label}>
                        {sec.classes.map((cls) => (
                          <option key={cls} value={cls}>{cls}</option>
                        ))}
                      </optgroup>
                    ))}
                    {extraSchoolClasses.length > 0 && (
                      <optgroup label="School Classes">
                        {extraSchoolClasses.map((cls) => (
                          <option key={cls} value={cls}>{cls}</option>
                        ))}
                      </optgroup>
                    )}
                    <option value="__custom__">+ Other / Custom Class…</option>
                  </select>
                )}
              </div>
              <div className="sm:col-span-1">
                <input
                  type="number"
                  aria-label="Fee amount"
                  inputMode="numeric"
                  min={0}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="Amount"
                  className="w-full min-h-11 px-2 py-2 bg-card border border-border rounded-xl text-xs font-bold text-foreground focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="sm:col-span-2">
                <input
                  ref={receiptRef}
                  type="text"
                  aria-label="Student receipt number"
                  value={receiptInput}
                  onChange={(e) => setReceiptInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddEntry();
                    }
                  }}
                  placeholder="Receipt #"
                  className="w-full min-h-11 px-2.5 py-2 bg-card border border-border rounded-xl text-xs font-mono font-bold text-foreground focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="sm:col-span-2">
                <input
                  type="date"
                  aria-label="Date of payment"
                  value={paymentDateInput}
                  onChange={(e) => setPaymentDateInput(e.target.value)}
                  title="Date of Payment"
                  className="w-full min-h-11 px-2 py-2 bg-card border border-border rounded-xl text-xs font-semibold text-foreground focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>
            <div className="sm:col-span-1">
              <button
                type="button"
                onClick={() => handleAddEntry()}
                aria-label="Add student to collection sheet"
                className="w-full min-h-11 flex items-center justify-center gap-1 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs shadow-sm"
              >
                <PlusIcon className="w-4 h-4" />
                <span className="sm:hidden">Add Student</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Full-CRUD Editable Sheet (Single Term Mode only) */}
      {!showAllTermsView && entries.length > 0 && (
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-muted/30 border-b border-border">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-black text-foreground">
                {visibleEntries.length} Student{visibleEntries.length === 1 ? '' : 's'} · {fmtMoney(totals.totalAmount)}
              </span>
              {showSplit && totals.totalAmount > 0 && (
                <span className="text-[11px] font-bold text-teal-800 dark:text-teal-300">
                  (Rillcod {totals.rPct}%: {fmtMoney(totals.rillcodAmount)} · School: {fmtMoney(totals.schoolAmount)})
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="search"
                aria-label="Search entries in collection sheet"
                value={sheetSearch}
                onChange={(e) => setSheetSearch(e.target.value)}
                placeholder="Search…"
                className="w-28 sm:w-36 min-h-8 px-2.5 py-1 rounded-lg border border-border bg-background text-xs text-foreground"
              />
              <select
                aria-label="Sort student list"
                value={sortBy}
                onChange={(e) => {
                  const nextSort = e.target.value as typeof sortBy;
                  setSortBy(nextSort);
                  if (previewDoc?.mode === 'filled') openInlinePreview('filled', pdfDisplayMode, nextSort);
                }}
                className="min-h-8 px-2 py-1 rounded-lg border border-border bg-background text-xs font-bold text-foreground"
              >
                <option value="class_name">Class → Name</option>
                <option value="section_class">Section → Class</option>
                <option value="name_asc">Name (A–Z)</option>
                <option value="date_desc">Date (Newest)</option>
                <option value="date_asc">Date (Oldest)</option>
                <option value="amount_desc">Amount (High–Low)</option>
                <option value="receipt_asc">Receipt #</option>
              </select>
              <button
                type="button"
                onClick={handleSmartCleanSheet}
                title="Normalize class labels, clean names, match system records, remove duplicates & sort"
                className="inline-flex items-center gap-1 min-h-8 px-2.5 py-1 rounded-lg border border-violet-500/35 bg-violet-500/10 text-[11px] font-black text-violet-800 dark:text-violet-300 hover:bg-violet-500/20"
              >
                <SparklesIcon className="w-3.5 h-3.5" />
                Smart Clean
              </button>
              {missingReceiptCount > 0 && (
                <button
                  type="button"
                  onClick={() => setOnlyMissingReceipt((v) => !v)}
                  className={`min-h-8 px-2.5 py-1 rounded-lg text-[10px] font-black border ${onlyMissingReceipt
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30'
                    }`}
                >
                  No Rcpt ({missingReceiptCount})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const snapshot = [...entries];
                  persistEntries([]);
                  toast('Cleared all sheet entries', {
                    action: { label: 'Undo', onClick: () => persistEntries(snapshot) },
                  });
                }}
                className="min-h-8 px-2 text-[11px] font-black text-rose-600 dark:text-rose-400 hover:underline"
              >
                Clear
              </button>
            </div>
          </div>

          {/* Collapsible Batch Fill & Auto-Match Strip (Hidden until needed!) */}
          <details className="border-b border-border bg-teal-500/[0.03] px-3.5 py-2 text-xs">
            <summary className="cursor-pointer list-none select-none flex items-center justify-between text-[11px] font-black text-teal-900 dark:text-teal-300">
              <span>Batch Fill Receipts / Dates &amp; Class Filter</span>
              <span className="text-[10px] font-bold text-muted-foreground">Expand ▾</span>
            </summary>
            <div className="mt-2.5 pt-2.5 border-t border-border/60 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    aria-label="Starting receipt number for batch fill"
                    value={batchReceiptStart}
                    onChange={(e) => setBatchReceiptStart(e.target.value)}
                    placeholder="Start e.g. WOF-001"
                    className="w-32 px-2 py-1.5 rounded-md border border-border bg-card text-xs font-mono text-foreground"
                  />
                  <button
                    type="button"
                    onClick={handleBatchSequentialReceipts}
                    className="px-2.5 py-1.5 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-black uppercase"
                  >
                    Fill Receipts
                  </button>
                </div>
                <div className="inline-flex items-center gap-1">
                  <input
                    type="date"
                    aria-label="Batch payment date for all visible rows"
                    value={batchDate}
                    onChange={(e) => setBatchDate(e.target.value)}
                    className="px-2 py-1.5 rounded-md border border-border bg-card text-xs text-foreground"
                  />
                  <button
                    type="button"
                    onClick={handleBatchDateApply}
                    className="px-2.5 py-1.5 rounded-md border border-teal-600/35 bg-card hover:bg-teal-500/10 text-teal-800 dark:text-teal-300 text-[10px] font-black uppercase"
                  >
                    Set Date All
                  </button>
                </div>
                {unmatchedManualCount > 0 && systemStudents.length > 0 && (
                  <button
                    type="button"
                    onClick={autoMatchManualRows}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-violet-500/15 text-violet-800 dark:text-violet-300 text-[10px] font-black hover:bg-violet-500/25"
                  >
                    <SparklesIcon className="w-3 h-3" />
                    Auto-Match ({unmatchedManualCount})
                  </button>
                )}
              </div>
              {allClassGroups.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveClassFilter('')}
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${!activeClassFilter
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-card text-muted-foreground border-border'
                      }`}
                  >
                    All Classes ({entries.length})
                  </button>
                  {allClassGroups.map((grp) => (
                    <button
                      key={grp.classLabel}
                      type="button"
                      onClick={() => setActiveClassFilter(activeClassFilter === grp.classLabel ? '' : grp.classLabel)}
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${activeClassFilter === grp.classLabel
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-card text-foreground border-border'
                        }`}
                    >
                      {grp.classLabel} ({grp.studentCount})
                    </button>
                  ))}
                </div>
              )}
            </div>
          </details>

          <div className="divide-y divide-border max-h-[62vh] overflow-y-auto">
            {groupByClass && visibleClassGroups.length > 1
              ? visibleClassGroups.map((grp) => (
                <div key={grp.classLabel} className="divide-y divide-border">
                  <div className="flex items-center justify-between px-3.5 py-1.5 bg-teal-500/10 text-teal-900 dark:text-teal-200 text-[11px] font-black">
                    <span>{grp.classLabel}</span>
                    <span>
                      {grp.studentCount} · {fmtMoney(grp.totalAmount)}
                    </span>
                  </div>
                  {grp.rows.map((entry, idx) => renderEditableRow(entry, idx))}
                </div>
              ))
              : visibleEntries.map((entry, idx) => renderEditableRow(entry, idx))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-3.5 py-2">
            <span className="text-[11px] font-bold text-muted-foreground">
              Add more rows right here while editing:
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => addBlankRowsToCurrentSheet(1)}
                className="min-h-8 rounded-lg border border-primary/35 bg-primary/10 hover:bg-primary/15 px-3 py-1 text-xs font-black text-primary transition-colors"
              >
                + Add Row
              </button>
              <button
                type="button"
                onClick={() => addBlankRowsToCurrentSheet(5)}
                className="min-h-8 rounded-lg border border-border bg-card hover:bg-muted px-3 py-1 text-xs font-black text-foreground transition-colors"
              >
                + Add 5 Rows
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scalable All-Terms Master View (Calm, Uncrowded + Intelligent Term Checkboxes + Single/Split Toggle) */}
      {showAllTermsView && (
        <div className="rounded-2xl border-2 border-primary/35 bg-card overflow-hidden shadow-sm">
          <div className="p-3.5 bg-primary/10 border-b border-border space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-black text-foreground">
                  {allTermsTotalCount} Students · {fmtMoney(allTermsGrandAmount)}
                </span>
                <span className="rounded-full bg-card border border-border px-2 py-0.5 text-[10px] font-black text-muted-foreground">
                  {selectedTermBuckets.length} of {allSavedTermBuckets.length} Term{allSavedTermBuckets.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex rounded-lg border border-border bg-card p-0.5">
                  <button
                    type="button"
                    onClick={() => setSplitTermsByPage(false)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-black transition-colors ${!splitTermsByPage ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                  >
                    Single Doc
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitTermsByPage(true)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-black transition-colors ${splitTermsByPage ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                  >
                    Split by Page
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setSegregateByTerm((v) => !v)}
                  className={`min-h-8 px-2.5 py-1 rounded-lg border text-[11px] font-black transition-colors ${segregateByTerm
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  title="Segregate the document Term by Term (1st, 2nd, 3rd Term) with a Term Subtotal before the Grand Total"
                >
                  {segregateByTerm ? '✓ By Term' : 'By Term'}
                </button>
                <button
                  type="button"
                  onClick={() => setSegregateByYear((v) => !v)}
                  className={`min-h-8 px-2.5 py-1 rounded-lg border text-[11px] font-black transition-colors ${segregateByYear
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  title="Segregate register and document output year by year with session banners & subtotals"
                >
                  {segregateByYear ? '✓ By Year' : 'By Year'}
                </button>
                <button
                  type="button"
                  onClick={() => setSegregateBySection((v) => !v)}
                  className={`min-h-8 px-2.5 py-1 rounded-lg border text-[11px] font-black transition-colors ${segregateBySection
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  title="Divide each term into Primary, Junior Secondary (JNR), and Senior Secondary (SNR) bands in the document"
                >
                  {segregateBySection ? '✓ By Section' : 'By Section'}
                </button>
                <button
                  type="button"
                  onClick={() => setGroupOrder((v) => (v === 'term_section' ? 'section_term' : 'term_section'))}
                  className="min-h-8 px-2.5 py-1 rounded-lg border border-border bg-card text-[11px] font-black text-foreground hover:bg-muted transition-colors"
                  title="Choose which comes first in the document: Term then Section, or Section then Term"
                >
                  {groupOrder === 'term_section' ? 'Order: Term → Section' : 'Order: Section → Term'}
                </button>
                <select
                  aria-label="Summary sheet placement"
                  value={summaryPlacement}
                  onChange={(e) => setSummaryPlacement(e.target.value as typeof summaryPlacement)}
                  className="min-h-8 px-2 py-1 rounded-lg border border-border bg-background text-[11px] font-black text-foreground"
                  title="Choose how the Primary / JNR / SNR Term-by-Term Summary appears on print"
                >
                  <option value="embedded">Summary: Embedded</option>
                  <option value="separate_page">Summary: Separate Sheet</option>
                  <option value="summary_only">Summary Sheet Only</option>
                  <option value="none">No Summary Table</option>
                </select>
                <input
                  type="search"
                  aria-label="Search across all terms"
                  value={sheetSearch}
                  onChange={(e) => setSheetSearch(e.target.value)}
                  placeholder="Search…"
                  className="w-28 sm:w-36 min-h-8 px-2.5 py-1 rounded-lg border border-border bg-background text-xs text-foreground"
                />
                <select
                  aria-label="Sort master register"
                  value={sortBy}
                  onChange={(e) => {
                    const nextSort = e.target.value as typeof sortBy;
                    setSortBy(nextSort);
                    if (previewDoc?.mode === 'filled') openInlinePreview('filled', pdfDisplayMode, nextSort);
                  }}
                  className="min-h-8 px-2 py-1 rounded-lg border border-border bg-background text-xs font-bold text-foreground"
                >
                  <option value="class_name">Class → Name</option>
                  <option value="section_class">Section → Class</option>
                  <option value="name_asc">Name (A–Z)</option>
                  <option value="date_desc">Date (Newest)</option>
                  <option value="date_asc">Date (Oldest)</option>
                  <option value="amount_desc">Amount (High–Low)</option>
                  <option value="receipt_asc">Receipt #</option>
                </select>
              </div>
            </div>

            {/* Interactive Section Filter Pills (Primary / Secondary / JNR / SNR) — mirrors AI Import segmentation */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mr-0.5">Section:</span>
              {([
                { id: 'all' as const, label: 'All Sections' },
                { id: 'primary' as const, label: 'Primary' },
                { id: 'secondary' as const, label: 'Secondary (JNR+SNR)' },
                { id: 'junior_secondary' as const, label: 'JNR (JSS)' },
                { id: 'senior_secondary' as const, label: 'SNR (SSS)' },
              ]).map((opt) => (
                <button
                  key={`sec-flt-${opt.id}`}
                  type="button"
                  onClick={() => setSectionScope(opt.id)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-black transition-colors ${sectionScope === opt.id
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : 'border-border bg-card text-foreground hover:bg-muted'
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Workable Term × Section Summary: tap a count to filter that section, tap a term to open it for editing */}
            {selectedTermBuckets.length > 0 && (() => {
              const rowsFor = (b: (typeof selectedTermBuckets)[number]) => {
                let pC = 0, jC = 0, sC = 0, pA = 0, jA = 0, sA = 0;
                for (const r of b.rows) {
                  const a = Number(r.amount) || 0;
                  const sec = classifyBillingSection(r.class_label);
                  if (sec === 'senior_secondary') { sC++; sA += a; }
                  else if (sec === 'junior_secondary') { jC++; jA += a; }
                  else { pC++; pA += a; }
                }
                return { pC, jC, sC, pA, jA, sA };
              };
              const data = selectedTermBuckets.map((b) => ({ b, ...rowsFor(b) }));
              const tot = data.reduce((acc, d) => ({
                pC: acc.pC + d.pC, jC: acc.jC + d.jC, sC: acc.sC + d.sC,
                pA: acc.pA + d.pA, jA: acc.jA + d.jA, sA: acc.sA + d.sA,
              }), { pC: 0, jC: 0, sC: 0, pA: 0, jA: 0, sA: 0 });
              const cell = (c: number, a: number, sec: typeof sectionScope) => c > 0 ? (
                <button
                  type="button"
                  onClick={() => setSectionScope(sectionScope === sec ? 'all' : sec)}
                  className={`w-full rounded-md px-1.5 py-1 text-xs sm:text-sm font-bold tabular-nums transition-colors ${sectionScope === sec ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted'}`}
                  title="Tap to filter the register and document to this section"
                >
                  <strong>{c}</strong> · {fmtMoney(a)}
                </button>
              ) : <span className="text-muted-foreground">—</span>;
              return (
                <div className="overflow-x-auto rounded-xl border border-border bg-card">
                  <table className="w-full text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-muted/50 text-foreground">
                        <th className="px-2.5 py-2 text-left font-black">Session · Term</th>
                        <th className="px-2 py-2 text-center font-black">Primary</th>
                        <th className="px-2 py-2 text-center font-black">JNR</th>
                        <th className="px-2 py-2 text-center font-black">SNR</th>
                        <th className="px-2.5 py-2 text-right font-black">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {data.map((d) => (
                        <tr key={`sum-${d.b.key}`}>
                          <td className="px-2.5 py-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setAllTermsMode(false);
                                onChangeYear?.(d.b.year);
                                onChangeTerm?.(d.b.term);
                              }}
                              className="font-black text-primary hover:underline text-left"
                              title="Open this term for editing"
                            >
                              {d.b.label}
                            </button>
                          </td>
                          <td className="px-1 py-1 text-center">{cell(d.pC, d.pA, 'primary')}</td>
                          <td className="px-1 py-1 text-center">{cell(d.jC, d.jA, 'junior_secondary')}</td>
                          <td className="px-1 py-1 text-center">{cell(d.sC, d.sA, 'senior_secondary')}</td>
                          <td className="px-2.5 py-1.5 text-right font-black tabular-nums text-foreground">{d.b.rows.length} · {fmtMoney(d.b.totalAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-muted/50 font-black text-foreground border-t-2 border-border">
                        <td className="px-2.5 py-2">All selected</td>
                        <td className="px-1 py-2 text-center tabular-nums">{tot.pC > 0 ? `${tot.pC} · ${fmtMoney(tot.pA)}` : '—'}</td>
                        <td className="px-1 py-2 text-center tabular-nums">{tot.jC > 0 ? `${tot.jC} · ${fmtMoney(tot.jA)}` : '—'}</td>
                        <td className="px-1 py-2 text-center tabular-nums">{tot.sC > 0 ? `${tot.sC} · ${fmtMoney(tot.sA)}` : '—'}</td>
                        <td className="px-2.5 py-2 text-right tabular-nums">{allTermsTotalCount} · {fmtMoney(allTermsGrandAmount)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              );
            })()}

            {/* Year-by-Year Academic Session Filter Pills */}
            {availableYears.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mr-0.5">Session:</span>
                <button
                  type="button"
                  onClick={() => setYearFilter('all')}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-black transition-colors ${yearFilter === 'all'
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : 'border-border bg-card text-foreground hover:bg-muted'
                    }`}
                >
                  All Years ({allSavedTermBuckets.reduce((s, b) => s + b.rows.length, 0)})
                </button>
                {availableYears.map((yr) => {
                  const yrBuckets = allSavedTermBuckets.filter((b) => b.year === yr);
                  const yrCount = yrBuckets.reduce((s, b) => s + b.rows.length, 0);
                  const active = yearFilter === yr;
                  return (
                    <button
                      key={`yr-pill-${yr}`}
                      type="button"
                      onClick={() => {
                        setYearFilter(yr);
                        onChangeYear?.(yr);
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-black transition-colors ${active
                        ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                        : 'border-border bg-card text-foreground hover:bg-muted'
                        }`}
                    >
                      {yr}/{parseInt(yr, 10) + 1} ({yrBuckets.length}T · {yrCount})
                    </button>
                  );
                })}
              </div>
            )}

            {/* Intelligent Checkboxes: Pick Any Combination of Saved Terms & Years + Add New Term */}
            <div className="flex flex-wrap items-center gap-1.5">
              {yearFilteredBuckets.map((b) => {
                const checked = !excludedTermKeys.includes(b.key);
                return (
                  <label
                    key={`chk-${b.key}`}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-black transition-colors ${checked
                      ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                      }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTermBucket(b.key)}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    <span>{b.label} ({b.rows.length})</span>
                  </label>
                );
              })}
              {excludedTermKeys.length > 0 && (
                <button
                  type="button"
                  onClick={() => setExcludedTermKeys([])}
                  className="rounded-lg border border-border bg-card hover:bg-muted px-2.5 py-1 text-[11px] font-bold text-foreground transition-colors"
                >
                  Select All
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAddTermPicker((v) => !v)}
                className="rounded-lg border border-primary/40 bg-card hover:bg-primary/10 px-2.5 py-1 text-[11px] font-black text-primary transition-colors"
              >
                {showAddTermPicker ? 'Close' : '+ Add Term / Session'}
              </button>
              {allSavedTermBuckets.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllSavedRegisters}
                  className="rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/15 px-2.5 py-1 text-[11px] font-black text-rose-700 dark:text-rose-300 transition-colors"
                  title="Wipe all saved terms and stale settlement cache for this school so you can start completely fresh"
                >
                  Clear All Saved
                </button>
              )}
            </div>
            {showAddTermPicker && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-card p-2.5 text-xs">
                <span className="font-black text-foreground">Open / Start Term:</span>
                <select
                  aria-label="New term academic year"
                  value={newTermYear}
                  onChange={(e) => setNewTermYear(e.target.value)}
                  className="min-h-9 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-bold text-foreground"
                >
                  {[2023, 2024, 2025, 2026, 2027, 2028].map((y) => (
                    <option key={y} value={String(y)}>{y}/{y + 1}</option>
                  ))}
                </select>
                <select
                  aria-label="New term number"
                  value={newTermNum}
                  onChange={(e) => setNewTermNum(e.target.value as '1' | '2' | '3')}
                  className="min-h-9 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-bold text-foreground"
                >
                  <option value="1">1st Term</option>
                  <option value="2">2nd Term</option>
                  <option value="3">3rd Term</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddTermPicker(false);
                    setAllTermsMode(false);
                    onChangeYear?.(newTermYear);
                    onChangeTerm?.(newTermNum);
                    toast.success(`Switched to ${newTermYear}/${parseInt(newTermYear, 10) + 1} · ${newTermNum === '1' ? '1st' : newTermNum === '2' ? '2nd' : '3rd'} Term — add or import students here.`);
                  }}
                  className="min-h-9 rounded-lg bg-primary hover:bg-primary/90 px-3 py-1 text-xs font-black text-primary-foreground"
                >
                  Open Term →
                </button>
              </div>
            )}
          </div>

          <div className="divide-y divide-border max-h-[65vh] overflow-y-auto">
            {(segregateByYear ? selectedBucketsByYear : [{
              year: 'all',
              sessionLabel: '',
              buckets: selectedTermBuckets,
              studentCount: allTermsTotalCount,
              totalAmount: allTermsGrandAmount,
            }]).map((yearGroup) => (
              <div key={`yg-${yearGroup.year}`} className="divide-y divide-border/70">
                {segregateByYear && yearGroup.sessionLabel && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-primary/15 border-b border-primary/30 text-xs font-black text-foreground">
                    <span>{yearGroup.sessionLabel} ({yearGroup.buckets.length} Term{yearGroup.buckets.length === 1 ? '' : 's'})</span>
                    <span className="text-primary font-black">
                      {yearGroup.studentCount} Student{yearGroup.studentCount === 1 ? '' : 's'} · {fmtMoney(yearGroup.totalAmount)}
                    </span>
                  </div>
                )}
                {yearGroup.buckets.map((bucket) => {
                  const sortedBucketRows = sortPaymentRows(bucket.rows, sortBy);
                  return (
                    <div key={bucket.key} className="divide-y divide-border/70">
                      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-slate-900 text-white text-xs font-black">
                        <span>{bucket.label}</span>
                        <div className="flex items-center gap-2.5">
                          <span className="text-slate-200 font-bold">
                            {sortedBucketRows.length} Student{sortedBucketRows.length === 1 ? '' : 's'} · {fmtMoney(bucket.totalAmount)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setMasterAddBucketKey((prev) => (prev === bucket.key ? null : bucket.key));
                              if (!masterAddAmount && unitPrice) setMasterAddAmount(unitPrice);
                            }}
                            className="rounded-md bg-emerald-800 hover:bg-emerald-900 px-2 py-0.5 text-[10px] font-black text-white transition-colors"
                          >
                            {masterAddBucketKey === bucket.key ? 'Close Add' : '+ Add Student'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAllTermsMode(false);
                              onChangeYear?.(bucket.year);
                              onChangeTerm?.(bucket.term);
                            }}
                            className="rounded-md bg-white/15 hover:bg-white/25 px-2 py-0.5 text-[10px] font-black text-white transition-colors"
                          >
                            Edit Term
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTermBatch(bucket.year, bucket.term, bucket.label)}
                            title={`Delete ${bucket.label} batch (with Undo)`}
                            className="rounded-md bg-rose-500/25 hover:bg-rose-500/40 px-2 py-0.5 text-[10px] font-black text-rose-100 transition-colors"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                      {masterAddBucketKey === bucket.key && (
                        <div className="bg-primary/5 border-b border-primary/25 p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <input
                            type="text"
                            aria-label={`New student name for ${bucket.label}`}
                            value={masterAddName}
                            onChange={(e) => setMasterAddName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddRowToTermBucket(bucket.year, bucket.term, bucket.label);
                              }
                            }}
                            placeholder="Student full name…"
                            className="sm:col-span-4 min-h-10 rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm sm:text-xs font-bold text-foreground focus:border-primary focus:outline-none"
                          />
                          <select
                            aria-label={`Class for new student in ${bucket.label}`}
                            value={masterAddClass}
                            onChange={(e) => setMasterAddClass(e.target.value)}
                            className="sm:col-span-2 min-h-10 rounded-lg border border-border bg-card px-2 py-1.5 text-xs font-bold text-foreground"
                          >
                            {GRADE_SECTIONS.map((sec) => (
                              <optgroup key={sec.id} label={sec.label}>
                                {sec.classes.map((cls) => (
                                  <option key={cls} value={cls}>{cls}</option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                          <input
                            type="number"
                            min={0}
                            aria-label={`Amount for new student in ${bucket.label}`}
                            value={masterAddAmount}
                            onChange={(e) => setMasterAddAmount(e.target.value)}
                            placeholder="Amount"
                            className="sm:col-span-2 min-h-10 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-foreground"
                          />
                          <input
                            type="text"
                            aria-label={`Receipt number for new student in ${bucket.label}`}
                            value={masterAddReceipt}
                            onChange={(e) => setMasterAddReceipt(e.target.value)}
                            placeholder="Receipt #"
                            className="sm:col-span-2 min-h-10 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-mono font-bold text-foreground"
                          />
                          <div className="sm:col-span-2 flex items-center gap-1.5">
                            <input
                              type="date"
                              aria-label={`Payment date for new student in ${bucket.label}`}
                              value={masterAddDate}
                              onChange={(e) => setMasterAddDate(e.target.value)}
                              className="flex-1 min-w-0 min-h-10 rounded-lg border border-border bg-card px-1.5 py-1.5 text-xs font-semibold text-foreground"
                            />
                            <button
                              type="button"
                              onClick={() => handleAddRowToTermBucket(bucket.year, bucket.term, bucket.label)}
                              className="min-h-10 rounded-lg bg-primary hover:bg-primary/90 px-3 py-1.5 text-xs font-black text-primary-foreground shrink-0"
                            >
                              Add
                            </button>
                          </div>
                        </div>
                      )}
                      {sortedBucketRows.map((row, idx) => {
                        const isEditingThis =
                          masterEditingRow?.uid === row.uid &&
                          masterEditingRow.year === bucket.year &&
                          masterEditingRow.term === bucket.term;
                        if (isEditingThis) {
                          return (
                            <div key={`${bucket.key}-${row.uid}-${idx}`} className="bg-primary/5 p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                              <input
                                type="text"
                                aria-label="Edit student name"
                                value={masterEditingRow.full_name}
                                onChange={(e) => setMasterEditingRow({ ...masterEditingRow, full_name: e.target.value })}
                                className="sm:col-span-4 min-h-10 rounded-lg border border-primary bg-card px-2.5 py-1 text-sm sm:text-xs font-bold text-foreground focus:outline-none"
                              />
                              <select
                                aria-label="Edit student class"
                                value={masterEditingRow.class_label}
                                onChange={(e) => setMasterEditingRow({ ...masterEditingRow, class_label: e.target.value })}
                                className="sm:col-span-2 min-h-10 rounded-lg border border-border bg-card px-2 py-1 text-xs font-bold text-foreground"
                              >
                                {!STANDARD_GRADE_SET.has(masterEditingRow.class_label.toLowerCase()) && masterEditingRow.class_label && (
                                  <option value={masterEditingRow.class_label}>{masterEditingRow.class_label}</option>
                                )}
                                {GRADE_SECTIONS.map((sec) => (
                                  <optgroup key={sec.id} label={sec.label}>
                                    {sec.classes.map((cls) => (
                                      <option key={cls} value={cls}>{cls}</option>
                                    ))}
                                  </optgroup>
                                ))}
                              </select>
                              <input
                                type="number"
                                min={0}
                                aria-label="Edit amount"
                                value={masterEditingRow.amount}
                                onChange={(e) => setMasterEditingRow({ ...masterEditingRow, amount: e.target.value })}
                                className="sm:col-span-2 min-h-10 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold text-foreground"
                              />
                              <input
                                type="text"
                                aria-label="Edit receipt number"
                                value={masterEditingRow.receipt_no}
                                onChange={(e) => setMasterEditingRow({ ...masterEditingRow, receipt_no: e.target.value })}
                                placeholder="Receipt #"
                                className="sm:col-span-2 min-h-10 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-mono font-bold text-foreground"
                              />
                              <div className="sm:col-span-2 flex items-center gap-1">
                                <input
                                  type="date"
                                  aria-label="Edit payment date"
                                  value={masterEditingRow.payment_date}
                                  onChange={(e) => setMasterEditingRow({ ...masterEditingRow, payment_date: e.target.value })}
                                  className="min-w-0 flex-1 min-h-10 rounded-lg border border-border bg-card px-1.5 py-1 text-xs font-semibold text-foreground"
                                />
                                <button
                                  type="button"
                                  onClick={handleSaveMasterInlineEdit}
                                  className="min-h-10 rounded-lg bg-primary hover:bg-primary/90 px-2.5 py-1 text-xs font-black text-primary-foreground shrink-0"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setMasterEditingRow(null)}
                                  className="min-h-10 rounded-lg border border-border bg-card hover:bg-muted px-2 py-1 text-xs font-bold text-foreground shrink-0"
                                >
                                  ✕
                                </button>
                              </div>
                            </div>
                          );
                        }
                        return (
                          <div key={`${bucket.key}-${row.uid}-${idx}`} className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-muted/20">
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <span className="text-[11px] font-bold text-muted-foreground w-6 shrink-0">{idx + 1}.</span>
                              <span className="font-bold text-foreground truncate">{row.full_name}</span>
                              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-black text-foreground shrink-0">
                                {normalizeCollectionClass(row.class_label) || row.class_label || '—'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-xs shrink-0">
                              <span className="font-black text-foreground tabular-nums">{fmtMoney(row.amount)}</span>
                              <span className="font-mono font-bold text-muted-foreground">{row.receipt_no || '—'}</span>
                              <span className="text-[11px] text-muted-foreground">{row.payment_date ? formatPaymentDateShort(row.payment_date) : '—'}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setMasterEditingRow({
                                    year: bucket.year,
                                    term: bucket.term,
                                    uid: row.uid,
                                    full_name: row.full_name,
                                    class_label: normalizeCollectionClass(row.class_label) || row.class_label || '',
                                    amount: String(row.amount || ''),
                                    receipt_no: row.receipt_no || '',
                                    payment_date: row.payment_date || '',
                                  })
                                }
                                className="rounded-md border border-border bg-card hover:bg-muted px-2 py-0.5 text-[10px] font-black text-foreground transition-colors"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveRowFromTermBucket(bucket.year, bucket.term, row.uid, row.full_name)}
                                aria-label={`Remove ${row.full_name} from ${bucket.label}`}
                                className="p-1 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                              >
                                <TrashIcon className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Clean Mobile-First Print, Preview & Export Bar (Theme-Aware CTAs) */}
      <div className="rounded-2xl border border-border bg-card p-3.5 shadow-sm space-y-2.5">
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => printSheet('filled', false)}
            disabled={(allTermsMode ? allTermsTotalCount : visibleEntries.length) === 0}
            className="w-full sm:w-auto inline-flex min-h-11 items-center justify-center gap-2 px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground text-xs font-black uppercase tracking-wider shadow-sm transition-colors"
          >
            <PrinterIcon className="w-4 h-4" />
            {allTermsMode
              ? `Print Master ${docRole === 'billing_statement' ? 'Statement' : 'Register'} (${allTermsTotalCount})`
              : `Print ${docRole === 'billing_statement' ? 'Statement' : 'Schedule'} (${visibleEntries.length})`}
          </button>
          <div className="grid grid-cols-2 sm:flex items-center gap-2">
            <button
              type="button"
              onClick={() => openInlinePreview((allTermsMode ? allTermsTotalCount : visibleEntries.length) > 0 ? 'filled' : 'blank')}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-border bg-background hover:bg-muted text-xs font-bold text-foreground transition-colors"
            >
              <EyeIcon className="w-4 h-4" /> Preview
            </button>
            {onSheetPrinted && (
              <button
                type="button"
                onClick={() => {
                  const activeCount = allTermsMode ? allTermsTotalCount : visibleEntries.length;
                  if (activeCount === 0) {
                    toast.error('Add at least one student row first.');
                    return;
                  }
                  const { html, docRef, amount, studentCount } = buildSheetHtml('filled', false, false);
                  onSheetPrinted({
                    ref: editingRef || docRef,
                    amount,
                    studentCount,
                    html,
                    entries: allTermsMode ? selectedTermBuckets.flatMap((b) => b.rows) : entries,
                    termSummary: allTermsMode ? `Master Register (${selectedTermBuckets.length} Terms)` : undefined,
                  });
                  toast.success(editingRef ? `Updated ${editingRef} in the Document Vault.` : `Saved ${docRef} to the Document Vault.`);
                }}
                disabled={(allTermsMode ? allTermsTotalCount : visibleEntries.length) === 0}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-primary/40 bg-primary/10 hover:bg-primary/15 disabled:opacity-40 text-primary text-xs font-black transition-colors"
              >
                {editingRef ? 'Update Vault' : 'Save Vault'}
              </button>
            )}
          </div>
          {onOpenSettlement && (
            <button
              type="button"
              onClick={handleBridgeToSettlement}
              disabled={(allTermsMode ? allTermsTotalCount : visibleEntries.length) === 0}
              className="w-full sm:w-auto inline-flex min-h-11 items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-primary/40 bg-primary/10 hover:bg-primary/15 disabled:opacity-40 text-primary text-xs font-black transition-colors"
              title="Link these exact counts directly into the Split & Settlement sheet"
            >
              <span>Split &amp; Settlement →</span>
            </button>
          )}
          <div className="flex items-center gap-1.5 w-full sm:w-auto sm:ml-auto">
            <select
              aria-label="Choose export format"
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value as typeof exportFormat)}
              className="flex-1 sm:flex-initial min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground focus:outline-none focus:border-primary"
            >
              <option value="pdf">PDF (.pdf)</option>
              <option value="docx">Word (.docx)</option>
              <option value="xlsx">Excel (.xlsx)</option>
              <option value="whatsapp">WhatsApp Summary</option>
            </select>
            <button
              type="button"
              disabled={(allTermsMode ? allTermsTotalCount : visibleEntries.length) === 0}
              onClick={() => {
                if (exportFormat === 'pdf') void handleExportPdf();
                else if (exportFormat === 'docx') handleExportDoc();
                else if (exportFormat === 'xlsx') handleExportXlsx();
                else handleCopySummary();
              }}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground text-xs font-black shadow-sm transition-colors shrink-0"
            >
              <span>Export</span>
            </button>
          </div>
        </div>
      </div>

      {/* Inline PDF Preview Pane (Responsive Fit-to-Width with Zoom & Pan on Phones & Tablets) */}
      {previewDoc && (
        <div ref={previewSectionRef} className="rounded-2xl border-2 border-primary/35 bg-card overflow-hidden shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 bg-primary/10 border-b border-border">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="text-xs font-black text-foreground truncate">
                {allTermsMode && selectedTermBuckets.length > 0
                  ? `Master Register (${selectedTermBuckets.length} Term${selectedTermBuckets.length === 1 ? '' : 's'} · ${allTermsTotalCount} Students)`
                  : previewDoc.title}
              </span>
              {allSavedTermBuckets.length > 1 && previewDoc.mode === 'filled' && (
                <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-[11px] font-black">
                  <button
                    type="button"
                    onClick={() => setAllTermsMode(true)}
                    className={`px-2 py-0.5 rounded-md transition-colors ${allTermsMode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                  >
                    All Terms ({allSavedTermBuckets.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllTermsMode(false)}
                    className={`px-2 py-0.5 rounded-md transition-colors ${!allTermsMode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                  >
                    Single Term
                  </button>
                </div>
              )}
              {allTermsMode && availableYears.length > 1 && previewDoc.mode === 'filled' && (
                <select
                  aria-label="Filter preview by academic year"
                  value={yearFilter}
                  onChange={(e) => {
                    const nextYr = e.target.value;
                    setYearFilter(nextYr);
                    if (nextYr !== 'all') onChangeYear?.(nextYr);
                  }}
                  className="min-h-7 rounded-lg border border-border bg-card px-2 py-0.5 text-[11px] font-black text-foreground"
                >
                  <option value="all">All Years</option>
                  {availableYears.map((yr) => (
                    <option key={`pv-yr-${yr}`} value={yr}>{yr}/{parseInt(yr, 10) + 1}</option>
                  ))}
                </select>
              )}
              {allTermsMode && previewDoc.mode === 'filled' && (
                <>
                  <select
                    aria-label="Filter preview by section"
                    value={sectionScope}
                    onChange={(e) => setSectionScope(e.target.value as typeof sectionScope)}
                    className="min-h-7 rounded-lg border border-border bg-card px-2 py-0.5 text-[11px] font-black text-foreground"
                  >
                    <option value="all">All Sections</option>
                    <option value="primary">Primary</option>
                    <option value="secondary">Secondary (JNR+SNR)</option>
                    <option value="junior_secondary">JNR (JSS)</option>
                    <option value="senior_secondary">SNR (SSS)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setSegregateByTerm((v) => !v)}
                    className={`rounded-lg border px-2 py-0.5 text-[11px] font-black transition-colors ${segregateByTerm
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                      }`}
                  >
                    {segregateByTerm ? '✓ By Term' : 'By Term'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSegregateByYear((v) => !v)}
                    className={`rounded-lg border px-2 py-0.5 text-[11px] font-black transition-colors ${segregateByYear
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                      }`}
                  >
                    {segregateByYear ? '✓ By Year' : 'By Year'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSegregateBySection((v) => !v)}
                    className={`rounded-lg border px-2 py-0.5 text-[11px] font-black transition-colors ${segregateBySection
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                      }`}
                  >
                    {segregateBySection ? '✓ By Section' : 'By Section'}
                  </button>
                </>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  try {
                    const frameWin = previewIframeRef.current?.contentWindow;
                    if (frameWin) {
                      frameWin.focus();
                      frameWin.print();
                      return;
                    }
                  } catch { /* fall through */ }
                  const w = window.open('', '_blank', 'width=940,height=820');
                  if (w) {
                    w.document.open();
                    w.document.write(livePreviewHtml || previewDoc.html);
                    w.document.close();
                    setTimeout(() => w.print(), 350);
                  } else {
                    toast.info('Use browser Share → Print / Save as PDF.');
                  }
                }}
                className="inline-flex min-h-10 sm:min-h-8 items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-black transition-colors"
              >
                <PrinterIcon className="w-3.5 h-3.5" /> Print / PDF
              </button>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                aria-label="Close preview"
                className="inline-flex min-h-10 sm:min-h-8 items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 text-xs font-black transition-colors"
              >
                <XMarkIcon className="w-3.5 h-3.5" /> Close
              </button>
            </div>
          </div>
          <div className="p-2 sm:p-4 bg-slate-100 dark:bg-slate-950/70">
            <ScaledIframePreview html={livePreviewHtml || previewDoc.html} label={previewDoc.title} baseWidth={820} minHeight={980} />
          </div>
          <iframe
            ref={previewIframeRef}
            srcDoc={livePreviewHtml || previewDoc.html}
            title={`${previewDoc.title} print frame`}
            style={{ position: 'fixed', width: 1, height: 1, opacity: 0, pointerEvents: 'none', border: 'none' }}
          />
        </div>
      )}
    </div>
  );
}
