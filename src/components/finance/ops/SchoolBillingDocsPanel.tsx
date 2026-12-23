'use client';

/**
 * SchoolBillingDocsPanel
 *
 * Generates two official billing documents for partner schools:
 *
 * 1. Payment Register — for schools where students pay to the school account
 *    and the school then pays Rillcod (e.g. Word of Faith). Shows per-student
 *    name, class, amount, receipt number, and date of payment.
 *
 * 2. Attendance Billing Roster — for schools billed based on attendance.
 *    Shows students who attended class sessions within a date range so the
 *    school can calculate and remit based on the agreed rate/percentage.
 *
 * After generating an Attendance Roster, the panel offers a one-click flow
 * to create a matching school invoice pre-filled with the computed total.
 * Recent documents are archived server-side (localStorage is offline fallback).
 */

import { printHtml } from '@/lib/print/print-document';
import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { financeStore } from '@/lib/finance/workspace-sync';
import { useAuth } from '@/contexts/auth-context';
import { brandContact } from '@/config/brand';
import {
  PrinterIcon, DocumentTextIcon, ArrowPathIcon, BuildingOfficeIcon,
  CheckCircleIcon, ClockIcon, PlusIcon, XMarkIcon, SparklesIcon,
} from '@/lib/icons';
import { deriveSchoolPricingFromInvoice } from '@/lib/billing/derive-school-pricing';
import { liveSchoolTermRef, buildSchoolTermMetadata, schoolSessionDisplay } from '@/lib/finance/school-term';
import { academicYearOptions, periodStartYear } from '@/lib/reports/academic-period';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { classifyBillingSection,
  buildClassSummaryTableHtml,
  groupBillingRowsByClass,
  matchesClassFilter,
  nextSequentialReceiptNo,
  normalizeCollectionClass,
} from '@/lib/billing/class-grouping';
import { ManualCollectionSheetPanel, type ManualSheetEntry } from './ManualCollectionSheetPanel';
import { FinanceWorkspaceSyncBar } from './FinanceWorkspaceSyncBar';
import { registerRole, deriveDocCoverage, type DocCoverage } from '@/lib/billing/doc-coverage';
import { joinPrintableDocuments, prepareSavedDocument } from '@/lib/billing/join-documents';
import { SpecialSettlementSheetPanel, type SettlementConfig, type SettlementSourceAudit } from './SpecialSettlementSheetPanel';
import { ScaledIframePreview } from './ScaledIframePreview';
import { AiFinanceBatchImportModal, type AiPreloadRow } from './AiFinanceBatchImportModal';
import { BillingArchiveList } from './BillingArchiveList';
import { downloadStructuredDocx, downloadStructuredPdf, downloadXlsxWorkbook } from '@/lib/billing/office-export';
import { normalizePaymentDate, parseMoneyCell } from '@/lib/finance/parse-payment-upload';

type DocType = 'payment_register' | 'attendance_roster' | 'billing_statement' | 'fee_slips' | 'manual_sheet' | 'settlement_pack';
const DOCS_STORAGE_KEY = 'rillcod_billing_docs_recent';
const LIVE_SCHOOL_TERM = liveSchoolTermRef();
const YEAR_OPTIONS = academicYearOptions().map((p) => periodStartYear(p)).filter(Boolean);

/** Canonical titles — used in the app UI and every printable HTML header. */
const DOC_META: Record<DocType, {
  code: string;
  title: string;
  short: string;
  subtitle: string;
  emoji: string;
  uiTone: string;
}> = {
  payment_register: {
    code: 'PR',
    title: 'Student Receipt Register',
    short: 'Receipt Register',
    subtitle: 'Internal student-by-student receipt & payment log',
    emoji: '📋',
    uiTone: 'emerald',
  },
  attendance_roster: {
    code: 'AR',
    title: 'Attendance Billing Sheet',
    short: 'Attendance Sheet',
    subtitle: 'Sessions attended × rate — ready to bill or invoice',
    emoji: '📅',
    uiTone: 'sky',
  },
  billing_statement: {
    code: 'SBS',
    title: 'School Account Statement',
    short: 'Account Statement',
    subtitle: 'Student list, receipts, totals & bank payment details',
    emoji: '🏫',
    uiTone: 'violet',
  },
  fee_slips: {
    code: 'SFS',
    title: 'Student Fee Slips',
    short: 'Fee Slips',
    subtitle: 'One printable fee slip per student for parents',
    emoji: '🗂',
    uiTone: 'fuchsia',
  },
  manual_sheet: {
    code: 'CS',
    title: 'Fee Collection Schedule',
    short: 'Collection Schedule',
    subtitle: 'Batch receipts, off-system/ex-students, AI file import & blank pen sheet',
    emoji: '✍️',
    uiTone: 'teal',
  },
  settlement_pack: {
    code: 'SET',
    title: 'Term Settlement',
    short: 'Settlement',
    subtitle: 'Term 1–3 partner split, optional facilities deduction & school share',
    emoji: '🏛️',
    uiTone: 'indigo',
  },
};

interface School {
  id: string;
  name: string;
  rillcod_quota_percent?: number | null;
  commission_rate?: number | null;
}
interface StudentRow {
  id: string;
  full_name: string;
  section_class: string | null;
  grade: string | null;
  email: string | null;
  session_status?: string;
}
interface InvoiceRow {
  portal_user_id: string | null;
  amount: number;
  currency: string;
  status: string;
  due_date: string | null;
}
interface ReceiptRow {
  id: string;
  receipt_number: string;
  amount: number;
  issued_at: string;
  portal_user_id: string | null;
  metadata?: { payment_method?: string } | null;
}

/**
 * Shared print CSS for school billing docs — clean, focused, executive layout.
 * Compact single header, 1-line meta strip, breathable table, unified totals.
 */
function printDocCss(opts: {
  accent: string;
  accentSoft?: string;
  pageSize?: 'A4 portrait' | 'A4 landscape';
  watermark?: string;
  footerRef?: string;
}) {
  const accent = opts.accent.replace(/^#/, '');
  const soft = (opts.accentSoft || `${accent}14`).replace(/^#/, '');
  const pageSize = opts.pageSize || 'A4 portrait';
  const safeFooter = (opts.footerRef || BRAND.name).replace(/["'\\]/g, '');
  return `
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:auto;width:100%}
body{font-family:'Segoe UI',system-ui,-apple-system,Arial,sans-serif;background:#fff;color:#0f172a;padding:12px 14px;font-size:11.5px;line-height:1.34;display:block;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-variant-numeric:tabular-nums}
@page{
  size:${pageSize};
  margin:8mm 9mm 11mm 9mm;
  @bottom-left{content:"${safeFooter}";font-family:'Segoe UI',Arial,sans-serif;font-size:8pt;color:#475569;font-weight:700}
  @bottom-right{content:"Page " counter(page) " of " counter(pages);font-family:'Segoe UI',Arial,sans-serif;font-size:8pt;color:#0f172a;font-weight:800}
}
@media print{
  html,body{width:100% !important;height:auto !important;margin:0 !important;padding:0 !important;overflow:visible !important;display:block !important}
  .no-print{display:none !important}
  .keep{break-inside:avoid;page-break-inside:avoid}
  .header,.meta-strip,.kpi-strip,.summary-bar,.footer,.note,.total-bar,.total-box,.brand-foot{break-inside:avoid;page-break-inside:avoid}
  .inv-block,.pay-section,.after-table,.class-summary-section{break-inside:auto !important;page-break-inside:auto !important}
  thead{display:table-header-group}
  thead tr{background:#f1f5f9 !important;color:#0f172a !important}
  thead th{color:#0f172a !important;border:1.25px solid #0f172a !important;padding:6.5px 7px !important}
  tfoot{display:table-row-group}
  tr{break-inside:avoid;page-break-inside:avoid}
  tr.class-band{break-after:avoid;page-break-after:avoid}
  table{width:100% !important;break-inside:auto !important;page-break-inside:auto !important;border-collapse:collapse}
  tbody td{padding:5.5px 7px !important}
  .summary-bar,.kpi-strip{overflow:visible !important}
}
.after-table{margin-top:12px;padding-top:4px;break-inside:avoid;page-break-inside:avoid}
.header{display:flex;align-items:center;justify-content:space-between;gap:14px;border-top:4px solid #${accent};border-bottom:2px solid #94a3b8;padding:10px 0 10px 0;margin-bottom:10px}
.logo-block{display:flex;align-items:center;gap:12px;min-width:0}
.logo{width:48px;height:48px;object-fit:contain;flex-shrink:0}
.org-name{font-size:18px;font-weight:900;color:#${accent};letter-spacing:-0.2px;line-height:1.15}
.org-sub{font-size:10.5px;color:#475569;font-weight:600;margin-top:2px}
.doc-badge{text-align:right;flex-shrink:0}
.doc-title{font-size:16px;font-weight:900;color:#0f172a;text-transform:uppercase;letter-spacing:0.4px}
.doc-meta-line{font-size:11px;color:#334155;font-weight:600;margin-top:3px}
.doc-ref{font-family:monospace;font-weight:900;color:#${accent}}
.meta-strip{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 14px;padding:8px 12px;margin-bottom:10px;background:#${soft};border:1.5px solid #${accent}33;border-left:4px solid #${accent};border-radius:5px;font-size:11.5px;color:#1e293b}
.meta-strip strong{color:#0f172a;font-weight:900}
.kpi-strip{display:flex;flex-wrap:wrap;align-items:stretch;gap:0;margin-bottom:11px;border:1.5px solid #94a3b8;border-radius:6px;background:#fff}
.kpi-item{flex:1;min-width:110px;padding:8px 11px;border-right:1px solid #cbd5e1}
.kpi-item:last-child{border-right:none}
.kpi-item.accent{background:#${accent};color:#fff;border-radius:0 4px 4px 0}
.kpi-lbl{font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.4px;color:#475569}
.kpi-item.accent .kpi-lbl{color:rgba(255,255,255,0.9)}
.kpi-val{font-size:15.5px;font-weight:900;color:#0f172a;margin-top:2px;white-space:nowrap}
.kpi-item.accent .kpi-val{color:#fff}
.kpi-bar{height:5px;border-radius:99px;background:#e2e8f0;margin-top:5px;overflow:hidden}
.kpi-bar-fill{height:100%;border-radius:99px;background:#${accent}}
.badge-pill{display:inline-block;padding:2.5px 9px;border-radius:999px;font-size:10px;font-weight:800;letter-spacing:0.25px;white-space:nowrap}
.badge-paid{background:#d1fae5;color:#065f46;border:1px solid #a7f3d0}
.badge-sent{background:#fef3c7;color:#92400e;border:1px solid #fde68a}
.badge-pending{background:#f1f5f9;color:#334155;border:1px solid #cbd5e1}
table{width:100%;border-collapse:collapse;font-size:12px;table-layout:auto;margin-bottom:8px}
thead tr{background:#${accent};color:#fff}
thead th{padding:8px 8px;text-align:left;font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.35px;vertical-align:middle;white-space:nowrap;border:1px solid #${accent}}
tbody tr{border-bottom:1px solid #94a3b8}
tbody tr:nth-child(even){background:#f8fafc}
tbody td{padding:7px 8px;color:#0f172a;font-weight:600;vertical-align:middle;word-wrap:break-word;overflow-wrap:break-word;border-left:1px solid #cbd5e1;border-right:1px solid #cbd5e1}
.num-cell{white-space:nowrap;font-variant-numeric:tabular-nums;font-weight:700}
.summary-bar{margin-top:11px;display:flex;flex-wrap:wrap;align-items:stretch;border:1.5px solid #${accent};border-radius:6px;background:#${soft}}
.sum-cell{flex:1;min-width:115px;padding:9px 12px;text-align:center;border-right:1px solid #${accent}33}
.sum-cell:last-child{border-right:none}
.sum-cell.highlight{background:#${accent};color:#fff}
.sum-lbl{font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.4px;color:#475569}
.sum-cell.highlight .sum-lbl{color:rgba(255,255,255,0.9)}
.sum-val{font-size:16px;font-weight:900;color:#0f172a;margin-top:2px}
.sum-cell.highlight .sum-val{color:#fff}
.footer{margin-top:24px;border-top:1.5px solid #94a3b8;padding-top:12px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;font-size:11px;color:#334155}
.sig-box{text-align:center}
.sig-line{border-bottom:1.5px solid #0f172a;height:40px;margin-bottom:5px}
.sig-label{font-size:10.5px;color:#1e293b;text-transform:uppercase;font-weight:800;letter-spacing:0.35px}
.note{margin-top:10px;background:#fffbeb;border:1.5px solid #fcd34d;border-radius:6px;padding:9px 12px;font-size:11px;color:#78350f;font-weight:600}
.brand-foot{margin-top:10px;font-size:9.5px;color:#64748b;text-align:center;font-weight:600}
${opts.watermark || ''}
`.trim();
}

/** Canonical Rillcod contact block — sourced from brandContact. */
const BRAND = {
  name: brandContact.legalName,
  tagline: brandContact.tagline.replace(/&/g, '&amp;'),
  web: brandContact.web,
  email: brandContact.email,
  phone: brandContact.phone,
  phoneShort: brandContact.phoneShort,
  address: brandContact.address,
  siteUrl: brandContact.siteUrl,
} as const;

function brandOrgBlock() {
  return `<div class="org-name">${BRAND.name}</div>
    <div class="org-sub">${BRAND.web} &nbsp;·&nbsp; ${BRAND.email} &nbsp;·&nbsp; ${BRAND.phone}</div>`;
}

function brandFooterContact(docRef: string) {
  return `<div class="brand-foot keep">${BRAND.name} · Ref: ${docRef} · ${BRAND.address}</div>`;
}

/** 3-column signature strip matching invoice/receipt HTML. */
function brandSigFooter(leftLabel: string, centerLabel = 'School Representative Signature &amp; Stamp') {
  return `<div class="footer keep">
  <div class="sig-box"><div class="sig-line"></div><div class="sig-label">${leftLabel}</div></div>
  <div class="sig-box"><div class="sig-line"></div><div class="sig-label">${centerLabel}</div></div>
  <div class="sig-box"><div class="sig-line"></div><div class="sig-label">Date</div></div>
</div>`;
}

function DocsLbl({ children }: { children: React.ReactNode }) {
  return (
    <label className="block text-[10px] font-black text-muted-foreground uppercase tracking-widest mb-1">
      {children}
    </label>
  );
}

function DocsInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className="w-full min-h-11 px-3 py-2 bg-card border border-border text-base sm:text-sm rounded-xl focus:outline-none focus:border-primary"
    />
  );
}

/**
 * Class levels in teaching order, so a billing document reads the way a school
 * reads its register rather than alphabetically, where Basic 10 would precede
 * Basic 2 and JSS would sit above Nursery.
 */
const GRADE_ORDER = [
  'Nursery 1', 'Nursery 2', 'Nursery 3',
  'Basic 1', 'Basic 2', 'Basic 3', 'Basic 4', 'Basic 5', 'Basic 6',
  'JSS 1', 'JSS 2', 'JSS 3',
  'SS 1', 'SS 2', 'SS 3',
] as const;

function gradeRank(grade: string | null | undefined): number {
  const i = GRADE_ORDER.indexOf(String(grade ?? '').trim() as (typeof GRADE_ORDER)[number]);
  // Anything unrecognised, including a learner with no class level, sorts last
  // rather than silently jumping to the top of a billing register.
  return i === -1 ? GRADE_ORDER.length : i;
}

/** Keep only the chosen class level, then order by level and name. */
function byGrade<T extends { grade?: string | null; name?: string; full_name?: string }>(
  rows: T[],
  gradeFilter: string,
): T[] {
  const kept = gradeFilter
    ? rows.filter((r) => String(r.grade ?? '').trim() === gradeFilter)
    : rows;
  return [...kept].sort((a, b) => {
    const byLevel = gradeRank(a.grade) - gradeRank(b.grade);
    if (byLevel !== 0) return byLevel;
    return String(a.name ?? a.full_name ?? '').localeCompare(String(b.name ?? b.full_name ?? ''));
  });
}

function DocsSelect({ children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className="w-full min-h-11 px-3 py-2 bg-card border border-border text-base sm:text-sm rounded-xl focus:outline-none focus:border-primary"
    >
      {children}
    </select>
  );
}

interface BankAccount {
  id: string;
  bank_name: string;
  account_name: string;
  account_number: string;
  account_type: string;
  label: string;
  payment_note: string | null;
}

interface LinkedInvoice {
  id: string;
  invoice_number: string;
  amount: number;
  currency: string;
  status: string;
  items: Array<{ description?: string; quantity?: number; unit_price?: number; total?: number }>;
  metadata?: { term_label?: string; academic_year?: number; term_number?: number; payment_method?: string } | null;
}

interface RosterResult {
  total: number | null;
  studentCount: number;
  docRef: string;
  rate: number | null;
}

interface BillingEntrySnapshot {
  docType: DocType;
  schoolId: string;
  schoolName?: string;
  academicYear: string;
  termNumber: string;
  currency: string;
  flatRate: string;
  sessionRate: string;
  dateFrom: string;
  dateTo: string;
  gradeFilter: string;
  selectedClassId: string;
  includeHistorical: boolean;
  currentSessionOnly: boolean;
  billStyle: 'payment' | 'attendance';
  printMode: 'combined' | 'individual' | 'preview';
  showColSection: boolean;
  showColReceipt: boolean;
  showColDate: boolean;
  showColStatus: boolean;
  groupPdfByClass: boolean;
  showBottomSummary?: boolean;
  showDocSplit: boolean;
  docRillcodPct: string;
  manualDocRef: string;
  blankFillLines: boolean;
  manualReceipts: Record<string, { receiptNo: string; datePaid?: string; amount?: string }>;
  recipientEmail?: string;
  settlementConfig?: SettlementConfig;
  manualSheetEntries?: ManualSheetEntry[];
}

interface RecentDoc {
  ref: string;
  type: DocType;
  school: string;
  schoolId?: string;
  term: string;
  academicYear?: string;
  termNumber?: string;
  amount?: number;
  currency?: string;
  invoiceNumber?: string;
  studentCount?: number;
  date: string;
  updatedAt?: string;
  archiveId?: string;
  /** True when full printable HTML is stored in the archive. */
  hasHtml?: boolean;
  /** True when full form inputs + receipts are saved for 1-click recall. */
  hasSnapshot?: boolean;
  archived?: boolean;
  /** Section + terms this document covers (settlement packs and SBS sheets). */
  coverage?: DocCoverage | null;
  /** Refs of the documents that replaced this archived copy. */
  replacedBy?: string[];
  entrySnapshot?: BillingEntrySnapshot;
}

function parseSessionFromTermLabel(label?: string | null): { academicYear?: string; termNumber?: string } {
  const text = String(label || '');
  if (!text) return {};
  const yearMatch = text.match(/\b(20\d{2})\b/);
  let termNumber: string | undefined;
  if (/\b(1st|first|term\s*1)\b/i.test(text)) termNumber = '1';
  else if (/\b(2nd|second|term\s*2)\b/i.test(text)) termNumber = '2';
  else if (/\b(3rd|third|term\s*3)\b/i.test(text)) termNumber = '3';
  return {
    academicYear: yearMatch?.[1],
    termNumber,
  };
}

/** One saved document as the archive API returns it. */
function toRecentDoc(d: any): RecentDoc {
  const variant = d.metadata?.variant;
  const type = (variant === 'fee_slips' || variant === 'manual_sheet' || variant === 'settlement_pack' ? variant : d.doc_type) as DocType;
  const termText = d.term_label ?? d.period_label ?? '';
  const parsed = parseSessionFromTermLabel(termText);
  const snap = d.metadata?.entry_snapshot && typeof d.metadata.entry_snapshot === 'object'
    ? (d.metadata.entry_snapshot as BillingEntrySnapshot)
    : undefined;
  return {
    ref: d.doc_ref,
    type,
    school: d.school_name ?? '',
    schoolId: d.school_id ?? undefined,
    term: termText,
    academicYear: d.metadata?.academic_year || snap?.academicYear || parsed.academicYear,
    termNumber: d.metadata?.term_number || snap?.termNumber || parsed.termNumber,
    amount: d.amount != null ? Number(d.amount) : undefined,
    currency: d.currency ?? 'NGN',
    invoiceNumber: d.invoice_number ?? undefined,
    studentCount: d.student_count != null ? Number(d.student_count) : undefined,
    date: d.created_at,
    updatedAt: typeof d.metadata?.updated_at === 'string' ? d.metadata.updated_at : undefined,
    archiveId: d.id,
    hasHtml: Boolean(d.metadata?.has_html) || Boolean(d.html_body) || Boolean(d.metadata?.html),
    hasSnapshot: Boolean(snap),
    archived: d.metadata?.archived === true,
    coverage: deriveDocCoverage(d),
    replacedBy: Array.isArray(d.metadata?.replaced_by) ? d.metadata.replaced_by : undefined,
    entrySnapshot: snap,
  };
}

interface StudentBillingData {
  name: string;
  grade: string;
  cls: string;
  amount: number | null;
  sessions?: number;
  receiptNumber?: string;
  paymentDate?: string;
  status: string;
  statusColor: string;
}

interface OverdueSchool {
  id: string;
  name: string;
  invoice_number: string;
  amount: number;
  currency: string;
  due_date: string;
  daysOverdue: number;
}

interface LastStatement {
  docRef: string;
  invoiceRef: string;
  amount: number;
  studentCount: number;
  period: string;
  dueDate: string;
  currency: string;
}

function fmtDmy(input?: string | Date | null): string {
  if (!input) return '—';
  const d = input instanceof Date
    ? input
    : new Date(/^\d{4}-\d{2}-\d{2}$/.test(input.trim()) ? `${input.trim()}T00:00:00` : input);
  if (Number.isNaN(d.getTime())) return typeof input === 'string' ? input : '—';
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

export function SchoolBillingDocsPanel() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';

  const [docType, setDocType] = useState<DocType>('billing_statement');
  const [schools, setSchools] = useState<School[]>([]);
  const [schoolId, setSchoolId] = useState('');
  const [termNumber, setTermNumber] = useState<string>(LIVE_SCHOOL_TERM.termNumber);
  const [academicYear, setAcademicYear] = useState(LIVE_SCHOOL_TERM.academicYear);
  const [flatRate, setFlatRate] = useState('');
  /** Separate from flatRate so payment-register auto-fill does not fight attendance rate typing. */
  const [sessionRate, setSessionRate] = useState('');
  const [currency, setCurrency] = useState('NGN');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  /** Empty means every class level; otherwise the document covers one level. */
  const [gradeFilter, setGradeFilter] = useState('');
  const [schoolClasses, setSchoolClasses] = useState<Array<{ id: string; name: string; status: string | null; student_count: number }>>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [includeHistorical, setIncludeHistorical] = useState(false);
  /** Tick-optional PDF columns so admins control exactly which fields display on printed finance reports. */
  const [showColSection, setShowColSection] = useState(true);
  const [showColReceipt, setShowColReceipt] = useState(true);
  const [showColDate, setShowColDate] = useState(true);
  const [showColStatus, setShowColStatus] = useState(false);
  /** Default true: group printed registers/rosters/statements by class with per-class subtotals. */
  const [groupPdfByClass, setGroupPdfByClass] = useState(true);
  /** Default true: show the bottom summary bar/table below the student table on printed PDFs. */
  const [showBottomSummary, setShowBottomSummary] = useState(true);
  /** Optional: Rillcod % vs School % remittance split on Payment Register & Billing Statement (off = clean document without percentages). */
  const [showDocSplit, setShowDocSplit] = useState(false);
  const [docRillcodPct, setDocRillcodPct] = useState('70');
  /** Default true: exclude unconfirmed 3rd-term carryover students unless they already have a receipt/invoice. */
  const [currentSessionOnly, setCurrentSessionOnly] = useState(true);
  const [loading, setLoading] = useState(false);
  const [linkedInvoice, setLinkedInvoice] = useState<LinkedInvoice | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [billStyle, setBillStyle] = useState<'payment' | 'attendance'>('payment');
  const [printMode, setPrintMode] = useState<'combined' | 'individual' | 'preview'>('combined');
  const [exportFormat, setExportFormat] = useState<'pdf' | 'docx' | 'xlsx' | 'csv'>('pdf');
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [rosterResult, setRosterResult] = useState<RosterResult | null>(null);
  const [creatingInvoice, setCreatingInvoice] = useState(false);
  const [invoiceCreated, setInvoiceCreated] = useState<{ id: string; invoice_number: string } | null>(null);
  const [showArchivedDocs, setShowArchivedDocs] = useState(false);
  const [recalledSettlementConfig, setRecalledSettlementConfig] = useState<Partial<SettlementConfig> | null>(null);
  const [recalledManualEntries, setRecalledManualEntries] = useState<ManualSheetEntry[] | null>(null);
  const [lastStatementHtml, setLastStatementHtml] = useState<string | null>(null);
  const [manualSheetCount, setManualSheetCount] = useState(0);
  const [recentDocs, setRecentDocs] = useState<RecentDoc[]>([]);
  const [editingDoc, setEditingDoc] = useState<RecentDoc | null>(null);
  const [viewerDoc, setViewerDoc] = useState<{ doc: RecentDoc; title: string; html: string; combined?: boolean } | null>(null);
  const [aiBatchOpen, setAiBatchOpen] = useState(false);
  const [aiPreload, setAiPreload] = useState<{ rows: AiPreloadRow[]; nonce: number } | null>(null);
  const [showAllSchoolDocs, setShowAllSchoolDocs] = useState(false);
  const [aiSyncVersion, setAiSyncVersion] = useState(0);
  // Bumped when the database copy of this school's registers / receipts replaced the device copy.
  const [workspaceVersion, setWorkspaceVersion] = useState(0);
  const [preferAllTerms, setPreferAllTerms] = useState(false);
  const [autoPreviewSbs, setAutoPreviewSbs] = useState(false);
  const [openSetOn, setOpenSetOn] = useState<{ section: 'primary' | 'secondary'; terms: Array<'1' | '2' | '3'> } | null>(null);
  const viewerPrintFrameRef = useRef<HTMLIFrameElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [recallingRef, setRecallingRef] = useState<string | null>(null);
  const [archiveQuery, setArchiveQuery] = useState('');
  const [archiveTypeFilter, setArchiveTypeFilter] = useState<'all' | DocType>('all');
  const [overdueSchools, setOverdueSchools] = useState<OverdueSchool[]>([]);
  const [lastStatement, setLastStatement] = useState<LastStatement | null>(null);
  const [lastStudents, setLastStudents] = useState<StudentBillingData[]>([]);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailSent, setEmailSent] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [manualDocRef, setManualDocRef] = useState('');
  const [blankFillLines, setBlankFillLines] = useState(false);
  const [manualReceipts, setManualReceipts] = useState<Record<string, { receiptNo: string; datePaid?: string; amount?: string }>>({});
  const [showReceiptEditor, setShowReceiptEditor] = useState(false);
  const [savingReceiptsCloud, setSavingReceiptsCloud] = useState(false);
  const [editorStudents, setEditorStudents] = useState<StudentRow[]>([]);
  const [loadingEditorStudents, setLoadingEditorStudents] = useState(false);
  const [editorSearch, setEditorSearch] = useState('');
  const [editorClassFilter, setEditorClassFilter] = useState('');
  const [seqReceiptStart, setSeqReceiptStart] = useState('');
  const [showPasteReceipts, setShowPasteReceipts] = useState(false);
  const [pasteReceiptsText, setPasteReceiptsText] = useState('');
  const receiptInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const formTopRef = useRef<HTMLDivElement | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const skipNextSchoolResetsRef = useRef(false);
  const skipNextReceiptResetRef = useRef(false);
  const skipNextInvoiceAutofillRef = useRef(false);
  const saveAsNewCopyRef = useRef(false);

  const manualReceiptStorageKey = schoolId
    ? `rillcod_manual_receipts_${schoolId}_${academicYear}_T${termNumber}`
    : '';

  const loadManualSheetLookup = useCallback(() => {
    const byId = new Map<string, { receiptNo: string; datePaid?: string; amount?: string }>();
    const byName = new Map<string, { receiptNo: string; datePaid?: string; amount?: string }>();
    const allRows: ManualSheetEntry[] = [];
    if (!schoolId || typeof window === 'undefined') return { byId, byName, allRows };
    try {
      const key = `rillcod_manual_collection_sheet_${schoolId}_${academicYear}_T${termNumber}`;
      const raw = localStorage.getItem(key);
      if (!raw) return { byId, byName, allRows };
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return { byId, byName, allRows };
      for (const row of parsed as ManualSheetEntry[]) {
        if (!row?.full_name?.trim()) continue;
        allRows.push(row);
        const entry = {
          receiptNo: String(row.receipt_no || '').trim(),
          datePaid: row.payment_date ? String(row.payment_date).trim() : undefined,
          amount: Number(row.amount) > 0 ? String(row.amount) : undefined,
        };
        if (!entry.receiptNo && !entry.datePaid && !entry.amount) continue;
        if (row.student_id) byId.set(row.student_id, entry);
        const norm = String(row.full_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if (norm) byName.set(norm, entry);
      }
    } catch { /* ignore */ }
    return { byId, byName, allRows };
  }, [schoolId, academicYear, termNumber]);

  // Auto-recover saved manual receipt numbers from server Vault, manual sheet, AND localStorage
  useEffect(() => {
    if (skipNextReceiptResetRef.current) {
      skipNextReceiptResetRef.current = false;
      return;
    }
    if (!manualReceiptStorageKey || typeof window === 'undefined') {
      setManualReceipts({});
      return;
    }
    const merged: Record<string, { receiptNo: string; datePaid?: string; amount?: string }> = {};

    for (const doc of recentDocs) {
      if (doc.archived) continue;
      if (doc.schoolId && doc.schoolId !== schoolId) continue;
      if (doc.academicYear && String(doc.academicYear) !== String(academicYear)) continue;
      if (doc.termNumber && String(doc.termNumber) !== String(termNumber)) continue;
      const snapReceipts = doc.entrySnapshot?.manualReceipts;
      if (snapReceipts && typeof snapReceipts === 'object') {
        for (const [sid, val] of Object.entries(snapReceipts)) {
          if (!merged[sid] && (val?.receiptNo?.trim() || val?.datePaid?.trim() || val?.amount?.trim())) {
            merged[sid] = { ...val };
          }
        }
      }
      const snapEntries = doc.entrySnapshot?.manualSheetEntries;
      if (Array.isArray(snapEntries)) {
        for (const row of snapEntries) {
          if (!row?.student_id) continue;
          const rec = String(row.receipt_no || '').trim();
          const dt = row.payment_date ? String(row.payment_date).trim() : undefined;
          const amt = Number(row.amount) > 0 ? String(row.amount) : undefined;
          if (!merged[row.student_id] && (rec || dt || amt)) {
            merged[row.student_id] = { receiptNo: rec, datePaid: dt, amount: amt };
          }
        }
      }
    }

    const sheetLookup = loadManualSheetLookup();
    sheetLookup.byId.forEach((val, sid) => {
      if (!merged[sid] || !merged[sid].receiptNo) {
        merged[sid] = { ...(merged[sid] ?? { receiptNo: '' }), ...val };
      }
    });

    try {
      const raw = localStorage.getItem(manualReceiptStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, { receiptNo: string; datePaid?: string; amount?: string }>;
        if (parsed && typeof parsed === 'object') {
          for (const [sid, val] of Object.entries(parsed)) {
            if (val?.receiptNo?.trim() || val?.datePaid?.trim() || val?.amount?.trim()) {
              merged[sid] = { ...val };
            }
          }
        }
      }
    } catch { /* ignore */ }

    // The learner list is the record: where it has a receipt, that is the one used.
    sheetLookup.byId.forEach((val, sid) => {
      if (val.receiptNo) merged[sid] = { ...merged[sid], ...val };
    });

    setManualReceipts(merged);
  }, [manualReceiptStorageKey, recentDocs, schoolId, academicYear, termNumber, loadManualSheetLookup, workspaceVersion]);

  const updateManualReceipt = useCallback(
    (studentId: string, patch: { receiptNo?: string; datePaid?: string; amount?: string }) => {
      setManualReceipts((prev) => {
        const current = prev[studentId] ?? { receiptNo: '' };
        const merged = { ...current, ...patch };
        const next = { ...prev };
        if (!merged.receiptNo?.trim() && !merged.datePaid?.trim() && !merged.amount?.trim()) {
          delete next[studentId];
        } else {
          next[studentId] = merged;
        }
        if (manualReceiptStorageKey && typeof window !== 'undefined') {
          try { financeStore.setItem(manualReceiptStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
        }
        return next;
      });
    },
    [manualReceiptStorageKey],
  );

  // Load school classes (active + archived/old) whenever school changes so user can pull any class onto a statement
  useEffect(() => {
    if (!skipNextSchoolResetsRef.current) {
      setSelectedClassId('');
    }
    if (!schoolId) {
      setSchoolClasses([]);
      return;
    }
    let cancelled = false;
    fetch(`/api/billing/docs/data?mode=register&schoolId=${encodeURIComponent(schoolId)}&includeHistorical=1`, { cache: 'no-store' })
      .then((r) => r.json().catch(() => ({})))
      .then((j) => {
        if (cancelled) return;
        setSchoolClasses(Array.isArray(j?.data?.classes) ? j.data.classes : []);
      })
      .catch(() => {
        if (!cancelled) setSchoolClasses([]);
      });
    return () => {
      cancelled = true;
    };
  }, [schoolId]);

  const isHistoricalSelected =
    academicYear !== LIVE_SCHOOL_TERM.academicYear ||
    termNumber !== LIVE_SCHOOL_TERM.termNumber;

  const buildRegisterQueryUrl = useCallback(() => {
    const params = new URLSearchParams({
      mode: 'register',
      schoolId,
      academicYear,
      termNumber,
    });
    if (includeHistorical || isHistoricalSelected || selectedClassId) params.set('includeHistorical', '1');
    if (selectedClassId) params.set('classId', selectedClassId);
    return `/api/billing/docs/data?${params.toString()}`;
  }, [schoolId, academicYear, termNumber, includeHistorical, isHistoricalSelected, selectedClassId]);

  const loadEditorStudents = useCallback(async () => {
    if (!schoolId) return;
    setLoadingEditorStudents(true);
    try {
      const regRes = await fetch(buildRegisterQueryUrl(), { cache: 'no-store' });
      const regJson = await regRes.json().catch(() => ({}));
      if (!regRes.ok) throw new Error(regJson.error || 'Could not load students');
      if (Array.isArray(regJson.data?.classes)) setSchoolClasses(regJson.data.classes);
      const invoices: InvoiceRow[] = (regJson.data?.invoices ?? []) as InvoiceRow[];
      const receipts: ReceiptRow[] = (regJson.data?.receipts ?? []) as ReceiptRow[];
      const allStudents = (regJson.data?.students ?? []) as StudentRow[];
      const paidOrBilledIds = new Set<string>([
        ...invoices.map((i) => i.portal_user_id).filter((x): x is string => Boolean(x)),
        ...receipts.map((r) => r.portal_user_id).filter((x): x is string => Boolean(x)),
      ]);
      const confirmedOnly = allStudents.filter(
        (s) => s.session_status !== 'carryover_unconfirmed' || paidOrBilledIds.has(s.id),
      );
      const scoped = (currentSessionOnly && !includeHistorical && !isHistoricalSelected && !selectedClassId)
        ? (confirmedOnly.length > 0 ? confirmedOnly : allStudents)
        : allStudents;
      const ordered = byGrade(scoped, gradeFilter);
      setEditorStudents(ordered);
      // Pre-fill any portal receipts that aren't already manually overridden
      if (receipts.length > 0) {
        setManualReceipts((prev) => {
          const next = { ...prev };
          let changed = false;
          receipts.forEach((rec) => {
            if (rec.portal_user_id && rec.receipt_number && !next[rec.portal_user_id]?.receiptNo) {
              next[rec.portal_user_id] = {
                receiptNo: rec.receipt_number,
                datePaid: rec.issued_at ? String(rec.issued_at).slice(0, 10) : undefined,
                amount: rec.amount ? String(rec.amount) : undefined,
              };
              changed = true;
            }
          });
          return changed ? next : prev;
        });
      }
    } catch (err: any) {
      toast.error(err?.message || 'Could not load school students');
    } finally {
      setLoadingEditorStudents(false);
    }
  }, [schoolId, currentSessionOnly, gradeFilter, buildRegisterQueryUrl, includeHistorical, isHistoricalSelected, selectedClassId]);

  useEffect(() => {
    if (showReceiptEditor && schoolId) {
      void loadEditorStudents();
    }
  }, [showReceiptEditor, schoolId, loadEditorStudents]);

  const applyPastedReceipts = () => {
    const lines = pasteReceiptsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0 || editorStudents.length === 0) {
      toast.error('Paste receipt numbers first.');
      return;
    }
    let matched = 0;
    const next = { ...manualReceipts };
    lines.forEach((line, idx) => {
      // Support "Student Name, RCT-001" or "Student Name | RCT-001" or "Student Name\tRCT-001"
      const parts = line.split(/[\t|,]+/).map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        const nameKey = parts[0].toLowerCase();
        const rcpt = parts[1];
        const amt = parts[2] && /^\d+(\.\d+)?$/.test(parts[2].replace(/,/g, '')) ? parts[2].replace(/,/g, '') : undefined;
        const hit = editorStudents.find((s) => s.full_name.toLowerCase().includes(nameKey) || nameKey.includes(s.full_name.toLowerCase()));
        if (hit && rcpt) {
          next[hit.id] = { ...(next[hit.id] ?? { receiptNo: '' }), receiptNo: rcpt, ...(amt ? { amount: amt } : {}) };
          matched++;
        }
      } else if (editorStudents[idx]) {
        // Plain column of receipt numbers aligned to sorted student order
        next[editorStudents[idx].id] = { ...(next[editorStudents[idx].id] ?? { receiptNo: '' }), receiptNo: line };
        matched++;
      }
    });
    if (matched === 0) {
      toast.error('No receipt numbers matched. Use "Student Name, Receipt No" per line or a plain column.');
      return;
    }
    setManualReceipts(next);
    if (manualReceiptStorageKey && typeof window !== 'undefined') {
      try { financeStore.setItem(manualReceiptStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
    }
    setPasteReceiptsText('');
    setShowPasteReceipts(false);
    toast.success(`Filled ${matched} manual receipt number${matched === 1 ? '' : 's'}.`);
  };

  const manualReceiptCount = Object.values(manualReceipts).filter((v) => v.receiptNo?.trim()).length;

  useEffect(() => {
    const init = async () => {
      try {
        const r = await fetch('/api/billing/docs/data?bootstrap=1', { cache: 'no-store' });
        const j = r.ok ? await r.json() : { data: {} };
        const loadedSchools = ((j.data?.schools ?? []) as School[]).sort((a, b) => {
          const aOnline = /\bonline\s*school\b/i.test(a.name || '') ? 1 : 0;
          const bOnline = /\bonline\s*school\b/i.test(b.name || '') ? 1 : 0;
          if (aOnline !== bOnline) return aOnline - bOnline;
          return (a.name || '').localeCompare(b.name || '');
        });
        setSchools(loadedSchools);
        setBankAccounts((j.data?.bankAccounts ?? []).filter((a: any) => a.is_active !== false));
        setOverdueSchools(j.data?.overdueSchools ?? []);
        // Auto-select school: URL (?schoolId=...) -> last chosen partner school -> non-online profile school -> single school
        const urlSchoolId = typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('schoolId')
          : null;
        const savedSchoolId = typeof window !== 'undefined'
          ? localStorage.getItem('rillcod_finance_last_school_id')
          : null;
        const isOnlineName = (name?: string | null) => /\bonline\s*school\b/i.test(name || '');
        const profileSchool = loadedSchools.find((s) => s.id === profile?.school_id);
        const savedSchool = loadedSchools.find((s) => s.id === savedSchoolId);
        if (urlSchoolId && loadedSchools.some((s) => s.id === urlSchoolId)) {
          setSchoolId(urlSchoolId);
        } else if (savedSchool && !isOnlineName(savedSchool.name)) {
          setSchoolId(savedSchool.id);
        } else if (profileSchool && !isOnlineName(profileSchool.name)) {
          setSchoolId(profileSchool.id);
        } else if (loadedSchools.length === 1 && !isOnlineName(loadedSchools[0].name)) {
          setSchoolId(loadedSchools[0].id);
        }
      } catch { /* ignore */ }

    };
    init();
  }, []); // eslint-disable-line

  // Auto-sync agreed Rillcod share % when partner school changes
  useEffect(() => {
    if (!schoolId) return;
    if (skipNextSchoolResetsRef.current) {
      skipNextSchoolResetsRef.current = false;
      return;
    }
    const selected = schools.find((s) => s.id === schoolId);
    const rate =
      (selected?.rillcod_quota_percent && selected.rillcod_quota_percent > 0 ? selected.rillcod_quota_percent : null) ??
      (selected?.commission_rate && selected.commission_rate > 0 ? selected.commission_rate : null);
    if (rate != null) {
      setDocRillcodPct(String(rate));
    }
  }, [schoolId, schools]);

  // Helper: fill sequential receipt numbers (e.g. WOF-001, WOF-002...) for visible students without one
  const fillSequentialReceipts = (visibleList: StudentRow[]) => {
    const start = seqReceiptStart.trim();
    if (!start) {
      toast.error('Enter a starting receipt number first (e.g. WOF-001).');
      return;
    }
    let current = start;
    let filled = 0;
    const next = { ...manualReceipts };
    for (const stu of visibleList) {
      if (next[stu.id]?.receiptNo?.trim()) continue;
      next[stu.id] = { ...(next[stu.id] ?? { receiptNo: '' }), receiptNo: current };
      filled++;
      const nxt = nextSequentialReceiptNo(current);
      if (!nxt) break;
      current = nxt;
    }
    if (filled === 0) {
      toast.info('All visible students already have a receipt number.');
      return;
    }
    setManualReceipts(next);
    if (manualReceiptStorageKey && typeof window !== 'undefined') {
      try { financeStore.setItem(manualReceiptStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
    }
    setSeqReceiptStart(current);
    toast.success(`Filled ${filled} sequential receipt number${filled === 1 ? '' : 's'}.`);
  };

  // Auto-lookup matching school invoice when school + term + year changes
  useEffect(() => {
    if (!schoolId || docType !== 'payment_register') { setLinkedInvoice(null); return; }
    setLookingUp(true);
    fetch(`/api/billing/docs/data?mode=linked&schoolId=${encodeURIComponent(schoolId)}&academicYear=${encodeURIComponent(academicYear)}&termNumber=${encodeURIComponent(termNumber)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { data: { invoice: null } }))
      .then((j) => {
        const inv = (j.data?.invoice ?? null) as LinkedInvoice | null;
        setLinkedInvoice(inv);
        if (skipNextInvoiceAutofillRef.current) {
          skipNextInvoiceAutofillRef.current = false;
        } else if (inv) {
          setCurrency(inv.currency ?? 'NGN');
          const pricing = deriveSchoolPricingFromInvoice(inv);
          if (pricing?.flat_rate) setFlatRate(pricing.flat_rate);
          else if (pricing?.rate_per_child) setFlatRate(pricing.rate_per_child);
        }
        setLookingUp(false);
      })
      .catch(() => setLookingUp(false));
  }, [schoolId, termNumber, academicYear, docType]);

  const buildEntrySnapshot = useCallback((resolvedType: DocType, resolvedSchoolName?: string): BillingEntrySnapshot => ({
    docType: resolvedType,
    schoolId,
    schoolName: resolvedSchoolName,
    academicYear,
    termNumber,
    currency,
    flatRate,
    sessionRate,
    dateFrom,
    dateTo,
    gradeFilter,
    selectedClassId,
    includeHistorical,
    currentSessionOnly,
    billStyle,
    printMode,
    showColSection,
    showColReceipt,
    showColDate,
    showColStatus,
    groupPdfByClass,
    showBottomSummary,
    showDocSplit,
    docRillcodPct,
    manualDocRef,
    blankFillLines,
    manualReceipts,
    recipientEmail,
  }), [
    schoolId, academicYear, termNumber, currency, flatRate, sessionRate, dateFrom, dateTo,
    gradeFilter, selectedClassId, includeHistorical, currentSessionOnly, billStyle, printMode,
    showColSection, showColReceipt, showColDate, showColStatus, groupPdfByClass, showBottomSummary, showDocSplit,
    docRillcodPct, manualDocRef, blankFillLines, manualReceipts, recipientEmail,
  ]);

  const exitEditMode = useCallback(() => {
    setEditingDoc(null);
    setManualDocRef('');
    setRecalledSettlementConfig(null);
    setRecalledManualEntries(null);
    saveAsNewCopyRef.current = false;
    toast.info('Switched to new document mode.');
  }, []);

  // The list follows the selected school; "All schools" is one tap away.
  const listSchoolId = showAllSchoolDocs ? '' : schoolId;
  const listRequestRef = useRef(0);
  const fetchArchiveList = useCallback(async (includeArchived: boolean) => {
    const request = ++listRequestRef.current;
    try {
      const qs = new URLSearchParams({ limit: '100' });
      if (listSchoolId) qs.set('schoolId', listSchoolId);
      if (includeArchived) qs.set('includeArchived', '1');
      const r = await fetch(`/api/billing/docs/archive?${qs}`, { cache: 'no-store' });
      if (!r.ok) throw new Error('refresh failed');
      const j = await r.json();
      // A slower answer for the previous school must never replace this one.
      if (request === listRequestRef.current) setRecentDocs((j.data ?? []).map(toRecentDoc));
    } catch {
      if (request !== listRequestRef.current) return;
      toast.error('Could not load saved documents. Showing the last list from this device.');
      setRecentDocs((prev) => {
        if (prev.length > 0) return prev.filter((d) => !listSchoolId || d.schoolId === listSchoolId);
        try {
          const saved = JSON.parse(localStorage.getItem(DOCS_STORAGE_KEY) ?? '[]') as RecentDoc[];
          return Array.isArray(saved) ? saved.filter((d) => !listSchoolId || d.schoolId === listSchoolId) : [];
        } catch { return []; }
      });
    }
  }, [listSchoolId]);
  const showArchivedRef = useRef(false);
  useEffect(() => { showArchivedRef.current = showArchivedDocs; }, [showArchivedDocs]);
  useEffect(() => { void fetchArchiveList(showArchivedRef.current); }, [fetchArchiveList]);

  const saveRecentDoc = useCallback((entry: RecentDoc & { schoolId?: string; studentCount?: number; dueDate?: string; period?: string; html?: string; settlementConfig?: SettlementConfig; manualSheetEntries?: ManualSheetEntry[]; ownTerm?: { academicYear: string; termNumber: string } }) => {
    // A paper with its own term belongs to a set: it never overwrites the document being edited.
    const isUpdatingExisting = !entry.ownTerm && Boolean(editingDoc) && !saveAsNewCopyRef.current;
    if (!entry.ownTerm) saveAsNewCopyRef.current = false;
    const docYear = entry.ownTerm?.academicYear ?? academicYear;
    const docTerm = entry.ownTerm?.termNumber ?? termNumber;
    const baseSnapshot = buildEntrySnapshot(entry.type, entry.school);
    const snapshot: BillingEntrySnapshot = {
      ...baseSnapshot,
      academicYear: docYear,
      termNumber: docTerm,
      ...(entry.settlementConfig ? { settlementConfig: entry.settlementConfig } : {}),
      ...(entry.manualSheetEntries ? { manualSheetEntries: entry.manualSheetEntries } : {}),
    };
    const nowIso = new Date().toISOString();

    const localEntry: RecentDoc = {
      ref: entry.ref,
      type: entry.type,
      school: entry.school,
      schoolId: entry.schoolId || schoolId || undefined,
      term: entry.term,
      academicYear: docYear,
      termNumber: docTerm,
      amount: entry.amount,
      currency: entry.currency,
      invoiceNumber: entry.invoiceNumber,
      studentCount: entry.studentCount,
      date: isUpdatingExisting && editingDoc?.date ? editingDoc.date : entry.date,
      updatedAt: isUpdatingExisting ? nowIso : undefined,
      archiveId: isUpdatingExisting ? editingDoc?.archiveId : entry.archiveId,
      hasHtml: Boolean(entry.html),
      hasSnapshot: true,
      entrySnapshot: snapshot,
    };

    setRecentDocs(prev => {
      const filtered = prev.filter((d) => {
        if (isUpdatingExisting && editingDoc) {
          if (editingDoc.archiveId && d.archiveId === editingDoc.archiveId) return false;
          if (d.ref === editingDoc.ref) return false;
        }
        return !(d.ref === entry.ref && d.type === entry.type);
      });
      const updated = [localEntry, ...filtered].slice(0, 40);
      try {
        // Keep local list light — full HTML & snapshots live in the server archive.
        financeStore.setItem(
          DOCS_STORAGE_KEY,
          JSON.stringify(updated.map(({ hasHtml, archiveId, entrySnapshot, ...rest }) => rest)),
        );
      } catch { /* ignore */ }
      return updated;
    });

    if (isUpdatingExisting) {
      setEditingDoc(localEntry);
    }

    const apiDocType = entry.type === 'fee_slips' || entry.type === 'settlement_pack'
      ? 'billing_statement'
      : entry.type === 'manual_sheet'
        ? 'payment_register'
        : entry.type;

    const shownType: DocType = entry.type === 'manual_sheet' && registerRole(entry.ref) === 'statement' ? 'billing_statement' : entry.type;
    const payload = {
      ...(isUpdatingExisting && editingDoc ? {
        id: editingDoc.archiveId || undefined,
        doc_ref: editingDoc.ref,
        new_doc_ref: entry.ref !== editingDoc.ref ? entry.ref : undefined,
      } : {
        doc_ref: entry.ref,
      }),
      doc_type: apiDocType,
      school_id: entry.schoolId || schoolId || null,
      school_name: entry.school,
      term_label: entry.term,
      amount: entry.amount,
      currency: entry.currency,
      invoice_number: entry.invoiceNumber,
      student_count: entry.studentCount,
      period_label: entry.period || entry.term,
      due_date: entry.dueDate || null,
      html: entry.html || null,
      metadata: {
        variant: entry.type,
        document_title: DOC_META[shownType].title,
        document_code: DOC_META[shownType].code,
        academic_year: docYear,
        term_number: docTerm,
        entry_snapshot: snapshot,
      },
    };

    void fetch('/api/billing/docs/archive', {
      method: isUpdatingExisting ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error || 'the server did not accept it');
        const id = j?.data?.id;
        const replaced = ((j?.replaced ?? []) as Array<{ ref: string }>).map((d) => d.ref);
        toast.success(`${entry.ref} ${isUpdatingExisting ? 'updated' : 'saved'}.`, replaced.length > 0
          ? { description: `Replaces the older copy ${replaced.join(', ')} (moved to Archived).` }
          : undefined);
        if (isUpdatingExisting && id) {
          setEditingDoc(prev => prev ? { ...prev, archiveId: id } : prev);
        }
        void fetchArchiveList(showArchivedDocs);
      })
      .catch((e: any) => {
        // Never leave a document looking saved when it is not.
        toast.error(`${entry.ref} was not saved: ${e?.message || 'no connection'}.`, {
          description: 'Your entries are still here. Check your connection and save or print it again.',
          duration: 12_000,
        });
        void fetchArchiveList(showArchivedDocs);
      });
  }, [schoolId, academicYear, termNumber, editingDoc, buildEntrySnapshot, fetchArchiveList, showArchivedDocs]);

  /**
   * Recall a saved/published document's FULL entry back into the generator
   * (all rates, dates, class filters, PDF toggles, revenue split, and manual
   * receipts), or intelligently auto-re-pull live data for older documents
   * created before snapshots existed. Optionally converts the document type in-place.
   */
  const recallArchivedDoc = useCallback(async (doc: RecentDoc, targetType?: DocType) => {
    setRecallingRef(doc.ref);
    try {
      let snapshot: BillingEntrySnapshot | undefined = doc.entrySnapshot;
      let serverRecord: Record<string, any> | null = null;
      try {
        const r = await fetch(`/api/billing/docs/archive?ref=${encodeURIComponent(doc.ref)}${doc.archived ? '&includeArchived=1' : ''}`, { cache: 'no-store' });
        if (r.ok) {
          const j = await r.json().catch(() => ({}));
          serverRecord = j?.data ?? null;
          const srvSnap = serverRecord?.metadata?.entry_snapshot;
          if (srvSnap && typeof srvSnap === 'object') {
            snapshot = srvSnap as BillingEntrySnapshot;
          }
        }
      } catch { /* fall back to local metadata */ }

      const hasManualRows = Array.isArray(snapshot?.manualSheetEntries) && snapshot.manualSheetEntries.length > 0;
      const rawDesiredType = targetType ?? (doc.type === 'manual_sheet' || hasManualRows ? 'manual_sheet' : (snapshot?.docType ?? doc.type));
      const effectiveDocType: DocType =
        rawDesiredType === 'fee_slips' || rawDesiredType === 'payment_register'
          ? 'billing_statement'
          : rawDesiredType;

      const resolvedSchoolId = snapshot?.schoolId || serverRecord?.school_id || doc.schoolId || '';
      const resolvedSchoolName = snapshot?.schoolName || serverRecord?.school_name || doc.school || '';
      const matchedSchool =
        (resolvedSchoolId ? schools.find((s) => s.id === resolvedSchoolId) : undefined)
        ?? schools.find((s) => s.name.trim().toLowerCase() === resolvedSchoolName.trim().toLowerCase());

      skipNextSchoolResetsRef.current = true;
      skipNextReceiptResetRef.current = true;
      skipNextInvoiceAutofillRef.current = Boolean(snapshot);

      if (matchedSchool) {
        setSchoolId(matchedSchool.id);
      } else if (resolvedSchoolId) {
        setSchoolId(resolvedSchoolId);
      }

      if (snapshot) {
        if (snapshot.academicYear) setAcademicYear(snapshot.academicYear);
        if (snapshot.termNumber) setTermNumber(snapshot.termNumber);
        if (snapshot.currency) setCurrency(snapshot.currency);
        setFlatRate(snapshot.flatRate ?? '');
        setSessionRate(snapshot.sessionRate ?? '');
        setDateFrom(snapshot.dateFrom ?? '');
        setDateTo(snapshot.dateTo ?? '');
        setGradeFilter(snapshot.gradeFilter ?? '');
        setSelectedClassId(snapshot.selectedClassId ?? '');
        setIncludeHistorical(Boolean(snapshot.includeHistorical));
        setCurrentSessionOnly(snapshot.currentSessionOnly ?? true);
        setBillStyle(snapshot.billStyle ?? 'payment');
        setPrintMode(rawDesiredType === 'fee_slips' ? 'individual' : (snapshot.printMode ?? 'combined'));
        setShowColSection(snapshot.showColSection ?? true);
        setShowColReceipt(snapshot.showColReceipt ?? true);
        setShowColDate(snapshot.showColDate ?? true);
        setShowColStatus(snapshot.showColStatus ?? false);
        setGroupPdfByClass(snapshot.groupPdfByClass ?? true);
        setShowBottomSummary(snapshot.showBottomSummary ?? true);
        setShowDocSplit(snapshot.showDocSplit ?? true);
        if (snapshot.docRillcodPct) setDocRillcodPct(snapshot.docRillcodPct);
        setManualDocRef(snapshot.manualDocRef || doc.ref);
        setBlankFillLines(Boolean(snapshot.blankFillLines));
        setManualReceipts(snapshot.manualReceipts ?? {});
        if (snapshot.recipientEmail) setRecipientEmail(snapshot.recipientEmail);
        if (snapshot.settlementConfig) {
          setRecalledSettlementConfig(snapshot.settlementConfig);
        } else {
          setRecalledSettlementConfig(null);
        }
        if (Object.keys(snapshot.manualReceipts ?? {}).length > 0 && effectiveDocType !== 'attendance_roster' && effectiveDocType !== 'settlement_pack') {
          setShowReceiptEditor(true);
        }
      } else {
        // Smart Auto-Re-Pull for older documents without a stored entry_snapshot
        const parsed = parseSessionFromTermLabel(serverRecord?.term_label || doc.term);
        const nextYear = serverRecord?.metadata?.academic_year || doc.academicYear || parsed.academicYear;
        const nextTerm = serverRecord?.metadata?.term_number || doc.termNumber || parsed.termNumber;
        if (nextYear) setAcademicYear(nextYear);
        if (nextTerm) setTermNumber(nextTerm);
        const isPastSession =
          (nextYear && nextYear !== LIVE_SCHOOL_TERM.academicYear)
          || (nextTerm && nextTerm !== LIVE_SCHOOL_TERM.termNumber);
        setIncludeHistorical(Boolean(isPastSession));
        setCurrentSessionOnly(!isPastSession);
        if (serverRecord?.currency || doc.currency) setCurrency(serverRecord?.currency || doc.currency || 'NGN');
        setManualDocRef(doc.ref);
        setSelectedClassId('');
        setPrintMode(rawDesiredType === 'fee_slips' ? 'individual' : 'combined');
        if (effectiveDocType === 'billing_statement') {
          setShowReceiptEditor(true);
        }
      }

      // Restore or Smart-Revive Manual Sheet rows (works for BOTH snapshot docs AND older HTML-only Vault docs!)
      if (effectiveDocType === 'manual_sheet') {
        if (Array.isArray(snapshot?.manualSheetEntries) && snapshot.manualSheetEntries.length > 0) {
          setRecalledManualEntries(snapshot.manualSheetEntries.map((r) => ({ ...r })));
        } else {
          const savedHtml = typeof serverRecord?.html_body === 'string'
            ? serverRecord.html_body
            : (typeof serverRecord?.metadata?.html === 'string' ? serverRecord.metadata.html : '');
          const revived: ManualSheetEntry[] = [];
          if (savedHtml && typeof window !== 'undefined' && typeof DOMParser !== 'undefined') {
            try {
              const parsedDoc = new DOMParser().parseFromString(savedHtml, 'text/html');
              let currentBandClass = '';
              const trs = Array.from(parsedDoc.querySelectorAll('tbody tr'));
              trs.forEach((tr, idx) => {
                if (tr.classList.contains('class-band')) {
                  const bandTxt = (tr.textContent || '').replace(/·.*$/, '').replace(/\(\d+.*$/, '').trim();
                  if (bandTxt) currentBandClass = bandTxt;
                  return;
                }
                const tds = Array.from(tr.querySelectorAll('td')).map((td) => (td.textContent || '').replace(/\s+/g, ' ').trim());
                if (tds.length < 3) return;
                if (/^(total|subtotal|grand\s+total)/i.test(tds[0]) || /^(total|subtotal|grand\s+total)/i.test(tds[1] || '')) return;
                const looksLikeRowNum = /^\d+$/.test(tds[0]);
                const fullName = (looksLikeRowNum ? tds[1] : tds[0]) || '';
                if (!fullName || fullName.length < 2 || /^[_—-]+$/.test(fullName)) return;
                const rest = looksLikeRowNum ? tds.slice(2) : tds.slice(1);
                let amount = 0;
                let receiptNo = '';
                let datePaid = '';
                let classLabel = currentBandClass;
                for (const cell of rest) {
                  if (!cell || /^[_—-]+$/.test(cell)) continue;
                  const moneyVal = parseMoneyCell(cell);
                  if (moneyVal != null && moneyVal >= 500 && amount === 0) {
                    amount = moneyVal;
                    continue;
                  }
                  const normDate = normalizePaymentDate(cell);
                  if (normDate && !datePaid) {
                    datePaid = normDate;
                    continue;
                  }
                  if (!classLabel && /^(nursery|basic|primary|pry|jss|js|sss|ss|grade|year)\b/i.test(cell)) {
                    classLabel = cell;
                    continue;
                  }
                  if (!receiptNo && /[A-Z0-9]{2,}/i.test(cell) && cell.length <= 28 && !/^(paid|pending|unpaid|sent)$/i.test(cell)) {
                    receiptNo = cell;
                  }
                }
                revived.push({
                  uid: `revived-${Date.now()}-${idx}`,
                  student_id: null,
                  full_name: fullName,
                  class_label: classLabel,
                  amount,
                  receipt_no: receiptNo,
                  payment_date: datePaid,
                  on_system: false,
                });
              });
            } catch { /* ignore HTML parse errors */ }
          }
          setRecalledManualEntries(revived.length > 0 ? revived : null);
        }
      } else {
        setRecalledManualEntries(null);
      }

      // Smart date auto-fill when converting into Attendance Roster with no dates set
      if (effectiveDocType === 'attendance_roster' && !(snapshot?.dateFrom && snapshot?.dateTo)) {
        const end = new Date();
        const start = new Date();
        start.setDate(end.getDate() - 90);
        setDateFrom(start.toISOString().split('T')[0]);
        setDateTo(end.toISOString().split('T')[0]);
      }

      const savedHtmlForPreview =
        typeof serverRecord?.html_body === 'string'
          ? serverRecord.html_body
          : (typeof serverRecord?.metadata?.html === 'string' ? serverRecord.metadata.html : '');

      setDocType(effectiveDocType);
      setEditingDoc({
        ...doc,
        type: effectiveDocType,
        archiveId: serverRecord?.id || doc.archiveId,
        hasSnapshot: Boolean(snapshot),
        entrySnapshot: snapshot,
      });
      setRosterResult(null);
      setInvoiceCreated(null);
      // For Statement / Attendance edits, keep the saved document visible in preview so the user immediately sees what they are modifying
      if ((effectiveDocType === 'billing_statement' || effectiveDocType === 'attendance_roster') && savedHtmlForPreview) {
        setPreviewHtml(savedHtmlForPreview.replace(/<script>[\s\S]*?<\/script>/gi, ''));
      } else {
        setPreviewHtml(null);
      }

      setTimeout(() => {
        const panelTarget =
          effectiveDocType === 'manual_sheet'
            ? document.getElementById('finance-manual-sheet-anchor')
            : effectiveDocType === 'settlement_pack'
              ? document.getElementById('finance-settlement-anchor')
              : null;
        const target = panelTarget ?? workspaceRef.current ?? formTopRef.current;
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }, 180);
      const targetLabel = DOC_META[effectiveDocType]?.short || effectiveDocType;
      toast.success(
        snapshot
          ? `Loaded ${doc.ref} into ${targetLabel} for modification.`
          : `Auto-pulled records for ${doc.ref} into ${targetLabel}.`,
      );
    } finally {
      setRecallingRef(null);
    }
  }, [schools]);

  const openArchivedDoc = useCallback(async (doc: RecentDoc) => {
    try {
      const r = await fetch(`/api/billing/docs/archive?ref=${encodeURIComponent(doc.ref)}${doc.archived ? '&includeArchived=1' : ''}`, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not open document');
      const html = j.data?.html_body || j.data?.metadata?.html;
      if (!html || typeof html !== 'string') {
        toast.info('This older document has no saved print layout yet — opening its records in the editor.');
        void recallArchivedDoc(doc);
        return;
      }
      const metaLabel = DOC_META[doc.type]?.short || 'Document';
      setViewerDoc({
        doc,
        title: `${doc.school} · ${metaLabel} (${doc.ref})`,
        html: prepareSavedDocument(html),
      });
    } catch (e: any) {
      toast.error(e.message ?? 'Failed to open document');
    }
  }, [recallArchivedDoc]);

  const toggleShowArchivedDocs = useCallback(() => {
    setShowArchivedDocs((prev) => {
      const next = !prev;
      void fetchArchiveList(next);
      return next;
    });
  }, [fetchArchiveList]);

  const deleteArchivedDoc = useCallback(async (doc: RecentDoc) => {
    if (!confirm(`Archive ${doc.ref}? You can still restore it later from Show Archived.`)) return;
    try {
      const qs = doc.archiveId
        ? `id=${encodeURIComponent(doc.archiveId)}`
        : `ref=${encodeURIComponent(doc.ref)}`;
      const r = await fetch(`/api/billing/docs/archive?${qs}`, { method: 'DELETE' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Archive failed');
      setRecentDocs(prev => {
        const updated = showArchivedDocs
          ? prev.map(d => (d.ref === doc.ref ? { ...d, archived: true } : d))
          : prev.filter(d => d.ref !== doc.ref);
        try { financeStore.setItem(DOCS_STORAGE_KEY, JSON.stringify(updated.filter(d => !d.archived).map(({ hasHtml, archiveId, entrySnapshot, ...rest }) => rest))); } catch { /* ignore */ }
        return updated;
      });
      if (editingDoc?.ref === doc.ref) {
        setEditingDoc(null);
        setManualDocRef('');
      }
      toast.success(`Archived ${doc.ref}.`);
    } catch (e: any) {
      toast.error(e.message ?? 'Failed to archive document');
    }
  }, [editingDoc, showArchivedDocs]);

  const restoreArchivedDoc = useCallback(async (doc: RecentDoc) => {
    try {
      const r = await fetch('/api/billing/docs/archive', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: doc.archiveId || undefined,
          doc_ref: doc.ref,
          archived: false,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Restore failed');
      const replaced = ((j?.replaced ?? []) as Array<{ ref: string }>).map((d) => d.ref);
      toast.success(`${doc.ref} is back.`, replaced.length > 0
        ? { description: `It is now the current copy; ${replaced.join(', ')} moved to Archived.` }
        : undefined);
      void fetchArchiveList(true);
    } catch (e: any) {
      toast.error(e.message ?? 'Failed to restore document');
    }
  }, []);

  const permanentlyDeleteArchivedDoc = useCallback(async (doc: RecentDoc) => {
    if (!confirm(`PERMANENTLY DELETE ${doc.ref} (${doc.school})? This cannot be undone.`)) return;
    try {
      const qs = doc.archiveId
        ? `id=${encodeURIComponent(doc.archiveId)}&permanent=1`
        : `ref=${encodeURIComponent(doc.ref)}&permanent=1`;
      const r = await fetch(`/api/billing/docs/archive?${qs}`, { method: 'DELETE' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Permanent delete failed');
      setRecentDocs(prev => {
        const updated = prev.filter(d => d.ref !== doc.ref);
        try { financeStore.setItem(DOCS_STORAGE_KEY, JSON.stringify(updated.filter(d => !d.archived).map(({ hasHtml, archiveId, entrySnapshot, ...rest }) => rest))); } catch { /* ignore */ }
        return updated;
      });
      if (editingDoc?.ref === doc.ref) {
        setEditingDoc(null);
        setManualDocRef('');
      }
      toast.success(`Permanently deleted ${doc.ref}.`);
    } catch (e: any) {
      toast.error(e.message ?? 'Failed to permanently delete document');
    }
  }, [editingDoc]);

  const clearRecentDocs = useCallback(async () => {
    if (recentDocs.length === 0) return;
    const active = recentDocs.filter((d) => !d.archived);
    if (active.length === 0) return;
    if (!confirm(`Archive all ${active.length} saved document(s)? You can bring them back from Show Archived.`)) return;
    const results = await Promise.all(
      active.map((doc) => {
        const qs = doc.archiveId
          ? `id=${encodeURIComponent(doc.archiveId)}`
          : `ref=${encodeURIComponent(doc.ref)}`;
        return fetch(`/api/billing/docs/archive?${qs}`, { method: 'DELETE' }).then((r) => r.ok, () => false);
      }),
    );
    const failed = results.filter((ok) => !ok).length;
    setEditingDoc(null);
    setManualDocRef('');
    try { financeStore.removeItem(DOCS_STORAGE_KEY); } catch { /* ignore */ }
    if (failed > 0) toast.error(`${failed} of ${active.length} documents could not be archived. Please try again.`);
    else toast.success('All saved documents archived.');
    void fetchArchiveList(showArchivedDocs);
  }, [recentDocs, fetchArchiveList, showArchivedDocs]);

  /** Archive copies that newer term documents already replace, after showing exactly which. */
  const tidyDuplicates = useCallback(async () => {
    const call = async (dryRun: boolean) => {
      const r = await fetch('/api/billing/docs/archive/dedupe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun, schoolId: listSchoolId || undefined }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || 'Could not tidy up');
      return (j?.data?.archived ?? []) as Array<{ ref: string; replacedBy: string[] }>;
    };
    try {
      const found = await call(true);
      if (found.length === 0) { toast.info('No duplicates found.'); return; }
      const lines = found.map((d) => `• ${d.ref} — already covered by ${d.replacedBy.join(' and ')}`).join('\n');
      if (!confirm(`Move ${found.length} duplicate document(s) to Archived?\n\n${lines}\n\nNothing is deleted. You can bring them back any time.`)) return;
      const done = await call(false);
      toast.success(`${done.length} duplicate${done.length === 1 ? '' : 's'} moved to Archived.`);
      void fetchArchiveList(showArchivedDocs);
    } catch (e: any) {
      toast.error(e?.message ?? 'Could not tidy up duplicates');
    }
  }, [fetchArchiveList, showArchivedDocs, listSchoolId]);

  /** Join a session's term documents into one printable view. Built on demand, never saved. */
  const viewDocsAsOne = useCallback(async (docs: RecentDoc[], title: string) => {
    const busy = toast.loading('Putting the documents together…');
    try {
      const htmls = await Promise.all(docs.map(async (doc) => {
        const r = await fetch(`/api/billing/docs/archive?ref=${encodeURIComponent(doc.ref)}`, { cache: 'no-store' });
        const j = await r.json().catch(() => ({}));
        const html = j?.data?.html_body || j?.data?.metadata?.html;
        // Fail instead of quietly leaving a term out of a money document.
        if (!r.ok || typeof html !== 'string' || !html) throw new Error(`${doc.ref} could not be opened, so the combined view was not made.`);
        return html;
      }));
      setViewerDoc({ doc: docs[0], title, html: joinPrintableDocuments(title, htmls), combined: true });
    } catch (e: any) {
      toast.error(e?.message ?? 'Could not build the combined view');
    } finally {
      toast.dismiss(busy);
    }
  }, []);

  const fmt = (n: number, cur = 'NGN') =>
    cur === 'USD'
      ? `$${n.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
      : `₦${n.toLocaleString('en-NG')}`;

  const logoSrc = typeof window !== 'undefined' ? `${window.location.origin}/logo.png` : '/logo.png';

  const termLabel = schoolSessionDisplay(academicYear, termNumber);
  const school = schools.find(s => s.id === schoolId);

  const buildShortDocRef = useCallback((kindCode: 'STMT' | 'RCPT' | 'ATT' | 'SLIP') => {
    const words = (school?.name || 'SCH')
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((w) => w.length > 0 && !/^(of|the|and|for|school|schools|group)$/i.test(w));
    const prefix =
      words.length === 0
        ? 'SCH'
        : words.length === 1
          ? words[0].slice(0, 4).toUpperCase()
          : words.map((w) => w[0]).join('').slice(0, 4).toUpperCase();
    const yr = String(academicYear || new Date().getFullYear()).slice(-2);
    const termTag = `T${termNumber || '1'}`;
    const clsTag = gradeFilter ? `-${gradeFilter.replace(/\s+/g, '').toUpperCase().slice(0, 4)}` : '';
    return `${prefix}-${yr}${termTag}${clsTag}-${kindCode}`;
  }, [school?.name, academicYear, termNumber, gradeFilter]);

  const saveReceiptsToCloud = useCallback(async (overrideReceipts?: Record<string, { receiptNo: string; datePaid?: string; amount?: string }>) => {
    if (!schoolId || !isAdmin) return;
    const receiptsToSave = overrideReceipts ?? manualReceipts;
    const filledEntries = Object.values(receiptsToSave).filter((v) => v.receiptNo?.trim() || v.datePaid?.trim() || v.amount?.trim());
    if (filledEntries.length === 0) {
      toast.error('Fill or upload at least one student receipt before saving to cloud.');
      return;
    }
    setSavingReceiptsCloud(true);
    try {
      const ledgerRef = editingDoc?.ref || manualDocRef.trim() || buildShortDocRef('RCPT');
      const totalAmount = filledEntries.reduce((sum, v) => sum + (parseFloat(v.amount || flatRate || '0') || 0), 0);
      const snapshot: BillingEntrySnapshot = {
        ...buildEntrySnapshot(docType === 'settlement_pack' ? 'payment_register' : docType, school?.name),
        manualReceipts: receiptsToSave,
      };
      const res = await fetch('/api/billing/docs/archive', {
        method: editingDoc ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editingDoc ? { id: editingDoc.archiveId || undefined, doc_ref: editingDoc.ref } : { doc_ref: ledgerRef }),
          doc_type: 'payment_register',
          school_id: schoolId,
          school_name: school?.name || schoolId,
          term_label: termLabel,
          amount: totalAmount,
          currency,
          student_count: filledEntries.length,
          period_label: termLabel,
          metadata: {
            variant: 'payment_register',
            document_title: DOC_META.payment_register.title,
            document_code: DOC_META.payment_register.code,
            academic_year: academicYear,
            term_number: termNumber,
            entry_snapshot: snapshot,
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to save receipts to cloud');
      const savedId = json?.data?.id as string | undefined;
      const nowIso = new Date().toISOString();
      setRecentDocs((prev) => {
        const entry: RecentDoc = {
          ref: ledgerRef,
          type: 'payment_register',
          school: school?.name || schoolId,
          schoolId,
          term: termLabel,
          academicYear,
          termNumber,
          amount: totalAmount,
          currency,
          studentCount: filledEntries.length,
          date: editingDoc?.date || nowIso,
          updatedAt: nowIso,
          archiveId: savedId || editingDoc?.archiveId,
          hasHtml: Boolean(editingDoc?.hasHtml),
          hasSnapshot: true,
          entrySnapshot: snapshot,
        };
        return [entry, ...prev.filter((d) => d.ref !== ledgerRef)].slice(0, 40);
      });
      toast.success(`Saved ${filledEntries.length} receipt${filledEntries.length === 1 ? '' : 's'} to cloud database (${ledgerRef}) — synced across all devices!`);
    } catch (e: any) {
      toast.error(e?.message || 'Could not save receipts to cloud database.');
    } finally {
      setSavingReceiptsCloud(false);
    }
  }, [schoolId, isAdmin, manualReceipts, editingDoc, manualDocRef, academicYear, termNumber, flatRate, buildEntrySnapshot, docType, school, termLabel, currency]);

  // ── Create school invoice from attendance roster total ────────────
  const createInvoiceFromRoster = useCallback(async () => {
    if (!rosterResult?.total || !schoolId) return;
    setCreatingInvoice(true);
    setInvoiceCreated(null);
    try {
      const dueDate = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
      const dateRange = dateFrom && dateTo
        ? ` (${fmtDmy(dateFrom)} – ${fmtDmy(dateTo)})`
        : '';
      const response = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          school_id: schoolId, stream: 'school', currency, amount: rosterResult.total, status: 'sent', due_date: dueDate,
          items: [{
            description: `Attendance-based STEM sessions${dateRange}`,
            quantity: rosterResult.studentCount,
            unit_price: rosterResult.rate ?? Math.round(rosterResult.total / rosterResult.studentCount),
            total: rosterResult.total,
          }],
          metadata: {
            ...buildSchoolTermMetadata(academicYear, termNumber, {
              payment_method: 'bank_transfer',
              attendance_doc_ref: rosterResult.docRef,
              date_from: dateFrom || null,
              date_to: dateTo || null,
            }),
          },
          notes: `Auto-generated from Attendance Billing Roster ${rosterResult.docRef}`,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Failed to create roster invoice');
      const data = result.data;
      setInvoiceCreated({ id: data.id, invoice_number: data.invoice_number });
      setRosterResult(null);
      // Update the recent doc entry with the invoice number
      setRecentDocs(prev => {
        const updated = prev.map(d =>
          d.ref === rosterResult.docRef ? { ...d, invoiceNumber: data.invoice_number } : d
        );
        try { financeStore.setItem(DOCS_STORAGE_KEY, JSON.stringify(updated)); } catch { /* ignore */ }
        return updated;
      });
    } catch (e: any) {
      alert(e.message ?? 'Failed to create invoice');
    } finally {
      setCreatingInvoice(false);
    }
  }, [rosterResult, schoolId, currency, termNumber, academicYear, termLabel, dateFrom, dateTo]);

  // ── Build and print Payment Register ─────────────────────────────
  const generatePaymentRegister = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setRosterResult(null);
    setInvoiceCreated(null);
    try {
      const regRes = await fetch(buildRegisterQueryUrl(), { cache: 'no-store' });
      const regJson = await regRes.json().catch(() => ({}));
      if (!regRes.ok) throw new Error(regJson.error || 'Failed to load payment register data');
      const invoices: InvoiceRow[] = (regJson.data?.invoices ?? []) as InvoiceRow[];
      const receipts: ReceiptRow[] = (regJson.data?.receipts ?? []) as ReceiptRow[];
      const allStudents = (regJson.data?.students ?? []) as StudentRow[];
      const paidOrBilledIds = new Set<string>([
        ...invoices.map((i) => i.portal_user_id).filter((x): x is string => Boolean(x)),
        ...receipts.map((r) => r.portal_user_id).filter((x): x is string => Boolean(x)),
      ]);
      const confirmedOnly = allStudents.filter(
        (s) => s.session_status !== 'carryover_unconfirmed' || paidOrBilledIds.has(s.id),
      );
      const scopedStudents = (currentSessionOnly && !includeHistorical && !isHistoricalSelected && !selectedClassId)
        ? (confirmedOnly.length > 0 ? confirmedOnly : allStudents)
        : allStudents;
      const students: StudentRow[] = byGrade(scopedStudents, gradeFilter);

      const invMap: Record<string, InvoiceRow> = {};
      invoices.forEach(inv => {
        if (!inv.portal_user_id) return;
        const ex = invMap[inv.portal_user_id];
        if (!ex || inv.status === 'paid') invMap[inv.portal_user_id] = inv;
      });
      const recMap: Record<string, ReceiptRow> = {};
      receipts.forEach(rec => {
        if (!rec.portal_user_id) return;
        if (!recMap[rec.portal_user_id]) recMap[rec.portal_user_id] = rec;
      });

      const rate = parseFloat(flatRate) || null;
      const fmtDate = (d: string) => fmtDmy(d);
      const today = fmtDmy(new Date());
      const docRef = (!saveAsNewCopyRef.current && (manualDocRef.trim() || editingDoc?.ref))
        || buildShortDocRef('RCPT');
      const invRef = linkedInvoice?.invoice_number ?? null;
      const writeLine = '<span style="display:inline-block;width:85%;border-bottom:1px solid #9ca3af;height:13px">&nbsp;</span>';

      let paidCount = 0;
      let totalCollected = 0;

      type RegisterRenderRow = {
        full_name: string;
        grade: string;
        cls: string;
        amount: number;
        isPaid: boolean;
        hasReceipt: boolean;
        receiptNoHtml: string;
        receiptBold: boolean;
        datePaid: string;
        status: string;
        statusColor: string;
      };

      const sheetLookup = loadManualSheetLookup();
      const matchedSheetNames = new Set<string>();
      const matchedSheetIds = new Set<string>();
      const computedRows: RegisterRenderRow[] = students.map((s) => {
        const inv = invMap[s.id];
        const rec = recMap[s.id];
        const normName = String(s.full_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if (s.id) matchedSheetIds.add(s.id);
        if (normName) matchedSheetNames.add(normName);
        const sheetManual = sheetLookup.byId.get(s.id) ?? (normName ? sheetLookup.byName.get(normName) : undefined);
        const directManual = manualReceipts[s.id];
        const manual = {
          receiptNo: directManual?.receiptNo?.trim() || sheetManual?.receiptNo || '',
          datePaid: directManual?.datePaid?.trim() || sheetManual?.datePaid || '',
          amount: directManual?.amount?.trim() || sheetManual?.amount || '',
        };
        const manualNo = manual.receiptNo;
        const manualAmt = manual.amount ? parseFloat(manual.amount) : null;
        const hasManualPaid = Boolean(manualNo);
        const isPaid = Boolean(rec || inv?.status === 'paid' || hasManualPaid);
        const amount = (manualAmt && !Number.isNaN(manualAmt) ? manualAmt : null) ?? rec?.amount ?? inv?.amount ?? (rate ?? 0);
        if (isPaid) {
          paidCount++;
          totalCollected += amount || 0;
        }
        const status = isPaid ? 'PAID' : inv ? inv.status.toUpperCase() : (blankFillLines ? '' : 'PENDING');
        const statusColor = isPaid
          ? '#059669' : inv?.status === 'sent' ? '#d97706' : '#6b7280';
        const receiptNoHtml = manualNo || rec?.receipt_number || (blankFillLines ? writeLine : '—');
        const datePaid = manual?.datePaid
          ? fmtDate(manual.datePaid)
          : rec?.issued_at
            ? fmtDate(rec.issued_at)
            : (blankFillLines ? writeLine : '—');
        const identity = resolveReportClassIdentity({ studentGrade: s.grade, sectionClass: s.section_class });
        const grade = normalizeCollectionClass(identity.classLabel || '') || identity.classLabel || 'Unassigned';
        const cls = identity.sectionLabel || '—';
        return {
          full_name: s.full_name,
          grade,
          cls,
          amount,
          isPaid,
          hasReceipt: Boolean(manualNo || rec?.receipt_number),
          receiptNoHtml,
          receiptBold: Boolean(manualNo || rec?.receipt_number),
          datePaid,
          status,
          statusColor,
        };
      });

      // Include any manual / AI-imported students from Fee Collection Schedule not yet in portal_users
      for (const mRow of sheetLookup.allRows) {
        const normName = String(mRow.full_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if ((mRow.student_id && matchedSheetIds.has(mRow.student_id)) || (normName && matchedSheetNames.has(normName))) {
          continue;
        }
        const identity = resolveReportClassIdentity({ studentGrade: mRow.class_label, sectionClass: mRow.class_label });
        if (gradeFilter && !matchesClassFilter(mRow.class_label || '', gradeFilter)) continue;
        const mReceipt = String(mRow.receipt_no || '').trim();
        const mAmt = Number(mRow.amount) > 0 ? Number(mRow.amount) : (rate ?? 0);
        const mPaid = Boolean(mReceipt || mAmt > 0);
        if (mPaid) {
          paidCount++;
          totalCollected += mAmt;
        }
        computedRows.push({
          full_name: mRow.full_name.trim(),
          grade: normalizeCollectionClass(identity.classLabel || mRow.class_label || '') || mRow.class_label || 'Unassigned',
          cls: identity.sectionLabel || '—',
          amount: mAmt,
          isPaid: mPaid,
          hasReceipt: Boolean(mReceipt),
          receiptNoHtml: mReceipt || (blankFillLines ? writeLine : '—'),
          receiptBold: Boolean(mReceipt),
          datePaid: mRow.payment_date ? fmtDate(mRow.payment_date) : (blankFillLines ? writeLine : '—'),
          status: mPaid ? 'PAID' : 'PENDING',
          statusColor: mPaid ? '#059669' : '#6b7280',
        });
      }

      const regColCount = 4 + (showColSection ? 1 : 0) + (showColReceipt ? 1 : 0) + (showColDate ? 1 : 0) + (showColStatus ? 1 : 0);
      const regHeadersHtml = [
        '<th style="width:4%;text-align:center">#</th>',
        '<th>Student Full Name</th>',
        '<th style="width:10%;text-align:center">Class</th>',
        showColSection ? '<th style="width:13%;text-align:center">Section</th>' : '',
        '<th style="width:12%;text-align:right">Amount</th>',
        showColReceipt ? '<th style="width:14%;text-align:center">Receipt No.</th>' : '',
        showColDate ? '<th style="width:13%;text-align:center">Date of Payment</th>' : '',
        showColStatus ? '<th style="width:10%;text-align:center">Status</th>' : '',
      ].filter(Boolean).join('');

      const renderRegRow = (r: RegisterRenderRow, num: number) => {
        const pillCls = r.isPaid ? 'badge-paid' : r.status === 'SENT' ? 'badge-sent' : 'badge-pending';
        return `<tr>
          <td class="num-cell" style="text-align:center;color:#94a3b8">${num}</td>
          <td style="font-weight:700">${r.full_name}</td>
          <td class="num-cell" style="text-align:center;font-weight:700">${r.grade}</td>
          ${showColSection ? `<td style="text-align:center;font-size:9.5px">${r.cls}</td>` : ''}
          <td class="num-cell" style="text-align:right;font-weight:700">${r.amount ? fmt(r.amount, currency) : (blankFillLines ? writeLine : '—')}</td>
          ${showColReceipt ? `<td class="num-cell" style="text-align:center;font-family:monospace;font-size:9.5px;font-weight:${r.receiptBold ? '800' : '400'}">${r.receiptNoHtml}</td>` : ''}
          ${showColDate ? `<td class="num-cell" style="text-align:center;font-size:9.5px">${r.datePaid}</td>` : ''}
          ${showColStatus ? `<td style="text-align:center">${r.status ? `<span class="badge-pill ${pillCls}">${r.status}</span>` : writeLine}</td>` : ''}
        </tr>`;
      };

      const regGroups = groupBillingRowsByClass(computedRows, {
        getClass: (r) => r.grade,
        getName: (r) => r.full_name,
        getAmount: (r) => (r.isPaid ? r.amount : 0),
        isPaid: (r) => r.isPaid,
        hasReceipt: (r) => r.hasReceipt,
        groupByParentGrade: true,
      });

      const rows = groupPdfByClass && regGroups.length > 1
        ? regGroups.map((grp) => `
            <tr class="class-band">
              <td colspan="${regColCount}" style="background:#d1fae5;color:#065f46;font-weight:900;font-size:9.5px;text-transform:uppercase;letter-spacing:.4px;padding:5.5px 8px;border-top:2px solid #059669">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                  <span>${grp.classLabel}</span>
                  <span style="font-weight:800;color:#047857">${grp.studentCount} Student${grp.studentCount === 1 ? '' : 's'} · ${grp.paidCount} Paid · ${grp.studentCount - grp.paidCount} Pending · Collected: ${fmt(grp.totalAmount, currency)}</span>
                </div>
              </td>
            </tr>
            ${grp.rows.map((r, idx) => renderRegRow(r, idx + 1)).join('')}
          `).join('')
        : computedRows.map((r, i) => renderRegRow(r, i + 1)).join('');

      const totalRegStudents = computedRows.length;
      const pendingCount = Math.max(0, totalRegStudents - paidCount);
      const regReceiptedCount = computedRows.filter((r) => r.hasReceipt).length;
      const rPct = Math.min(100, Math.max(0, parseFloat(docRillcodPct) || 0));
      const sPct = Math.max(0, Math.round((100 - rPct) * 100) / 100);
      const rillcodDue = Math.round((totalCollected * rPct) / 100);
      const schoolRetained = Math.max(0, totalCollected - rillcodDue);
      const regCollectionPct = totalRegStudents > 0 ? Math.min(100, Math.round((paidCount / totalRegStudents) * 100)) : 0;

      const regTfootHtml = totalRegStudents > 0
        ? `<tfoot>
            <tr style="background:#ecfdf5;font-weight:900;border-top:2px solid #065f46">
              <td class="num-cell" style="text-align:center">—</td>
              <td style="font-weight:900;text-transform:uppercase;color:#064e3b">GRAND TOTAL (${totalRegStudents} STUDENT${totalRegStudents === 1 ? '' : 'S'})</td>
              <td style="text-align:center;color:#065f46">${gradeFilter || 'All'}</td>
              ${showColSection ? '<td style="text-align:center">—</td>' : ''}
              <td class="num-cell" style="text-align:right;font-weight:900;color:#064e3b;font-size:11px">${fmt(totalCollected, currency)}</td>
              ${showColReceipt ? `<td style="text-align:center;font-weight:800;color:#065f46">${regReceiptedCount} Receipted</td>` : ''}
              ${showColDate ? '<td style="text-align:center">—</td>' : ''}
              ${showColStatus ? `<td style="text-align:center;font-weight:800;color:#065f46">${paidCount} Paid / ${pendingCount} Pend</td>` : ''}
            </tr>
          </tfoot>`
        : '';

      const regClassSummaryHtml = groupPdfByClass && regGroups.length > 1
        ? buildClassSummaryTableHtml(regGroups, {
          accentHex: '059669',
          fmtMoney: (n) => fmt(n, currency),
          mode: 'register',
          showSplit: showDocSplit,
          rillcodPct: rPct,
        })
        : '';

      const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<title>${DOC_META.payment_register.code} · ${DOC_META.payment_register.title} — ${school?.name}</title>
<style>
${printDocCss({ accent: '059669', accentSoft: 'f0fdf4', pageSize: 'A4 landscape', footerRef: `${BRAND.name} · ${DOC_META.payment_register.title} · Ref ${docRef}` })}
</style></head><body>
<div class="header keep">
  <div class="logo-block">
    <img src="${logoSrc}" class="logo" onerror="this.style.display='none'" />
    <div>${brandOrgBlock()}</div>
  </div>
  <div class="doc-badge">
    <div class="doc-title">${DOC_META.payment_register.title}</div>
    <div class="doc-meta-line">Ref: <span class="doc-ref">${docRef}</span> &nbsp;·&nbsp; ${today}</div>
  </div>
</div>

<div class="meta-strip keep">
  <div><strong>School:</strong> ${school?.name}${gradeFilter ? ` (${gradeFilter})` : ''}</div>
  <div><strong>Period:</strong> ${termLabel}</div>
  ${invRef ? `<div><strong>Invoice:</strong> ${invRef}</div>` : ''}
  ${rate ? `<div><strong>Rate:</strong> ${fmt(rate, currency)}/student</div>` : ''}
  <div><strong>Status:</strong> ${paidCount}/${totalRegStudents} Paid (${regCollectionPct}%)</div>
</div>

<div class="kpi-strip keep">
  <div class="kpi-item">
    <div class="kpi-lbl">Total Students</div>
    <div class="kpi-val">${totalRegStudents}</div>
  </div>
  <div class="kpi-item">
    <div class="kpi-lbl">Collection Rate</div>
    <div class="kpi-val">${paidCount}/${totalRegStudents} <span style="font-size:10px;color:#059669">(${regCollectionPct}%)</span></div>
    <div class="kpi-bar"><div class="kpi-bar-fill" style="width:${regCollectionPct}%"></div></div>
  </div>
  <div class="kpi-item">
    <div class="kpi-lbl">Gross Collected</div>
    <div class="kpi-val">${fmt(totalCollected, currency)}</div>
  </div>
  ${showDocSplit && totalCollected > 0 ? `
    <div class="kpi-item">
      <div class="kpi-lbl">School Share (${sPct}%)</div>
      <div class="kpi-val">${fmt(schoolRetained, currency)}</div>
    </div>
    <div class="kpi-item accent">
      <div class="kpi-lbl">Net to Rillcod (${rPct}%)</div>
      <div class="kpi-val">${fmt(rillcodDue, currency)}</div>
    </div>
  ` : `
    <div class="kpi-item accent">
      <div class="kpi-lbl">Total Collected</div>
      <div class="kpi-val">${fmt(totalCollected, currency)}</div>
    </div>
  `}
</div>

<table>
<thead><tr>${regHeadersHtml}</tr></thead>
<tbody>${rows}</tbody>
${regTfootHtml}
</table>

<div class="after-table">
${showBottomSummary ? `${regClassSummaryHtml}<div class="summary-bar keep">
  <div class="sum-cell"><div class="sum-lbl">Students</div><div class="sum-val">${totalRegStudents}</div></div>
  <div class="sum-cell"><div class="sum-lbl">Paid / Pending</div><div class="sum-val">${paidCount} / ${pendingCount}</div></div>
  <div class="sum-cell"><div class="sum-lbl">Gross Collected</div><div class="sum-val">${fmt(totalCollected, currency)}</div></div>
  ${showDocSplit && totalCollected > 0 ? `
    <div class="sum-cell"><div class="sum-lbl">School (${sPct}%)</div><div class="sum-val">${fmt(schoolRetained, currency)}</div></div>
    <div class="sum-cell highlight"><div class="sum-lbl">Net to Rillcod (${rPct}%)</div><div class="sum-val">${fmt(rillcodDue, currency)}</div></div>
  ` : ''}
</div>` : ''}

${brandSigFooter(`Prepared by: ${profile?.full_name ?? 'Staff'}${profile?.role ? ` · ${profile.role}` : ''}`)}
${brandFooterContact(docRef)}
</div>
<script>window.onload = () => { setTimeout(() => window.print(), 500); }</script>
</body></html>`;

      setLastStudents(
        computedRows.map((r) => ({
          name: r.full_name,
          grade: r.grade || '',
          cls: r.cls === '—' ? '' : r.cls,
          amount: r.amount > 0 ? r.amount : null,
          receiptNumber: r.hasReceipt ? r.receiptNoHtml.replace(/<[^>]+>/g, '').trim() : undefined,
          paymentDate: r.datePaid && r.datePaid !== '—' && !r.datePaid.includes('<span') ? r.datePaid : undefined,
          status: r.isPaid ? 'Paid' : 'Pending',
          statusColor: r.isPaid ? '#059669' : '#d97706',
        })),
      );
      setLastStatementHtml(html);

      const w = window.open('', '_blank', 'width=1100,height=820');
      if (!w) {
        setPreviewHtml(html.replace(/<script>[\s\S]*?<\/script>/gi, ''));
        toast.info('Opened live preview below — tap Print inside the preview or download PDF / Word / Excel.');
      } else {
        w.document.write(html);
        w.document.close();
      }

      saveRecentDoc({
        ref: docRef,
        type: 'payment_register',
        school: school?.name ?? schoolId,
        term: termLabel,
        amount: totalCollected,
        currency,
        date: new Date().toISOString(),
        studentCount: totalRegStudents,
        html,
      });
    } catch (e: any) {
      alert(e.message ?? 'Failed to generate document');
    } finally {
      setLoading(false);
    }
  }, [schoolId, termNumber, academicYear, flatRate, currency, school, profile, fmt, termLabel, linkedInvoice, saveRecentDoc, manualReceipts, loadManualSheetLookup, blankFillLines, showBottomSummary, showColDate, showColReceipt, showColSection, showColStatus, groupPdfByClass, showDocSplit, docRillcodPct, manualDocRef, gradeFilter, selectedClassId, includeHistorical, currentSessionOnly]); // eslint-disable-line

  // ── Build and print Attendance Roster ─────────────────────────────
  const generateAttendanceRoster = useCallback(async () => {
    if (!schoolId || !dateFrom || !dateTo) return;
    setLoading(true);
    setRosterResult(null);
    setInvoiceCreated(null);
    try {
      const attRes = await fetch(
        `/api/billing/docs/data?mode=attendance&schoolId=${encodeURIComponent(schoolId)}&dateFrom=${encodeURIComponent(dateFrom)}&dateTo=${encodeURIComponent(dateTo)}`,
        { cache: 'no-store' },
      );
      const attJson = await attRes.json().catch(() => ({}));
      if (!attRes.ok) throw new Error(attJson.error || 'Failed to load attendance');
      // Filtered once, here, so the session totals and headcount below match
      // the rows that are actually printed.
      const students = byGrade(
        ((attJson.data?.students ?? []) as Array<{ full_name: string; section_class: string; grade?: string; sessions: string[] }>).map((row) => ({
          full_name: row.full_name,
          section_class: row.section_class,
          grade: row.grade || '—',
          sessions: new Set(row.sessions || []),
        })),
        gradeFilter,
      );
      const rate = parseFloat(sessionRate) || null;
      const fmtDate = (d: string) => fmtDmy(d);
      const today = fmtDmy(new Date());
      const docRef = (!saveAsNewCopyRef.current && (manualDocRef.trim() || editingDoc?.ref))
        || buildShortDocRef('ATT');

      const attGroups = groupBillingRowsByClass(students, {
        getClass: (s) => normalizeCollectionClass(s.grade) || s.grade || 'Unassigned',
        getName: (s) => s.full_name,
        getAmount: (s) => (rate ? rate * s.sessions.size : 0),
        getSessions: (s) => s.sessions.size,
        groupByParentGrade: true,
      });

      const renderAttRow = (s: (typeof students)[number], num: number) => {
        const sessions = s.sessions.size;
        const amount = rate ? fmt(rate * sessions, currency) : `${sessions} sessions`;
        return `<tr>
          <td style="text-align:center;color:#9ca3af">${num}</td>
          <td style="font-weight:700">${s.full_name}</td>
          <td style="text-align:center;font-weight:700">${s.grade}</td>
          <td style="text-align:center;font-size:10px">${s.section_class}</td>
          <td style="text-align:center;font-weight:700">${sessions}</td>
          <td style="text-align:right;font-weight:700">${amount}</td>
          <td style="text-align:center"></td>
        </tr>`;
      };

      const rows = groupPdfByClass && attGroups.length > 1
        ? attGroups.map((grp) => `
            <tr class="class-band">
              <td colspan="7" style="background:#e0f2fe;color:#075985;font-weight:900;font-size:9.5px;text-transform:uppercase;letter-spacing:.4px;padding:5.5px 8px;border-top:2px solid #0369a1">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                  <span>${grp.classLabel}</span>
                  <span style="font-weight:800;color:#0369a1">${grp.studentCount} Student${grp.studentCount === 1 ? '' : 's'} · ${grp.totalSessions} Sessions${grp.totalAmount > 0 ? ` · ${fmt(grp.totalAmount, currency)}` : ''}</span>
                </div>
              </td>
            </tr>
            ${grp.rows.map((s, idx) => renderAttRow(s, idx + 1)).join('')}
          `).join('')
        : students.map((s, i) => renderAttRow(s, i + 1)).join('');

      const attClassSummaryHtml = groupPdfByClass && attGroups.length > 1
        ? buildClassSummaryTableHtml(attGroups, {
          accentHex: '0369a1',
          fmtMoney: (n) => fmt(n, currency),
          mode: 'attendance',
        })
        : '';

      const totalSessions = students.reduce((sum, s) => sum + s.sessions.size, 0);
      const totalOwed = rate ? students.reduce((sum, s) => sum + rate * s.sessions.size, 0) : null;

      // Save result before opening window so it's available even if popup is blocked
      setRosterResult({ total: totalOwed, studentCount: students.length, docRef, rate });

      // Scroll to result card
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200);

      const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<title>${DOC_META.attendance_roster.code} · ${DOC_META.attendance_roster.title} — ${school?.name}</title>
<style>
${printDocCss({ accent: '0369a1', accentSoft: 'f0f9ff', pageSize: 'A4 portrait' })}
</style></head><body>
<div class="header keep">
  <div class="logo-block">
    <img src="${logoSrc}" class="logo" onerror="this.style.display='none'" />
    <div>${brandOrgBlock()}</div>
  </div>
  <div class="doc-badge">
    <div class="doc-title">${DOC_META.attendance_roster.title}</div>
    <div class="doc-meta-line">Ref: <span class="doc-ref">${docRef}</span> &nbsp;·&nbsp; ${today}</div>
  </div>
</div>

<div class="meta-strip keep">
  <div><strong>School:</strong> ${school?.name}${gradeFilter ? ` (${gradeFilter})` : ''}</div>
  <div><strong>Period:</strong> ${fmtDate(dateFrom)} – ${fmtDate(dateTo)}</div>
  ${rate ? `<div><strong>Rate:</strong> ${fmt(rate, currency)}/session</div>` : ''}
</div>

<table>
<thead><tr>
  <th style="width:5%;text-align:center">#</th>
  <th style="width:28%">Student Full Name</th>
  <th style="width:12%;text-align:center">Class</th>
  <th style="width:16%;text-align:center">Section</th>
  <th style="width:12%;text-align:center">Sessions</th>
  <th style="width:17%;text-align:right">Amount</th>
  <th style="width:10%;text-align:center">Verified</th>
</tr></thead>
<tbody>${rows}</tbody>
${students.length > 0 ? `<tfoot>
  <tr style="background:#f0f9ff;font-weight:900;border-top:2px solid #0369a1">
    <td class="num-cell" style="text-align:center">—</td>
    <td style="font-weight:900;text-transform:uppercase;color:#0c4a6e">GRAND TOTAL (${students.length} STUDENT${students.length === 1 ? '' : 'S'})</td>
    <td style="text-align:center;color:#0369a1">${gradeFilter || 'All'}</td>
    <td style="text-align:center">—</td>
    <td class="num-cell" style="text-align:center;font-weight:900;color:#0c4a6e">${totalSessions}</td>
    <td class="num-cell" style="text-align:right;font-weight:900;color:#0c4a6e;font-size:11px">${totalOwed ? fmt(totalOwed, currency) : '—'}</td>
    <td style="text-align:center">—</td>
  </tr>
</tfoot>` : ''}
</table>

<div class="after-table">
${showBottomSummary ? `${attClassSummaryHtml}<div class="summary-bar keep">
  <div class="sum-cell"><div class="sum-lbl">Students Present</div><div class="sum-val">${students.length}</div></div>
  <div class="sum-cell"><div class="sum-lbl">Total Sessions</div><div class="sum-val">${totalSessions}</div></div>
  ${totalOwed ? `<div class="sum-cell highlight"><div class="sum-lbl">Total Amount Due</div><div class="sum-val">${fmt(totalOwed, currency)}</div></div>` : ''}
</div>` : ''}

<div class="note keep">
  <strong>Note:</strong> Confirms students who attended Rillcod STEM sessions during the stated period. Remittance due within 14 days.
</div>

${brandSigFooter(`Prepared by: ${profile?.full_name ?? 'Staff'} · Rillcod Technologies`)}
${brandFooterContact(docRef)}
</div>
<script>window.onload = () => { setTimeout(() => window.print(), 500); }</script>
</body></html>`;

      setLastStudents(
        students.map((s) => ({
          name: s.full_name,
          grade: s.grade || '',
          cls: s.section_class || '',
          amount: rate ? s.sessions.size * rate : null,
          sessions: s.sessions.size,
          status: `${s.sessions.size} session${s.sessions.size === 1 ? '' : 's'}`,
          statusColor: '#0284c7',
        })),
      );
      setLastStatementHtml(html);

      saveRecentDoc({
        ref: docRef,
        type: 'attendance_roster',
        school: school?.name ?? schoolId,
        term: `${fmtDate(dateFrom)} – ${fmtDate(dateTo)}`,
        amount: totalOwed ?? undefined,
        currency,
        date: new Date().toISOString(),
        studentCount: students.length,
        html,
      });

      const w = window.open('', '_blank', 'width=960,height=820');
      if (!w) { alert('Pop-up blocked — please allow pop-ups for printing. Your result is saved below — click "Create Invoice" to continue.'); return; }
      w.document.write(html);
      w.document.close();
    } catch (e: any) {
      alert(e.message ?? 'Failed to generate document');
    } finally {
      setLoading(false);
    }
  }, [schoolId, dateFrom, dateTo, sessionRate, currency, school, profile, fmt, saveRecentDoc]); // eslint-disable-line

  // ── Build and print unified School Billing Statement ──────────────
  const generateBillingStatement = useCallback(async (modeOverride?: 'combined' | 'individual' | 'preview') => {
    const activePrintMode = modeOverride ?? printMode;
    if (!schoolId) return;
    if (billStyle === 'attendance' && (!dateFrom || !dateTo)) return;
    setLoading(true);
    setRosterResult(null);
    setInvoiceCreated(null);
    setPreviewHtml(null);
    try {
      const rate = parseFloat(billStyle === 'attendance' ? sessionRate : flatRate) || null;
      const fmtDate = (d: string) => fmtDmy(d);
      const today = fmtDmy(new Date());
      const sheetLookup = loadManualSheetLookup();

      // ── Collect student billing data ────────────────────────────────
      let students: StudentBillingData[] = [];
      let totalAmount = 0;

      if (billStyle === 'payment') {
        const stmtRegRes = await fetch(buildRegisterQueryUrl(), { cache: 'no-store' });
        const stmtRegJson = await stmtRegRes.json().catch(() => ({}));
        if (!stmtRegRes.ok) throw new Error(stmtRegJson.error || 'Failed to load billing statement data');
        const invoices: InvoiceRow[] = (stmtRegJson.data?.invoices ?? []) as InvoiceRow[];
        const receipts: ReceiptRow[] = (stmtRegJson.data?.receipts ?? []) as ReceiptRow[];
        const allStmtStudents = (stmtRegJson.data?.students ?? []) as StudentRow[];
        const paidOrBilledIds = new Set<string>([
          ...invoices.map((i) => i.portal_user_id).filter((x): x is string => Boolean(x)),
          ...receipts.map((r) => r.portal_user_id).filter((x): x is string => Boolean(x)),
        ]);
        const confirmedStmt = allStmtStudents.filter(
          (s) => s.session_status !== 'carryover_unconfirmed' || paidOrBilledIds.has(s.id),
        );
        const scopedStmt = (currentSessionOnly && !includeHistorical && !isHistoricalSelected && !selectedClassId)
          ? (confirmedStmt.length > 0 ? confirmedStmt : allStmtStudents)
          : allStmtStudents;
        const rawStudents: StudentRow[] = byGrade(scopedStmt, gradeFilter);
        const invMap: Record<string, InvoiceRow> = {};
        invoices.forEach(inv => { if (inv.portal_user_id && (!invMap[inv.portal_user_id] || inv.status === 'paid')) invMap[inv.portal_user_id] = inv; });
        const recMap: Record<string, ReceiptRow> = {};
        receipts.forEach(rec => { if (rec.portal_user_id && !recMap[rec.portal_user_id]) recMap[rec.portal_user_id] = rec; });
        const matchedStmtIds = new Set<string>();
        const matchedStmtNames = new Set<string>();
        students = rawStudents.map(s => {
          const inv = invMap[s.id]; const rec = recMap[s.id];
          const normName = String(s.full_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
          if (s.id) matchedStmtIds.add(s.id);
          if (normName) matchedStmtNames.add(normName);
          const sheetManual = sheetLookup.byId.get(s.id) ?? (normName ? sheetLookup.byName.get(normName) : undefined);
          const directManual = manualReceipts[s.id];
          const manual = {
            receiptNo: directManual?.receiptNo?.trim() || sheetManual?.receiptNo || '',
            datePaid: directManual?.datePaid?.trim() || sheetManual?.datePaid || '',
            amount: directManual?.amount?.trim() || sheetManual?.amount || '',
          };
          const manualNo = manual.receiptNo;
          const manualAmt = manual.amount ? parseFloat(manual.amount) : null;
          const isPaid = Boolean(rec || inv?.status === 'paid' || manualNo);
          const amt = (manualAmt && !Number.isNaN(manualAmt) ? manualAmt : null) ?? rec?.amount ?? inv?.amount ?? (rate ?? null);
          if (amt) totalAmount += amt;
          const status = isPaid ? 'PAID' : inv ? inv.status.toUpperCase() : (blankFillLines ? '' : 'PENDING');
          const col = isPaid ? '#059669' : inv?.status === 'sent' ? '#d97706' : '#6b7280';
          const datePaid = manual.datePaid
            ? fmtDate(manual.datePaid)
            : rec?.issued_at
              ? fmtDate(rec.issued_at)
              : (blankFillLines ? '________' : '—');
          const identity = resolveReportClassIdentity({ studentGrade: s.grade, sectionClass: s.section_class });
          return {
            name: s.full_name,
            grade: identity.classLabel || '—',
            cls: identity.sectionLabel || '—',
            amount: amt,
            receiptNumber: manualNo || rec?.receipt_number || (blankFillLines ? '________' : '—'),
            paymentDate: datePaid,
            status,
            statusColor: col,
          };
        });

        // Include any manual / AI-imported students from Fee Collection Schedule not yet in portal_users
        for (const mRow of sheetLookup.allRows) {
          const normName = String(mRow.full_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
          if ((mRow.student_id && matchedStmtIds.has(mRow.student_id)) || (normName && matchedStmtNames.has(normName))) {
            continue;
          }
          if (gradeFilter && !matchesClassFilter(mRow.class_label || '', gradeFilter)) continue;
          const identity = resolveReportClassIdentity({ studentGrade: mRow.class_label, sectionClass: mRow.class_label });
          const mReceipt = String(mRow.receipt_no || '').trim();
          const mAmt = Number(mRow.amount) > 0 ? Number(mRow.amount) : (rate ?? null);
          if (mAmt) totalAmount += mAmt;
          const mPaid = Boolean(mReceipt || (mAmt && mAmt > 0));
          students.push({
            name: mRow.full_name.trim(),
            grade: normalizeCollectionClass(identity.classLabel || mRow.class_label || '') || mRow.class_label || '—',
            cls: identity.sectionLabel || '—',
            amount: mAmt,
            receiptNumber: mReceipt || (blankFillLines ? '________' : '—'),
            paymentDate: mRow.payment_date ? fmtDate(mRow.payment_date) : (blankFillLines ? '________' : '—'),
            status: mPaid ? 'PAID' : 'PENDING',
            statusColor: mPaid ? '#059669' : '#6b7280',
          });
        }
      } else {
        const stmtAttRes = await fetch('/api/billing/docs/data?mode=attendance&schoolId=' + encodeURIComponent(schoolId) + '&dateFrom=' + encodeURIComponent(dateFrom) + '&dateTo=' + encodeURIComponent(dateTo), { cache: 'no-store' });
        const stmtAttJson = await stmtAttRes.json().catch(() => ({}));
        if (!stmtAttRes.ok) throw new Error(stmtAttJson.error || 'Failed to load attendance');
        byGrade(
          (stmtAttJson.data?.students ?? []) as Array<{ full_name: string; section_class: string; grade?: string; sessions: string[] }>,
          gradeFilter,
        ).forEach((row) => {
          const sessionCount = (row.sessions || []).length;
          const amt = rate ? rate * sessionCount : null;
          if (amt) totalAmount += amt;
          const identity = resolveReportClassIdentity({ studentGrade: row.grade, sectionClass: row.section_class });
          students.push({ name: row.full_name, grade: identity.classLabel || '—', cls: identity.sectionLabel || '—', amount: amt, sessions: sessionCount, status: 'PENDING', statusColor: '#d97706' });
        });
      }

      // Snapshot students for CSV export
      setLastStudents(students);

      const docRef = (!saveAsNewCopyRef.current && (manualDocRef.trim() || editingDoc?.ref))
        || buildShortDocRef(activePrintMode === 'individual' ? 'SLIP' : 'STMT');

      // Look up school invoice
      const linkedRes = await fetch('/api/billing/docs/data?mode=linked&schoolId=' + encodeURIComponent(schoolId) + '&academicYear=' + encodeURIComponent(academicYear) + '&termNumber=' + encodeURIComponent(termNumber), { cache: 'no-store' });
      const linkedJson = await linkedRes.json().catch(() => ({}));
      const schoolInv = (linkedJson.data?.invoice ?? null) as (LinkedInvoice & { due_date?: string | null; payment_link?: string | null }) | null;
      const invoiceTotal = totalAmount > 0 ? totalAmount : (schoolInv ? Number(schoolInv.amount) : 0);
      const invoiceRef = manualDocRef.trim() || schoolInv?.invoice_number || docRef;
      const dueDate = schoolInv?.due_date ?? new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
      const periodLabel = billStyle === 'payment' ? termLabel : `${fmtDate(dateFrom)} – ${fmtDate(dateTo)}`;

      // Bank payment instructions
      const bankHtml = bankAccounts.length > 0
        ? bankAccounts.slice(0, 2).map(a => `<div style="padding:10px 14px;border:1px solid #e5e7eb;border-radius:6px;margin-top:8px"><div style="font-size:9px;font-weight:700;color:#7c3aed;text-transform:uppercase;letter-spacing:0.5px">${a.label || a.bank_name}</div><div style="font-size:13px;font-weight:900;color:#4c1d95;font-family:monospace;margin:2px 0">${a.account_number}</div><div style="font-size:11px;color:#374151">${a.account_name} · ${a.bank_name}</div>${a.payment_note ? `<div style="font-size:9px;color:#6b7280;margin-top:2px">${a.payment_note}</div>` : ''}</div>`).join('')
        : '<p style="color:#6b7280;font-size:11px">Contact Rillcod for bank details.</p>';
      const payLinkHtml = (schoolInv as any)?.payment_link
        ? `<div style="margin-top:10px;padding:10px 14px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px"><div style="font-size:9px;font-weight:700;color:#059669;text-transform:uppercase;letter-spacing:0.5px">Online Payment</div><div style="font-size:11px;color:#065f46;margin-top:2px;word-break:break-all">${(schoolInv as any).payment_link}</div></div>`
        : '';

      // ── HTML builder: combined table document ───────────────────────
      const buildCombinedHtml = (autoprint: boolean) => {
        const colCount = billStyle === 'payment'
          ? 4 + (showColSection ? 1 : 0) + (showColReceipt ? 1 : 0) + (showColDate ? 1 : 0) + (showColStatus ? 1 : 0)
          : 5 + (showColSection ? 1 : 0);
        const colHeaders = billStyle === 'payment'
          ? [
            '<th style="width:4%;text-align:center">#</th>',
            '<th>Student Name</th>',
            '<th style="width:10%;text-align:center">Class</th>',
            showColSection ? '<th style="width:12%;text-align:center">Section</th>' : '',
            '<th style="width:13%;text-align:right">Amount</th>',
            showColReceipt ? '<th style="width:14%;text-align:center">Receipt No.</th>' : '',
            showColDate ? '<th style="width:14%;text-align:center">Date of Payment</th>' : '',
            showColStatus ? '<th style="width:11%;text-align:center">Status</th>' : '',
          ].filter(Boolean).join('')
          : [
            '<th style="width:4%;text-align:center">#</th>',
            '<th>Student Name</th>',
            '<th style="width:10%;text-align:center">Class</th>',
            showColSection ? '<th style="width:15%;text-align:center">Section</th>' : '',
            '<th style="width:12%;text-align:center">Sessions</th>',
            '<th style="width:18%;text-align:right">Amount</th>',
          ].filter(Boolean).join('');
        const renderStmtRow = (s: StudentBillingData, num: number) => {
          const pillCls = s.status === 'PAID' ? 'badge-paid' : s.status === 'SENT' ? 'badge-sent' : 'badge-pending';
          return billStyle === 'payment'
            ? `<tr><td class="num-cell" style="text-align:center;color:#94a3b8">${num}</td><td style="font-weight:700">${s.name}</td><td class="num-cell" style="text-align:center;font-weight:700">${s.grade}</td>${showColSection ? `<td style="text-align:center;font-size:9.5px">${s.cls}</td>` : ''}<td class="num-cell" style="text-align:right;font-weight:700">${s.amount ? fmt(s.amount, currency) : '—'}</td>${showColReceipt ? `<td class="num-cell" style="text-align:center;font-family:monospace;font-size:9.5px">${s.receiptNumber ?? '—'}</td>` : ''}${showColDate ? `<td class="num-cell" style="text-align:center;font-size:9.5px;font-weight:600">${s.paymentDate ?? '—'}</td>` : ''}${showColStatus ? `<td style="text-align:center"><span class="badge-pill ${pillCls}">${s.status}</span></td>` : ''}</tr>`
            : `<tr><td class="num-cell" style="text-align:center;color:#94a3b8">${num}</td><td style="font-weight:700">${s.name}</td><td class="num-cell" style="text-align:center;font-weight:700">${s.grade}</td>${showColSection ? `<td style="text-align:center;font-size:9.5px">${s.cls}</td>` : ''}<td class="num-cell" style="text-align:center;font-weight:700">${s.sessions ?? 0}</td><td class="num-cell" style="text-align:right;font-weight:700">${s.amount ? fmt(s.amount, currency) : `${s.sessions ?? 0} sessions`}</td></tr>`;
        };

        const stmtGroups = groupBillingRowsByClass(students, {
          getClass: (s) => normalizeCollectionClass(s.grade) || s.grade || 'Unassigned',
          getName: (s) => s.name,
          getAmount: (s) => Number(s.amount || 0),
          isPaid: (s) => s.status === 'PAID',
          hasReceipt: (s) => Boolean(s.receiptNumber && s.receiptNumber !== '—' && !s.receiptNumber.startsWith('___')),
          getSessions: (s) => s.sessions ?? 0,
          groupByParentGrade: true,
        });

        const rows = groupPdfByClass && stmtGroups.length > 1
          ? stmtGroups.map((grp) => `
              <tr class="class-band">
                <td colspan="${colCount}" style="background:#ede9fe;color:#4c1d95;font-weight:900;font-size:10px;text-transform:uppercase;letter-spacing:.5px;padding:5.5px 8px;border-top:2px solid #4c1d95">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                    <span>${grp.classLabel}</span>
                    <span style="font-weight:800;color:#5b21b6">${grp.studentCount} Student${grp.studentCount === 1 ? '' : 's'}${billStyle === 'payment' ? ` · ${grp.paidCount} Paid` : ` · ${grp.totalSessions} Sessions`} · Subtotal: ${fmt(grp.totalAmount, currency)}</span>
                  </div>
                </td>
              </tr>
              ${grp.rows.map((s, idx) => renderStmtRow(s, idx + 1)).join('')}
            `).join('')
          : students.map((s, i) => renderStmtRow(s, i + 1)).join('');

        const rPct = Math.min(100, Math.max(0, parseFloat(docRillcodPct) || 0));
        const sPct = Math.max(0, Math.round((100 - rPct) * 100) / 100);
        const stmtClassSummaryHtml = groupPdfByClass && stmtGroups.length > 1
          ? buildClassSummaryTableHtml(stmtGroups, {
            accentHex: '4c1d95',
            fmtMoney: (n) => fmt(n, currency),
            mode: billStyle === 'attendance' ? 'attendance' : 'register',
            showSplit: billStyle === 'payment' && showDocSplit,
            rillcodPct: rPct,
          })
          : '';
        const stmtRillcodDue = Math.round((invoiceTotal * rPct) / 100);
        const stmtSchoolShare = Math.max(0, invoiceTotal - stmtRillcodDue);
        const stmtPaidCount = students.filter((s) => s.status === 'PAID').length;
        const stmtPaidPct = students.length > 0 ? Math.min(100, Math.round((stmtPaidCount / students.length) * 100)) : 0;
        const stmtReceiptedCount = students.filter((s) => Boolean(s.receiptNumber && s.receiptNumber !== '—' && !s.receiptNumber.startsWith('___'))).length;
        const stmtTotalSessions = students.reduce((sum, s) => sum + (s.sessions ?? 0), 0);
        const stmtTfootHtml = students.length > 0
          ? (billStyle === 'payment'
            ? `<tfoot>
                <tr style="background:#f5f3ff;font-weight:900;border-top:2px solid #4c1d95">
                  <td class="num-cell" style="text-align:center">—</td>
                  <td style="font-weight:900;text-transform:uppercase;color:#3b0764">GRAND TOTAL (${students.length} STUDENT${students.length === 1 ? '' : 'S'})</td>
                  <td style="text-align:center;color:#4c1d95">${gradeFilter || 'All'}</td>
                  ${showColSection ? '<td style="text-align:center">—</td>' : ''}
                  <td class="num-cell" style="text-align:right;font-weight:900;color:#3b0764;font-size:11px">${fmt(invoiceTotal, currency)}</td>
                  ${showColReceipt ? `<td style="text-align:center;font-weight:800;color:#4c1d95">${stmtReceiptedCount} Receipted</td>` : ''}
                  ${showColDate ? '<td style="text-align:center">—</td>' : ''}
                  ${showColStatus ? `<td style="text-align:center;font-weight:800;color:#4c1d95">${stmtPaidCount} Paid</td>` : ''}
                </tr>
              </tfoot>`
            : `<tfoot>
                <tr style="background:#f5f3ff;font-weight:900;border-top:2px solid #4c1d95">
                  <td class="num-cell" style="text-align:center">—</td>
                  <td style="font-weight:900;text-transform:uppercase;color:#3b0764">GRAND TOTAL (${students.length} STUDENT${students.length === 1 ? '' : 'S'})</td>
                  <td style="text-align:center;color:#4c1d95">${gradeFilter || 'All'}</td>
                  ${showColSection ? '<td style="text-align:center">—</td>' : ''}
                  <td class="num-cell" style="text-align:center;font-weight:900;color:#3b0764">${stmtTotalSessions}</td>
                  <td class="num-cell" style="text-align:right;font-weight:900;color:#3b0764;font-size:11px">${fmt(invoiceTotal, currency)}</td>
                </tr>
              </tfoot>`)
          : '';
        const watermarkCss = autoprint ? '' : `body::before{content:'PREVIEW';position:fixed;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-45deg);font-size:90px;font-weight:900;color:rgba(124,58,237,0.06);pointer-events:none;z-index:9999;letter-spacing:8px;white-space:nowrap;}`;
        return `<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>${DOC_META.billing_statement.code} · ${DOC_META.billing_statement.title} — ${school?.name}</title>
<style>
${printDocCss({
          accent: '4c1d95',
          accentSoft: 'f3f0ff',
          pageSize: colCount >= 6 ? 'A4 landscape' : 'A4 portrait',
          watermark: watermarkCss,
          footerRef: `${BRAND.name} · ${DOC_META.billing_statement.title} · Ref ${invoiceRef}`,
        })}
.inv-block{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}
.party-box{background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:10px 12px}
.party-label{font-size:8px;font-weight:800;color:#9ca3af;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px}
.party-name{font-size:13px;font-weight:900;color:#111827}
.party-sub{font-size:10px;color:#6b7280;margin-top:2px;line-height:1.35}
.pay-section{margin-top:12px;padding:11px 12px;background:#f8fafc;border:1px solid #33415522;border-radius:6px}
.total-bar{margin-top:12px;display:flex;justify-content:flex-end}
.total-box{padding:11px 16px;background:#4c1d95;color:#fff;border-radius:6px;text-align:right;min-width:220px}
.status-pill{display:inline-block;padding:2px 10px;border-radius:20px;font-weight:800;font-size:11px}
</style></head><body>
<div class="header keep">
  <div class="logo-block">
    <img src="${logoSrc}" class="logo" onerror="this.style.display='none'" />
    <div>${brandOrgBlock()}</div>
  </div>
  <div class="doc-badge">
    <div class="doc-title">${DOC_META.billing_statement.title}</div>
    <div class="doc-meta-line">Ref: <span class="doc-ref">${invoiceRef}</span> · Issued ${today} · Due ${fmtDate(dueDate)}</div>
    ${schoolInv ? `<div style="margin-top:4px"><span class="status-pill" style="color:${schoolInv.status === 'paid' ? '#059669' : '#d97706'};background:${schoolInv.status === 'paid' ? '#d1fae5' : '#fef3c7'}">${schoolInv.status === 'paid' ? 'Fully Paid' : 'Awaiting Payment'}</span></div>` : ''}
  </div>
</div>
<div class="meta-strip keep">
  <div><strong>Bill To:</strong> ${school?.name}${gradeFilter ? ` (${gradeFilter})` : ''}</div>
  <div><strong>Period:</strong> ${periodLabel}</div>
  <div><strong>Students:</strong> ${students.length}</div>
</div>
<div class="kpi-strip keep">
  <div class="kpi-item">
    <div class="kpi-lbl">Students Billed</div>
    <div class="kpi-val">${students.length}</div>
  </div>
  ${billStyle === 'payment' ? `
    <div class="kpi-item">
      <div class="kpi-lbl">Payment Progress</div>
      <div class="kpi-val">${stmtPaidCount}/${students.length} <span style="font-size:10px;color:#4c1d95">(${stmtPaidPct}%)</span></div>
      <div class="kpi-bar"><div class="kpi-bar-fill" style="width:${stmtPaidPct}%"></div></div>
    </div>
  ` : ''}
  <div class="kpi-item">
    <div class="kpi-lbl">Gross Billed</div>
    <div class="kpi-val">${fmt(invoiceTotal, currency)}</div>
  </div>
  ${billStyle === 'payment' && showDocSplit && invoiceTotal > 0 ? `
    <div class="kpi-item">
      <div class="kpi-lbl">School (${sPct}%)</div>
      <div class="kpi-val">${fmt(stmtSchoolShare, currency)}</div>
    </div>
    <div class="kpi-item accent">
      <div class="kpi-lbl">Net Due to Rillcod (${rPct}%)</div>
      <div class="kpi-val">${fmt(stmtRillcodDue, currency)}</div>
    </div>
  ` : `
    <div class="kpi-item accent">
      <div class="kpi-lbl">Total Amount Due</div>
      <div class="kpi-val">${fmt(invoiceTotal, currency)}</div>
    </div>
  `}
</div>
<table><thead><tr>${colHeaders}</tr></thead><tbody>${rows}</tbody>${stmtTfootHtml}</table>
<div class="after-table">
${showBottomSummary ? `${stmtClassSummaryHtml}<div class="summary-bar keep">
  <div class="sum-cell"><div class="sum-lbl">Students</div><div class="sum-val">${students.length}</div></div>
  <div class="sum-cell"><div class="sum-lbl">Gross Billed</div><div class="sum-val">${fmt(invoiceTotal, currency)}</div></div>
  ${billStyle === 'payment' && showDocSplit && invoiceTotal > 0 ? `
    <div class="sum-cell"><div class="sum-lbl">School (${sPct}%)</div><div class="sum-val">${fmt(stmtSchoolShare, currency)}</div></div>
    <div class="sum-cell highlight"><div class="sum-lbl">Net Due to Rillcod (${rPct}%)</div><div class="sum-val">${fmt(stmtRillcodDue, currency)}</div></div>
  ` : `<div class="sum-cell highlight"><div class="sum-lbl">Total Amount Due</div><div class="sum-val">${fmt(invoiceTotal, currency)}</div></div>`}
</div>` : ''}
<div class="pay-section">
  <div style="font-size:9px;font-weight:800;color:#475569;text-transform:uppercase;letter-spacing:0.8px;margin-bottom:6px;break-after:avoid;page-break-after:avoid">Payment Instructions — Quote Ref: ${invoiceRef}</div>
  ${bankHtml}
  ${payLinkHtml}
</div>
${brandSigFooter(`Prepared by: ${profile?.full_name ?? 'Staff'} · Rillcod Technologies`, 'School Authorised Signatory &amp; Stamp')}
${brandFooterContact(docRef)}
</div>
${autoprint ? '<script>window.onload = () => { setTimeout(() => window.print(), 500); }</script>' : ''}
</body></html>`;
      };

      // ── HTML builder: per-student slip pages ────────────────────────
      const buildIndividualHtml = () => {
        const firstBankAcc = bankAccounts[0];
        const paymentLink = (schoolInv as any)?.payment_link ?? null;
        const qrUrl = paymentLink
          ? `https://api.qrserver.com/v1/create-qr-code/?data=${encodeURIComponent(paymentLink)}&size=512x512&ecc=H&margin=4`
          : null;
        const slips = students.map((s, i) => {
          return `<div class="slip" style="break-inside:avoid;page-break-inside:avoid;padding:4mm 8mm;font-family:'Segoe UI',Arial,sans-serif;">
  <div style="border:2px solid #4c1d95;border-radius:10px;padding:16px 18px;max-width:560px;margin:0 auto;break-inside:avoid;page-break-inside:avoid;">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;border-bottom:4px solid #4c1d95;padding-bottom:10px;margin-bottom:12px">
      <div style="display:flex;align-items:center;gap:10px;min-width:0">
        <img src="${logoSrc}" width="58" height="58" alt="" style="object-fit:contain;flex-shrink:0" onerror="this.style.display='none'" />
        <div>
          <div style="font-size:15px;font-weight:900;color:#4c1d95;letter-spacing:-0.3px;line-height:1.1">${BRAND.name}</div>
          <div style="font-size:8px;color:#6b7280;font-weight:600;margin-top:2px">${BRAND.tagline}</div>
          <div style="font-size:8px;color:#7c3aed;font-weight:700;margin-top:3px;line-height:1.4">${BRAND.web} · ${BRAND.email} · ${BRAND.phone}</div>
          <div style="font-size:7px;color:#6b7280;margin-top:1px">${BRAND.address}</div>
        </div>
      </div>
      <div style="text-align:right;flex-shrink:0">
        <div style="font-size:8px;color:#9ca3af;text-transform:uppercase;letter-spacing:1px;font-weight:700">${DOC_META.fee_slips.title}</div>
        <div style="font-size:13px;font-weight:900;font-family:monospace;color:#4c1d95;margin-top:2px">${invoiceRef}</div>
        <div style="font-size:8px;color:#6b7280;margin-top:2px">${today}</div>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
      <div><div style="font-size:8px;font-weight:700;color:#7c3aed;text-transform:uppercase;">School</div><div style="font-size:11px;font-weight:900;">${school?.name}</div></div>
      <div><div style="font-size:8px;font-weight:700;color:#7c3aed;text-transform:uppercase;">Period</div><div style="font-size:11px;font-weight:900;">${periodLabel}</div></div>
    </div>
    <div style="background:#f3f0ff;border:1px solid #7c3aed22;border-radius:6px;padding:8px 12px;margin-bottom:10px;">
      <div style="font-size:8px;font-weight:700;color:#7c3aed;text-transform:uppercase;">Student</div>
      <div style="font-size:16px;font-weight:900;color:#4c1d95;">${s.name}</div>
      <div style="font-size:9px;color:#6b7280;">Class: <strong>${s.grade}</strong> · Section: <strong>${s.cls}</strong></div>
    </div>
    <div style="background:#4c1d95;color:#fff;border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <div>
        <div style="font-size:8px;opacity:0.7;text-transform:uppercase;letter-spacing:0.5px;">Amount Due</div>
        <div style="font-size:20px;font-weight:900;">${s.amount ? fmt(s.amount, currency) : '—'}</div>
        ${s.sessions !== undefined ? `<div style="font-size:9px;opacity:0.7;">${s.sessions} session${s.sessions !== 1 ? 's' : ''} attended</div>` : ''}
      </div>
      <div style="text-align:right;">
        <div style="font-size:8px;opacity:0.7;">Status</div>
        <div style="font-size:13px;font-weight:900;color:${s.statusColor === '#059669' ? '#4ade80' : s.statusColor === '#d97706' ? '#fbbf24' : '#d1d5db'};">${s.status}</div>
        ${s.receiptNumber && s.receiptNumber !== '—' ? `<div style="font-size:8px;opacity:0.7;font-family:monospace;">Rcpt: ${s.receiptNumber}</div>` : ''}
      </div>
    </div>
    <div style="display:flex;gap:10px;margin-bottom:10px;">
      ${firstBankAcc ? `<div style="flex:1;border:1px solid #e5e7eb;border-radius:6px;padding:8px 10px;">
        <div style="font-size:8px;font-weight:700;color:#7c3aed;text-transform:uppercase;margin-bottom:4px;">Pay to Rillcod Technologies</div>
        <div style="font-size:11px;font-weight:700;color:#4c1d95;font-family:monospace;">${firstBankAcc.account_number}</div>
        <div style="font-size:9px;color:#374151;">${firstBankAcc.account_name} · ${firstBankAcc.bank_name}</div>
        <div style="font-size:8px;color:#6b7280;margin-top:2px;">Ref: <strong>${invoiceRef}</strong></div>
      </div>` : ''}
      ${qrUrl ? `<div style="border:1px solid #e5e7eb;border-radius:6px;padding:6px;text-align:center;min-width:84px;">
        <img src="${qrUrl}" width="72" height="72" alt="Scan to pay" style="display:block;margin:0 auto 3px;" />
        <div style="font-size:7px;color:#6b7280;">Scan to pay</div>
      </div>` : ''}
    </div>
    <div style="display:flex;justify-content:space-between;padding-top:8px;border-top:1px solid #e5e7eb;">
      <div style="border-top:1px solid #374151;width:140px;padding-top:4px;font-size:8px;color:#6b7280;margin-top:24px;">Parent/Guardian Signature</div>
      <div style="border-top:1px solid #374151;width:140px;padding-top:4px;font-size:8px;color:#6b7280;text-align:right;margin-top:24px;">School Rep. Signature</div>
    </div>
  </div>
</div>`;
        }).join('');
        return `<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>${DOC_META.fee_slips.code} · ${DOC_META.fee_slips.title} — ${school?.name}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{background:#fff;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
@page{size:A4 portrait;margin:8mm}
@media print{
  body{padding:0}
  .slip{break-inside:avoid !important;page-break-inside:avoid !important}
}
</style></head>
<body>${slips}<script>window.onload = () => { setTimeout(() => window.print(), 500); }</script></body></html>`;
      };

      // ── Output based on activePrintMode ───────────────────────────────────
      const archivedHtml = activePrintMode === 'individual' ? buildIndividualHtml() : buildCombinedHtml(false);
      const archiveType: DocType = activePrintMode === 'individual' ? 'fee_slips' : 'billing_statement';
      if (activePrintMode === 'individual') {
        const html = archivedHtml;
        const w = window.open('', '_blank', 'width=960,height=820');
        if (!w) {
          setPreviewHtml(html.replace(/<script>[\s\S]*?<\/script>/gi, ''));
          toast.info('Opened Fee Slips preview below — tap Print inside the preview.');
        } else {
          w.document.write(html);
          w.document.close();
        }
      } else if (activePrintMode === 'preview') {
        setPreviewHtml(buildCombinedHtml(false));
        setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
      } else {
        const html = buildCombinedHtml(true);
        const w = window.open('', '_blank', 'width=960,height=820');
        if (!w) {
          setPreviewHtml(buildCombinedHtml(false));
          toast.info('Opened live preview below — tap Print inside the preview or download PDF / Word / Excel.');
        } else {
          w.document.write(html);
          w.document.close();
        }
      }

      setLastStatement({ docRef, invoiceRef, amount: invoiceTotal, studentCount: students.length, period: periodLabel, dueDate, currency });
      setLastStatementHtml(archivedHtml);
      setEmailSent(null);
      setEmailError(null);

      saveRecentDoc({
        ref: docRef, type: archiveType,
        school: school?.name ?? schoolId,
        term: periodLabel,
        amount: invoiceTotal, currency,
        invoiceNumber: invoiceRef,
        date: new Date().toISOString(),
        studentCount: students.length,
        dueDate,
        period: periodLabel,
        html: archivedHtml,
      });
    } catch (e: any) {
      alert(e.message ?? 'Failed to generate billing statement');
    } finally {
      setLoading(false);
    }
  }, [schoolId, billStyle, termNumber, academicYear, flatRate, sessionRate, currency, dateFrom, dateTo, school, profile, fmt, termLabel, bankAccounts, printMode, saveRecentDoc, manualReceipts, loadManualSheetLookup, blankFillLines, showBottomSummary, showColDate, showColReceipt, showColSection, showColStatus, groupPdfByClass, showDocSplit, docRillcodPct, manualDocRef, gradeFilter, selectedClassId, includeHistorical, currentSessionOnly]); // eslint-disable-line

  // ── CSV / XLSX / DOC / PDF export of last generated student list ─
  const downloadCsv = useCallback(() => {
    if (!lastStudents.length) return;
    const headers = ['#', 'Name', 'Class', 'Section', 'Amount', 'Sessions', 'Receipt No.', 'Date Paid', 'Status'];
    const rows = lastStudents.map((s, i) =>
      [i + 1, `"${s.name.replace(/"/g, '""')}"`, `"${(s.grade || '').replace(/"/g, '""')}"`, `"${(s.cls || '').replace(/"/g, '""')}"`, s.amount ?? '', s.sessions ?? '', `"${(s.receiptNumber ?? '').replace(/"/g, '""')}"`, `"${(s.paymentDate ?? '').replace(/"/g, '""')}"`, s.status].join(',')
    );
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `billing-${(school?.name ?? 'school').replace(/[^a-z0-9]/gi, '-')}-${(lastStatement?.period ?? 'export').replace(/[^a-z0-9]/gi, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [lastStudents, school, lastStatement]);

  const downloadBillingXlsx = useCallback(() => {
    if (!lastStudents.length) return;
    const activeMeta = DOC_META[docType === 'fee_slips' ? 'billing_statement' : docType];
    const slug = `${activeMeta.code.toLowerCase()}-${(school?.name ?? 'school').replace(/[^a-z0-9]/gi, '-')}-${(lastStatement?.period ?? termLabel).replace(/[^a-z0-9]/gi, '-')}`;
    const totalAmt = lastStudents.reduce((s, r) => s + (r.amount ?? 0), 0);
    const rPct = Math.min(100, Math.max(0, parseFloat(docRillcodPct) || 0));
    const sPct = Math.max(0, Math.round((100 - rPct) * 100) / 100);
    const rillcodDue = Math.round((totalAmt * rPct) / 100);
    const schoolShare = Math.max(0, totalAmt - rillcodDue);
    downloadXlsxWorkbook(`${slug}.xlsx`, [
      {
        name: activeMeta.short,
        rows: [
          [`${(school?.name ?? 'PARTNER SCHOOL').toUpperCase()} — ${activeMeta.title.toUpperCase()}`],
          [`Period: ${lastStatement?.period ?? termLabel} · Ref: ${lastStatement?.invoiceRef ?? lastStatement?.docRef ?? ''}`],
          [],
          ['#', 'Student Name', 'Class', 'Section', `Amount (${currency})`, 'Receipt No.', 'Date Paid', 'Status'],
          ...lastStudents.map((s, i) => [
            i + 1,
            s.name,
            s.grade || '',
            s.cls || '',
            s.amount ?? 0,
            s.receiptNumber ?? '',
            s.paymentDate ?? '',
            s.status,
          ]),
          [],
          ['', 'GRAND TOTAL', '', `${lastStudents.length} students`, totalAmt, '', '', ''],
          ...(showDocSplit && totalAmt > 0
            ? [
              ['', `School Share (${sPct}%)`, '', '', schoolShare, '', '', ''],
              ['', `Net Due to Rillcod (${rPct}%)`, '', '', rillcodDue, '', '', ''],
            ]
            : []),
        ],
      },
    ]);
    toast.success(`Downloaded ${activeMeta.short} Excel workbook (.xlsx).`);
  }, [lastStudents, school, lastStatement, termLabel, currency, docType, showDocSplit, docRillcodPct]);

  const downloadBillingDoc = useCallback(() => {
    if (!lastStudents.length) return;
    const activeMeta = DOC_META[docType === 'fee_slips' ? 'billing_statement' : docType];
    const slug = `${activeMeta.code.toLowerCase()}-${(school?.name ?? 'school').replace(/[^a-z0-9]/gi, '-')}-${(lastStatement?.period ?? termLabel).replace(/[^a-z0-9]/gi, '-')}`;
    const totalAmt = lastStudents.reduce((s, r) => s + (r.amount ?? 0), 0);
    const paidCount = lastStudents.filter((s) => Boolean(s.receiptNumber && s.receiptNumber !== '—')).length;
    const rPct = Math.min(100, Math.max(0, parseFloat(docRillcodPct) || 0));
    const sPct = Math.max(0, Math.round((100 - rPct) * 100) / 100);
    const rillcodDue = Math.round((totalAmt * rPct) / 100);
    const schoolShare = Math.max(0, totalAmt - rillcodDue);
    downloadStructuredDocx(
      `${slug}.docx`,
      [
        {
          title: `${(school?.name ?? 'PARTNER SCHOOL').toUpperCase()} — ${activeMeta.title.toUpperCase()}`,
          subtitle: `${lastStatement?.period ?? termLabel} · Ref: ${lastStatement?.invoiceRef ?? lastStatement?.docRef ?? ''} · ${lastStudents.length} Students`,
          summaryItems: [
            { label: 'Total Students', value: String(lastStudents.length) },
            { label: 'With Receipt No.', value: String(paidCount) },
            { label: 'Gross Total', value: fmt(totalAmt, currency) },
            ...(showDocSplit && totalAmt > 0
              ? [
                { label: `School Share (${sPct}%)`, value: fmt(schoolShare, currency) },
                { label: `Net to Rillcod (${rPct}%)`, value: fmt(rillcodDue, currency) },
              ]
              : [{ label: 'Document Ref', value: lastStatement?.invoiceRef ?? lastStatement?.docRef ?? '—' }]),
          ],
          head: ['#', 'Student Name', 'Class', 'Amount', 'Receipt No.', 'Date Paid', 'Status'],
          body: [
            ...lastStudents.map((s, i) => [
              i + 1,
              s.name,
              s.grade || s.cls || '—',
              s.amount != null ? fmt(s.amount, currency) : '—',
              s.receiptNumber || '—',
              s.paymentDate || '—',
              s.status,
            ]),
            ['', 'GRAND TOTAL', `${lastStudents.length} students`, fmt(totalAmt, currency), `${paidCount} receipted`, '', ''],
          ],
        },
      ],
      'portrait',
    );
    toast.success(`Downloaded ${activeMeta.short} Word document (.docx).`);
  }, [lastStudents, school, lastStatement, termLabel, currency, docType, showDocSplit, docRillcodPct, fmt]);

  const settlementSourceAudit = useMemo<SettlementSourceAudit | null>(() => {
    if (!schoolId) return null;
    const tNum: '1' | '2' | '3' = termNumber === '2' || termNumber === '3' ? termNumber : '1';
    type RawRow = { receiptNo: string; datePaid: string; amount: number; classLabel: string };
    const rows: RawRow[] = [];

    if (typeof window !== 'undefined') {
      try {
        const rawSheet =
          localStorage.getItem(`rillcod_manual_collection_sheet_${schoolId}_${academicYear}_T${termNumber}`)
          || localStorage.getItem(`rillcod_manual_sheet_v1_${schoolId}_${academicYear}_${termNumber}`);
        if (rawSheet) {
          const parsed = JSON.parse(rawSheet);
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              const rec = String(item?.receipt_no || '').trim();
              const amt = Number(item?.amount) || 0;
              if (rec || amt > 0) {
                rows.push({
                  receiptNo: rec,
                  datePaid: String(item?.payment_date || '').trim(),
                  amount: amt,
                  classLabel: String(item?.class_label || '').trim(),
                });
              }
            }
          }
        }
      } catch { /* ignore */ }
    }

    if (rows.length === 0) {
      for (const entry of Object.values(manualReceipts)) {
        const rec = String(entry?.receiptNo || '').trim();
        const amt = parseFloat(String(entry?.amount || '0')) || 0;
        if (rec || amt > 0) {
          rows.push({
            receiptNo: rec,
            datePaid: String(entry?.datePaid || '').trim(),
            amount: amt,
            classLabel: '',
          });
        }
      }
    }

    if (rows.length === 0) return null;

    const receipts = rows.map((r) => r.receiptNo).filter(Boolean).sort();
    const receiptRange =
      receipts.length === 0
        ? undefined
        : receipts.length === 1
          ? receipts[0]
          : `${receipts[0]} – ${receipts[receipts.length - 1]}`;

    const dates = rows.map((r) => r.datePaid).filter(Boolean).sort();
    const fmtShortDate = (iso: string) => fmtDmy(iso);
    const paymentPeriod =
      dates.length === 0
        ? undefined
        : dates[0] === dates[dates.length - 1]
          ? fmtShortDate(dates[0])
          : `${fmtShortDate(dates[0])} – ${fmtShortDate(dates[dates.length - 1])}`;

    let jssCount = 0;
    let sssCount = 0;
    let hasSecondaryLabels = false;
    for (const r of rows) {
      if (r.classLabel) {
        if (/\b(sss|ss\s*[1-3]|senior|grade\s*1[0-2]|year\s*1[0-2])\b/i.test(r.classLabel)) {
          hasSecondaryLabels = true;
          sssCount++;
        } else if (/\b(jss|js\s*[1-3]|junior|grade\s*[7-9]|year\s*[7-9])\b/i.test(r.classLabel)) {
          hasSecondaryLabels = true;
          jssCount++;
        }
      }
    }

    const totalAmount = rows.reduce((s, r) => s + r.amount, 0);
    const fingerprintSrc = `${schoolId}|${academicYear}|${tNum}|${rows.length}|${totalAmount}|${receipts.join(',')}`;
    let h = 2166136261;
    for (let i = 0; i < fingerprintSrc.length; i++) {
      h ^= fingerprintSrc.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const checksum = `AUD-${(h >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;

    return {
      termNumber: tNum,
      sourceRef: lastStatement?.docRef || lastStatement?.invoiceRef || undefined,
      receiptedCount: rows.length,
      totalAmount,
      receiptRange,
      paymentPeriod,
      ...(hasSecondaryLabels ? { jssCount, sssCount } : {}),
      checksum,
    };
  }, [schoolId, academicYear, termNumber, manualReceipts, manualSheetCount, lastStatement]);

  const downloadBillingPdf = useCallback(async () => {
    if (!lastStudents.length) return;
    const activeMeta = DOC_META[docType === 'fee_slips' ? 'billing_statement' : docType];
    const slug = `${activeMeta.code.toLowerCase()}-${(school?.name ?? 'school').replace(/[^a-z0-9]/gi, '-')}-${(lastStatement?.period ?? termLabel).replace(/[^a-z0-9]/gi, '-')}`;
    const totalAmt = lastStudents.reduce((s, r) => s + (r.amount ?? 0), 0);
    await downloadStructuredPdf(
      `${slug}.pdf`,
      [
        {
          title: `${(school?.name ?? 'PARTNER SCHOOL').toUpperCase()} — ${activeMeta.title.toUpperCase()}`,
          subtitle: `${lastStatement?.period ?? termLabel} · Ref: ${lastStatement?.invoiceRef ?? lastStatement?.docRef ?? ''} · ${lastStudents.length} Students`,
          head: ['#', 'Student Name', 'Class', 'Amount', 'Receipt No.', 'Date Paid', 'Status'],
          body: [
            ...lastStudents.map((s, i) => [
              i + 1,
              s.name,
              s.grade || s.cls || '—',
              s.amount != null ? fmt(s.amount, currency) : '—',
              s.receiptNumber || '—',
              s.paymentDate || '—',
              s.status,
            ]),
            ['', 'TOTAL', `${lastStudents.length} students`, fmt(totalAmt, currency), '', '', ''],
          ],
        },
      ],
      'portrait',
    );
    toast.success(`Downloaded ${activeMeta.short} PDF (.pdf).`);
  }, [lastStudents, school, lastStatement, termLabel, currency, docType]);

  // ── Email billing statement to school ────────────────────────────
  const sendToSchool = useCallback(async () => {
    if (!lastStatement || !schoolId) return;
    setSendingEmail(true);
    setEmailSent(null);
    setEmailError(null);
    try {
      const res = await fetch('/api/billing/email-statement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schoolId, ...lastStatement, recipientEmail: recipientEmail.trim() || undefined }),
      });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.message ?? 'Failed to send');
      setEmailSent(j.message);
    } catch (e: any) {
      setEmailError(e.message ?? 'Failed to send email');
    } finally {
      setSendingEmail(false);
    }
  }, [lastStatement, schoolId, recipientEmail]);

  const canGenerate = docType === 'payment_register'
    ? !!schoolId
    : docType === 'billing_statement'
      ? !!schoolId && (billStyle === 'payment' || (!!dateFrom && !!dateTo))
      : !!schoolId && !!dateFrom && !!dateTo;

  return (
    <div ref={formTopRef} className="max-w-6xl mx-auto space-y-5 pb-6">
      {/* Header */}
      <div className="flex items-center gap-3 pb-2 border-b border-border">
        <DocumentTextIcon className="w-5 h-5 text-primary" />
        <div>
          <p className="text-sm font-black uppercase tracking-widest text-foreground">School Finance &amp; Billing Center</p>
          <p className="text-[11px] text-muted-foreground">One place for student account sheets, attendance billing, fee slips, and termly partner settlements.</p>
        </div>
      </div>

      {/* ── Overdue schools alert ──────────────────────────────────── */}
      {overdueSchools.length > 0 && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-4">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-red-600 dark:text-red-400 text-sm">⚠ </span>
            <p className="text-[10px] font-black uppercase tracking-widest text-red-600 dark:text-red-400">
              {overdueSchools.length} School{overdueSchools.length !== 1 ? 's' : ''} with Overdue Invoice{overdueSchools.length !== 1 ? 's' : ''}
            </p>
          </div>
          <div className="space-y-2">
            {overdueSchools.map(ov => (
              <div key={ov.invoice_number} className="flex items-center gap-3 px-3 py-2 bg-card border border-border rounded-lg">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-xs font-black text-foreground truncate">{ov.name}</p>
                    <span className="text-[9px] font-mono text-muted-foreground">{ov.invoice_number}</span>
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    {ov.currency === 'USD' ? '$' : '₦'}{ov.amount.toLocaleString('en-NG')} · {ov.daysOverdue}d overdue
                  </p>
                </div>
                <button
                  onClick={() => {
                    setSchoolId(ov.id);
                    setRecalledSettlementConfig(null);
                    setRecalledManualEntries(null);
                    if (docType !== 'manual_sheet' && docType !== 'settlement_pack') {
                      setDocType('billing_statement');
                    }
                  }}
                  className="shrink-0 text-[9px] font-black uppercase tracking-widest px-2.5 py-1.5 rounded-lg border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors"
                >
                  Generate Statement
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unified Single-Row Workspace Switcher (4 Direct Tabs — No Hidden/Disappearing Modes) */}
      <div className="rounded-2xl border border-border bg-card p-3 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto rounded-xl border border-border bg-muted/40 p-1 gap-1">
            {([
              {
                id: 'payment' as const,
                label: 'Payment Account',
                active: docType === 'billing_statement' || docType === 'payment_register' || docType === 'fee_slips',
                onPick: () => {
                  setDocType('billing_statement');
                  setBillStyle('payment');
                  setPrintMode('combined');
                  setRosterResult(null);
                  setInvoiceCreated(null);
                  setPreviewHtml(null);
                },
              },
              {
                id: 'manual_sbs' as const,
                label: 'Learners & Receipts',
                active: docType === 'manual_sheet',
                onPick: () => {
                  setDocType('manual_sheet');
                  setBillStyle('payment');
                  setRosterResult(null);
                  setInvoiceCreated(null);
                  setPreviewHtml(null);
                },
              },
              {
                id: 'settlement' as const,
                label: 'SBS + CS + Settlement',
                active: docType === 'settlement_pack',
                onPick: () => {
                  if (editingDoc?.type !== 'settlement_pack') {
                    setRecalledSettlementConfig(null);
                  }
                  setDocType('settlement_pack');
                  setRosterResult(null);
                  setInvoiceCreated(null);
                  setPreviewHtml(null);
                },
              },
              {
                id: 'attendance' as const,
                label: 'Attendance',
                active: docType === 'attendance_roster',
                onPick: () => {
                  setDocType('attendance_roster');
                  if (!dateFrom || !dateTo) {
                    const end = new Date();
                    const start = new Date();
                    start.setDate(end.getDate() - 90);
                    setDateFrom(start.toISOString().split('T')[0]);
                    setDateTo(end.toISOString().split('T')[0]);
                  }
                  setBillStyle('payment');
                  setRosterResult(null);
                  setInvoiceCreated(null);
                  setPreviewHtml(null);
                },
              },
            ]).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={tab.onPick}
                className={`min-h-11 px-3 py-2 rounded-lg text-xs font-black text-center transition-colors ${tab.active
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAiBatchOpen(true)}
              className="w-full sm:w-auto inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary/90 px-3.5 py-2 text-xs font-black text-primary-foreground shadow-sm transition-colors"
              title="Upload any PDF, Excel, Word, CSV, photo, or paste text — AI extracts and sorts into Terms & Sections"
            >
              <SparklesIcon className="h-3.5 w-3.5" />
              <span>AI Smart Import</span>
            </button>
          </div>
        </div>
      </div>

      {/* Active Edit Mode Banner (in-place CRUD & Document Type Conversion) */}
      {editingDoc && (() => {
        const currentEffectiveType: DocType =
          docType === 'billing_statement' && printMode === 'individual' ? 'fee_slips' : docType;
        const typeChanged = currentEffectiveType !== editingDoc.type;
        return (
          <div className="sticky top-2 z-20 rounded-xl border-2 border-primary/50 bg-card/95 backdrop-blur-md shadow-lg px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-md bg-primary text-primary-foreground">
                  Editing {editingDoc.ref}
                </span>
                <span className="text-xs font-bold text-foreground truncate">
                  {editingDoc.school}
                </span>
                {typeChanged && (
                  <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                    {DOC_META[editingDoc.type]?.short} → {DOC_META[currentEffectiveType]?.short}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Edit any detail or switch document type below — saving updates <span className="font-mono font-bold text-foreground">{editingDoc.ref}</span> in-place.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <select
                aria-label="Convert active document type"
                value={currentEffectiveType}
                onChange={(e) => {
                  const next = e.target.value as DocType;
                  if (next === 'fee_slips') {
                    setDocType('billing_statement');
                    setPrintMode('individual');
                  } else {
                    setDocType(next);
                    if (next === 'billing_statement' && printMode === 'individual') {
                      setPrintMode('combined');
                    }
                    if (next === 'attendance_roster' && (!dateFrom || !dateTo)) {
                      const end = new Date();
                      const start = new Date();
                      start.setDate(end.getDate() - 90);
                      setDateFrom(start.toISOString().split('T')[0]);
                      setDateTo(end.toISOString().split('T')[0]);
                    }
                  }
                  setRosterResult(null);
                  setPreviewHtml(null);
                }}
                className="min-h-8 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-bold text-foreground outline-none focus:border-primary"
              >
                {(['billing_statement', 'attendance_roster', 'manual_sheet', 'settlement_pack'] as DocType[]).map((k) => (
                  <option key={`edit-type-${k}`} value={k}>
                    Type: {k === 'billing_statement' ? '1. Payment & Fee Account' : k === 'attendance_roster' ? '2. Attendance Register' : k === 'manual_sheet' ? 'Learner List' : 'Settlement'}
                  </option>
                ))}
              </select>
              {docType !== 'manual_sheet' && docType !== 'settlement_pack' && (
                <button
                  type="button"
                  disabled={!canGenerate || loading}
                  onClick={() => {
                    saveAsNewCopyRef.current = false;
                    if (docType === 'payment_register') void generatePaymentRegister();
                    else if (docType === 'attendance_roster') void generateAttendanceRoster();
                    else void generateBillingStatement();
                  }}
                  className="min-h-8 px-3 py-1 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[10px] font-black uppercase tracking-wider disabled:opacity-40 transition-colors"
                >
                  {loading ? 'Updating…' : 'Save & Update'}
                </button>
              )}
              <button
                type="button"
                onClick={exitEditMode}
                className="min-h-8 px-3 py-1 rounded-lg border border-border bg-background text-[10px] font-black uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors"
              >
                Start Fresh
              </button>
            </div>
          </div>
        );
      })()}

      {/* Step 2 — Unified School, Period & Fee Details */}
      <div className="rounded-2xl border border-border bg-card p-3.5 sm:p-4 space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="sm:col-span-2 lg:col-span-5">
            <DocsLbl>Partner School</DocsLbl>
            <DocsSelect
              value={schoolId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSchoolId(nextId);
                setRecalledSettlementConfig(null);
                setRecalledManualEntries(null);
                if (typeof window !== 'undefined' && nextId) {
                  try { financeStore.setItem('rillcod_finance_last_school_id', nextId); } catch { /* ignore */ }
                }
              }}
            >
              <option value="">— Select partner school —</option>
              {schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </DocsSelect>
          </div>

          {docType !== 'attendance_roster' && (
            <>
              <div className={docType === 'manual_sheet' || docType === 'settlement_pack' ? 'lg:col-span-4' : 'lg:col-span-3'}>
                <DocsLbl>Academic Year</DocsLbl>
                <DocsSelect value={academicYear} onChange={e => setAcademicYear(e.target.value)}>
                  {YEAR_OPTIONS.map(y => (
                    <option key={y} value={String(y)}>{y}/{Number(y) + 1}</option>
                  ))}
                </DocsSelect>
              </div>
              {docType !== 'manual_sheet' && docType !== 'settlement_pack' && (
                <div className="lg:col-span-2">
                  <DocsLbl>Term</DocsLbl>
                  <DocsSelect value={termNumber} onChange={e => setTermNumber(e.target.value)}>
                    <option value="1">1st Term</option>
                    <option value="2">2nd Term</option>
                    <option value="3">3rd Term</option>
                  </DocsSelect>
                </div>
              )}
            </>
          )}

          <div className={docType === 'attendance_roster' || docType === 'manual_sheet' || docType === 'settlement_pack' ? 'lg:col-span-3' : 'lg:col-span-2'}>
            <DocsLbl>Currency</DocsLbl>
            <DocsSelect value={currency} onChange={e => setCurrency(e.target.value)}>
              <option value="NGN">NGN (₦)</option>
              <option value="USD">USD ($)</option>
            </DocsSelect>
          </div>
        </div>

        {/* Fee Per Student + Quick Chips (Payment Account mode) */}
        {(docType === 'billing_statement' || docType === 'payment_register') && (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end pt-1 border-t border-border/60">
            <div className="sm:col-span-5">
              <DocsLbl>Fee Per Student <span className="text-muted-foreground/60 normal-case font-normal">(optional override)</span></DocsLbl>
              <DocsInput
                type="number"
                min={0}
                step="100"
                placeholder="e.g. 20000"
                value={flatRate}
                onChange={(e) => setFlatRate(e.target.value)}
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {[10000, 15000, 20000, 25000, 30000].map((amt) => {
                  const val = String(amt);
                  return (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setFlatRate(val)}
                      className={`px-2.5 py-1 rounded-md border text-xs font-bold transition-colors ${flatRate === val
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background text-foreground border-border hover:border-primary/50'
                        }`}
                    >
                      {currency === 'USD' ? `$${amt / 1000}k` : `₦${amt / 1000}k`}
                    </button>
                  );
                })}
              </div>
            </div>

            {docType === 'billing_statement' && (
              <div className="sm:col-span-7">
                <DocsLbl>Document Layout</DocsLbl>
                <div className="grid grid-cols-2 rounded-xl overflow-hidden border border-border text-xs font-bold">
                  {([
                    { id: 'combined' as const, label: 'Full Account Statement', tip: 'Complete school account statement & receipt table' },
                    { id: 'individual' as const, label: 'Parent Fee Slips', tip: 'Individual printable fee slips per student' },
                  ]).map((m, i) => (
                    <button
                      key={m.id}
                      type="button"
                      title={m.tip}
                      onClick={() => { setPrintMode(m.id); setPreviewHtml(null); }}
                      className={`min-h-11 px-3 py-2 text-center transition-colors ${i > 0 ? 'border-l border-border' : ''} ${(printMode === 'individual' ? m.id === 'individual' : m.id === 'combined') ? 'bg-primary text-primary-foreground font-black' : 'text-muted-foreground hover:text-foreground hover:bg-primary/5'}`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Attendance Date Range & Rate (Attendance mode) */}
        {docType === 'attendance_roster' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-border/60">
            <div className="sm:col-span-3 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-black uppercase tracking-wider text-muted-foreground mr-0.5">Quick Range:</span>
              {([
                { label: 'This Month', days: 'month' as const },
                { label: 'Last 30 Days', days: 30 as const },
                { label: 'Last 90 Days (Term)', days: 90 as const },
              ]).map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    const end = new Date();
                    const start = new Date();
                    if (preset.days === 'month') start.setDate(1);
                    else start.setDate(end.getDate() - preset.days);
                    setDateFrom(start.toISOString().split('T')[0]);
                    setDateTo(end.toISOString().split('T')[0]);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-border bg-background hover:border-primary/50 hover:text-primary font-bold transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div>
              <DocsLbl>Date From</DocsLbl>
              <DocsInput type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
            </div>
            <div>
              <DocsLbl>Date To</DocsLbl>
              <DocsInput type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} />
            </div>
            <div>
              <DocsLbl>Rate Per Session <span className="text-muted-foreground/60 normal-case font-normal">(per attended session)</span></DocsLbl>
              <DocsInput type="number" min={0} step="100" placeholder="e.g. 5000" value={sessionRate} onChange={e => setSessionRate(e.target.value)} />
            </div>
          </div>
        )}

        {/* Collapsible Secondary Document Options, Columns & Class Filters */}
        {docType !== 'manual_sheet' && docType !== 'settlement_pack' && (
          <details className="rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 group">
            <summary className="flex flex-wrap items-center justify-between gap-2 cursor-pointer list-none select-none">
              <span className="text-xs font-black text-foreground">
                Document Options, Columns &amp; Class Filters
              </span>
              <span className="text-[11px] text-muted-foreground">
                {gradeFilter || 'All levels'}
                {groupPdfByClass ? ' · Grouped by class' : ''}
                {showDocSplit ? ` · Split ${docRillcodPct}%` : ''}
                {' · '}Customize ▾
              </span>
            </summary>
            <div className="mt-3 pt-3 border-t border-border/70 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <DocsLbl>Class Level</DocsLbl>
                  <DocsSelect value={gradeFilter} onChange={e => setGradeFilter(e.target.value)}>
                    <option value="">All class levels</option>
                    {GRADE_ORDER.map(g => <option key={g} value={g}>{g}</option>)}
                  </DocsSelect>
                </div>
                {schoolId && schoolClasses.length > 0 && (
                  <div>
                    <DocsLbl>Specific Class</DocsLbl>
                    <DocsSelect
                      value={selectedClassId}
                      onChange={(e) => {
                        const cid = e.target.value;
                        setSelectedClassId(cid);
                        const picked = schoolClasses.find((c) => c.id === cid);
                        if (picked && picked.status && picked.status !== 'active') {
                          setIncludeHistorical(true);
                        }
                      }}
                    >
                      <option value="">All classes ({schoolClasses.length})</option>
                      {schoolClasses.map((c) => {
                        const isOld = c.status && c.status !== 'active';
                        return (
                          <option key={c.id} value={c.id}>
                            {c.name}{isOld ? ` (${c.status})` : ''}{c.student_count > 0 ? ` · ${c.student_count}` : ''}
                          </option>
                        );
                      })}
                    </DocsSelect>
                  </div>
                )}
                <div>
                  <DocsLbl>Student Session Scope</DocsLbl>
                  <DocsSelect
                    value={currentSessionOnly ? 'current' : 'all'}
                    onChange={(e) => setCurrentSessionOnly(e.target.value === 'current')}
                  >
                    <option value="current">Current Session Only (Confirmed)</option>
                    <option value="all">Include Unconfirmed Carryover</option>
                  </DocsSelect>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-foreground">
                    <input
                      type="checkbox"
                      aria-label="Include old, archived classes and alumni student records"
                      checked={includeHistorical}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setIncludeHistorical(next);
                        if (!next && selectedClassId) {
                          const picked = schoolClasses.find((c) => c.id === selectedClassId);
                          if (picked && picked.status && picked.status !== 'active') {
                            setSelectedClassId('');
                          }
                        }
                      }}
                      className="h-3.5 w-3.5 accent-emerald-600"
                    />
                    <span>Old Classes &amp; Alumni</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-foreground">
                    <input
                      type="checkbox"
                      aria-label="Group printed PDF by class with subtotals"
                      checked={groupPdfByClass}
                      onChange={(e) => setGroupPdfByClass(e.target.checked)}
                      className="h-3.5 w-3.5 accent-emerald-600"
                    />
                    <span>Group by Class</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-foreground">
                    <input
                      type="checkbox"
                      aria-label="Show bottom summary block on printed PDF"
                      checked={showBottomSummary}
                      onChange={(e) => setShowBottomSummary(e.target.checked)}
                      className="h-3.5 w-3.5 accent-emerald-600"
                    />
                    <span>Summary Box</span>
                  </label>
                  <span className="text-border hidden sm:inline">|</span>
                  <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-bold text-foreground">
                    <input type="checkbox" checked={showColDate} onChange={(e) => setShowColDate(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" />
                    <span>Date Paid</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-bold text-foreground">
                    <input type="checkbox" checked={showColReceipt} onChange={(e) => setShowColReceipt(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" />
                    <span>Receipt No.</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-bold text-foreground">
                    <input type="checkbox" checked={showColSection} onChange={(e) => setShowColSection(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" />
                    <span>Section</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-bold text-foreground">
                    <input type="checkbox" checked={showColStatus} onChange={(e) => setShowColStatus(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-600" />
                    <span>Status</span>
                  </label>
                  {(docType === 'payment_register' || (docType === 'billing_statement' && billStyle === 'payment')) && (
                    <>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-foreground">
                        <input
                          type="checkbox"
                          aria-label="Show Rillcod and School revenue share split on PDF"
                          checked={showDocSplit}
                          onChange={(e) => setShowDocSplit(e.target.checked)}
                          className="h-3.5 w-3.5 accent-emerald-600"
                        />
                        <span>Revenue Split</span>
                      </label>
                      {showDocSplit && (
                        <div className="inline-flex items-center gap-1.5 text-[11px]">
                          <span className="font-bold text-muted-foreground">Rillcod %:</span>
                          <input
                            type="number"
                            aria-label="Rillcod share percentage for billing document"
                            min={0}
                            max={100}
                            value={docRillcodPct}
                            onChange={(e) => setDocRillcodPct(e.target.value)}
                            className="w-16 px-2 py-1 rounded-lg border border-border bg-card text-xs font-black text-center text-foreground"
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </details>
        )}
      </div>

      {/* Linked invoice callout (payment_register only) */}
      {docType === 'payment_register' && school && (
        <div className={`flex items-start gap-3 px-4 py-3 rounded-xl border ${linkedInvoice ? 'bg-emerald-500/5 border-emerald-500/20' : 'bg-card border-border'}`}>
          <BuildingOfficeIcon className={`w-4 h-4 shrink-0 mt-0.5 ${linkedInvoice ? 'text-emerald-600 dark:text-emerald-400' : 'text-primary'}`} />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-black text-foreground">{school.name}</p>
            {lookingUp ? (
              <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                <ArrowPathIcon className="w-3 h-3 animate-spin" /> Looking up school invoice…
              </p>
            ) : linkedInvoice ? (
              <div className="mt-1 space-y-0.5">
                <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-black">
                  ✓ Linked to invoice {linkedInvoice.invoice_number} · {linkedInvoice.status.toUpperCase()}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {linkedInvoice.metadata?.term_label ?? termLabel} · Total ₦{Number(linkedInvoice.amount).toLocaleString('en-NG')}
                  {flatRate ? ` · Rate/student auto-filled: ₦${Number(flatRate).toLocaleString('en-NG')}` : ''}
                </p>
              </div>
            ) : (
              <p className="text-[10px] text-amber-600 dark:text-amber-400">No matching school invoice found for this term — will use manual rate if provided.</p>
            )}
          </div>
        </div>
      )}

      {/* Compact Receipt Numbers & Pen-Lines Bar */}
      {schoolId && (docType === 'payment_register' || (docType === 'billing_statement' && billStyle === 'payment')) && (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.03] px-3.5 py-2.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-xs font-black text-emerald-900 dark:text-emerald-300">
                Receipts &amp; Ref
              </p>
              {manualReceiptCount > 0 ? (
                <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-black text-emerald-800 dark:text-emerald-300">
                  {manualReceiptCount} filled
                </span>
              ) : (
                <span className="text-[11px] text-muted-foreground">Optional — fill student receipts or print blank lines</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {isAdmin && manualReceiptCount > 0 && (
                <button
                  type="button"
                  disabled={savingReceiptsCloud}
                  onClick={() => void saveReceiptsToCloud()}
                  title="Permanently save these student receipts to the database so they sync across devices and stay editable"
                  className="min-h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-50 px-3.5 py-2 text-xs font-black text-primary-foreground shadow-sm transition-colors"
                >
                  <span>{savingReceiptsCloud ? 'Saving…' : 'Save to Cloud'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowReceiptEditor((v) => !v)}
                className={`min-h-10 inline-flex items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-black transition-colors ${showReceiptEditor
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/15'
                  }`}
              >
                <DocumentTextIcon className="w-3.5 h-3.5" />
                <span>{showReceiptEditor ? 'Hide Receipts' : `Fill Receipts${manualReceiptCount > 0 ? ` (${manualReceiptCount})` : ''}`}</span>
              </button>
              <label className="min-h-10 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-bold text-foreground">
                <input
                  type="checkbox"
                  aria-label="Print blank writing lines for pen"
                  checked={blankFillLines}
                  onChange={(e) => setBlankFillLines(e.target.checked)}
                  className="h-4 w-4 accent-emerald-600"
                />
                <span>Blank pen lines</span>
              </label>
            </div>
          </div>

          {showReceiptEditor && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <DocsLbl>Custom Document Ref (optional)</DocsLbl>
                <DocsInput
                  type="text"
                  placeholder="e.g. WOF-2026-T1-001 (auto if blank)"
                  value={manualDocRef}
                  onChange={(e) => setManualDocRef(e.target.value)}
                />
              </div>
              {manualReceiptCount > 0 && (
                <div className="flex items-end justify-between gap-2 rounded-lg border border-emerald-500/25 bg-card px-3 py-2">
                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                    ✓ {manualReceiptCount} receipt{manualReceiptCount === 1 ? '' : 's'} ready
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setManualReceipts({});
                      if (manualReceiptStorageKey && typeof window !== 'undefined') {
                        try { financeStore.removeItem(manualReceiptStorageKey); } catch { /* ignore */ }
                      }
                      toast.success('Cleared manual receipt numbers for this school & term.');
                    }}
                    className="text-[10px] font-black uppercase tracking-wider text-rose-600 dark:text-rose-400 hover:underline"
                  >
                    Clear all
                  </button>
                </div>
              )}
            </div>
          )}

          {showReceiptEditor && (
            <div className="border-t border-emerald-500/20 pt-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="search"
                  aria-label="Find student in payment register"
                  value={editorSearch}
                  onChange={(e) => setEditorSearch(e.target.value)}
                  placeholder="Find student in register…"
                  className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-border bg-card text-xs text-foreground focus:outline-none focus:border-primary"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPasteReceipts((v) => !v)}
                    className="px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-bold text-foreground"
                  >
                    {showPasteReceipts ? 'Close Paste' : 'Bulk Paste Receipt Nos.'}
                  </button>
                  <button
                    type="button"
                    disabled={loadingEditorStudents}
                    onClick={() => void loadEditorStudents()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-[11px] font-bold text-foreground disabled:opacity-50"
                  >
                    <ArrowPathIcon className={`w-3.5 h-3.5 ${loadingEditorStudents ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>
              </div>

              {showPasteReceipts && (
                <div className="rounded-xl border border-border bg-card p-3 space-y-2">
                  <p className="text-[11px] text-muted-foreground">
                    Paste one per line as <code className="font-mono text-foreground">Student Name, RCT-001</code> (or a plain column of receipt numbers matching the order below).
                  </p>
                  <textarea
                    rows={4}
                    aria-label="Paste student receipt numbers"
                    value={pasteReceiptsText}
                    onChange={(e) => setPasteReceiptsText(e.target.value)}
                    placeholder={'Adaeze Okafor, WOF-001\nChidi Eze, WOF-002'}
                    className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono text-foreground focus:outline-none focus:border-primary"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={applyPastedReceipts}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black"
                    >
                      Apply Pasted Numbers
                    </button>
                  </div>
                </div>
              )}

              {loadingEditorStudents ? (
                <div className="py-6 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                  <ArrowPathIcon className="w-4 h-4 animate-spin text-primary" /> Loading students…
                </div>
              ) : editorStudents.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">No students found for this school &amp; filter.</p>
              ) : (() => {
                const editorClassGroups = groupBillingRowsByClass(editorStudents, {
                  getClass: (s) => resolveReportClassIdentity({ studentGrade: s.grade, sectionClass: s.section_class }).classLabel || 'Unassigned',
                  getName: (s) => s.full_name,
                  isPaid: (s) => Boolean(manualReceipts[s.id]?.receiptNo?.trim()),
                  groupByParentGrade: true,
                });
                const eq = editorSearch.trim().toLowerCase();
                const visibleEd = editorStudents.filter((s) => {
                  if (editorClassFilter) {
                    const cls = resolveReportClassIdentity({ studentGrade: s.grade, sectionClass: s.section_class }).classLabel || 'Unassigned';
                    if (!matchesClassFilter(cls, editorClassFilter) && cls !== editorClassFilter) return false;
                  }
                  if (!eq) return true;
                  return (
                    s.full_name.toLowerCase().includes(eq) ||
                    (s.grade || '').toLowerCase().includes(eq) ||
                    (s.section_class || '').toLowerCase().includes(eq)
                  );
                });
                const visiblePaidCount = visibleEd.filter((s) => Boolean(manualReceipts[s.id]?.receiptNo?.trim())).length;
                return (
                  <div className="space-y-2.5">
                    {editorClassGroups.length > 1 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditorClassFilter('')}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-black border transition-colors ${!editorClassFilter
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-card text-muted-foreground border-border hover:text-foreground'
                            }`}
                        >
                          All ({editorStudents.length})
                        </button>
                        {editorClassGroups.map((grp) => (
                          <button
                            key={grp.classLabel}
                            type="button"
                            onClick={() => setEditorClassFilter(editorClassFilter === grp.classLabel ? '' : grp.classLabel)}
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black border transition-colors ${editorClassFilter === grp.classLabel
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : 'bg-card text-foreground border-border hover:border-emerald-500/40'
                              }`}
                          >
                            {grp.classLabel} ({grp.paidCount}/{grp.studentCount})
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/20 px-3 py-2">
                      <span className="text-[11px] font-bold text-foreground">
                        Showing {visibleEd.length} student{visibleEd.length === 1 ? '' : 's'} ·{' '}
                        <span className="text-emerald-700 dark:text-emerald-400 font-black">{visiblePaidCount} with receipt</span> ·{' '}
                        <span className="text-amber-700 dark:text-amber-400 font-black">{visibleEd.length - visiblePaidCount} pending</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          aria-label="Starting sequential receipt number"
                          value={seqReceiptStart}
                          onChange={(e) => setSeqReceiptStart(e.target.value)}
                          placeholder="Start e.g. WOF-001"
                          className="w-36 px-2.5 py-1 rounded-lg border border-border bg-card font-mono text-xs font-bold text-foreground"
                        />
                        <button
                          type="button"
                          onClick={() => fillSequentialReceipts(visibleEd)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-black uppercase tracking-wider"
                        >
                          Auto-Number Missing
                        </button>
                      </div>
                    </div>

                    <div className="max-h-80 overflow-y-auto rounded-xl border border-border bg-card divide-y divide-border">
                      {visibleEd.map((stu, idx) => {
                        const entry = manualReceipts[stu.id] ?? { receiptNo: '', datePaid: '', amount: '' };
                        const identity = resolveReportClassIdentity({ studentGrade: stu.grade, sectionClass: stu.section_class });
                        return (
                          <div key={stu.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center px-3 py-2 text-xs">
                            <div className="sm:col-span-5 min-w-0">
                              <p className="font-bold text-foreground truncate">
                                <span className="text-muted-foreground mr-1.5">{idx + 1}.</span>
                                {stu.full_name}
                              </p>
                              <p className="text-[10px] text-muted-foreground truncate">
                                {identity.combinedLabel || 'Unassigned'}
                              </p>
                            </div>
                            <div className="sm:col-span-3">
                              <input
                                ref={(el) => { receiptInputRefs.current[stu.id] = el; }}
                                type="text"
                                aria-label={`Receipt number for ${stu.full_name}`}
                                value={entry.receiptNo || ''}
                                onChange={(e) => updateManualReceipt(stu.id, { receiptNo: e.target.value })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === 'ArrowDown') {
                                    e.preventDefault();
                                    const nextStu = visibleEd[idx + 1];
                                    if (nextStu) receiptInputRefs.current[nextStu.id]?.focus();
                                  } else if (e.key === 'ArrowUp') {
                                    e.preventDefault();
                                    const prevStu = visibleEd[idx - 1];
                                    if (prevStu) receiptInputRefs.current[prevStu.id]?.focus();
                                  }
                                }}
                                placeholder="Receipt No."
                                className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background font-mono text-xs font-bold text-foreground focus:outline-none focus:border-emerald-600"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <input
                                type="date"
                                aria-label={`Payment date for ${stu.full_name}`}
                                value={entry.datePaid || ''}
                                onChange={(e) => updateManualReceipt(stu.id, { datePaid: e.target.value })}
                                title="Date paid (optional)"
                                className="w-full px-2 py-1.5 rounded-lg border border-border bg-background text-[11px] text-foreground focus:outline-none focus:border-emerald-600"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <input
                                type="number"
                                aria-label={`Payment amount for ${stu.full_name}`}
                                min={0}
                                value={entry.amount || ''}
                                onChange={(e) => updateManualReceipt(stu.id, { amount: e.target.value })}
                                placeholder={flatRate ? `₦${flatRate}` : 'Amount ₦'}
                                className="w-full px-2 py-1.5 rounded-lg border border-border bg-background text-xs text-foreground focus:outline-none focus:border-emerald-600"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      )}

      {/* Database status for this school's registers, settlement figures & receipts */}
      {schoolId && (
        <FinanceWorkspaceSyncBar
          schoolId={schoolId}
          schoolName={school?.name}
          onRecordsChanged={() => {
            setWorkspaceVersion((v) => v + 1);
            setAiSyncVersion((v) => v + 1);
          }}
        />
      )}

      {/* Step 3 — Generate (or Phone-First Manual Sheet / 2-Doc Settlement Pack) */}
      <div ref={workspaceRef} />
      {docType === 'settlement_pack' ? (
        <div id="finance-settlement-anchor" className="scroll-mt-4">
          <SpecialSettlementSheetPanel
            key={`settlement-${aiSyncVersion}`}
            schoolId={schoolId}
            schoolName={school?.name || ''}
            academicYear={academicYear}
            termNumber={termNumber}
            currency={currency}
            defaultRillcodPct={docRillcodPct}
            defaultFlatRate={flatRate}
            syncedReceiptCount={Math.max(manualReceiptCount, manualSheetCount)}
            sourceAudit={settlementSourceAudit}
            editingRef={editingDoc?.ref ?? null}
            bankAccounts={bankAccounts}
            recalledConfig={recalledSettlementConfig}
            openOn={openSetOn}
            preparedBy={profile?.full_name || 'Finance Officer'}
            logoSrc={logoSrc}
            savedDocs={recentDocs.filter((d) => !d.schoolId || d.schoolId === schoolId)}
            onSaveStatements={(papers) => {
              if (!isAdmin) return;
              for (const p of papers) {
                saveRecentDoc({
                  ref: p.ref,
                  type: 'manual_sheet',
                  school: school?.name ?? (schoolId || 'Partner School'),
                  schoolId: schoolId || undefined,
                  term: p.termLabel,
                  amount: p.amount,
                  currency,
                  date: new Date().toISOString(),
                  studentCount: p.studentCount,
                  html: p.html,
                  manualSheetEntries: p.entries,
                  ownTerm: { academicYear: p.academicYear, termNumber: p.termNumber },
                });
              }
            }}
            onBackToSbs={() => {
              setDocType('manual_sheet');
              setPreviewHtml(null);
            }}
            onChangeYear={(y) => setAcademicYear(y)}
            onDocumentPrinted={(info) => {
              if (!isAdmin) return;
              saveRecentDoc({
                ref: info.ownTerm ? info.ref : (!saveAsNewCopyRef.current && editingDoc?.ref) || info.ref,
                ownTerm: info.ownTerm,
                type: 'settlement_pack',
                school: school?.name || info.config.documentTitle || 'Word of Faith Primary School',
                schoolId: schoolId || undefined,
                term: info.config.scopeMode === 'single_term'
                  ? `${info.config.activeTerm === '1' ? 'First' : info.config.activeTerm === '2' ? 'Second' : 'Third'} Term · ${info.config.sessionLabel}`
                  : info.config.sessionLabel,
                amount: info.amount,
                currency,
                date: new Date().toISOString(),
                studentCount: info.studentCount,
                html: info.html,
                settlementConfig: info.config,
              });
            }}
          />
        </div>
      ) : docType === 'manual_sheet' ? (
        <div id="finance-manual-sheet-anchor" className="scroll-mt-4">
          <ManualCollectionSheetPanel
            key={`manual-${aiSyncVersion}`}
            schoolId={schoolId}
            schoolName={school?.name || ''}
            termLabel={termLabel}
            academicYear={academicYear}
            termNumber={termNumber}
            defaultRate={flatRate}
            currency={currency}
            preparedBy={profile?.full_name || 'Finance Officer'}
            bankAccounts={bankAccounts}
            logoSrc={logoSrc}
            selectedGrade={gradeFilter}
            showBottomSummary={showBottomSummary}
            onToggleBottomSummary={setShowBottomSummary}
            recalledEntries={recalledManualEntries}
            editingRef={editingDoc?.ref ?? null}
            onOpenAiImport={(preload) => {
              if (preload && preload.length > 0) {
                setAiPreload({ rows: preload, nonce: Date.now() });
              }
              setAiBatchOpen(true);
            }}
            initialAllTermsMode={preferAllTerms}
            autoPreviewOnMount={autoPreviewSbs}
            onChangeTerm={(t) => { setPreferAllTerms(false); setAutoPreviewSbs(false); setTermNumber(t); }}
            onChangeYear={(y) => setAcademicYear(y)}
            onOpenSettlement={(yr) => {
              setOpenSetOn(null);
              setRecalledSettlementConfig(null);
              if (yr) setAcademicYear(yr);
              setDocType('settlement_pack');
              setTimeout(() => {
                document.getElementById('finance-settlement-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 140);
            }}
            onSyncToSharedReceipts={(sheetEntries: ManualSheetEntry[]) => {
              setManualSheetCount(sheetEntries.length);
              setManualReceipts((prev) => {
                let changed = false;
                const next = { ...prev };
                for (const row of sheetEntries) {
                  if (!row.student_id) continue;
                  const rec = row.receipt_no?.trim() || '';
                  const dt = row.payment_date?.trim() || undefined;
                  const amt = row.amount > 0 ? String(row.amount) : undefined;
                  // A default fee with no receipt or date is not a payment.
                  if (!rec && !dt) continue;
                  const cur = next[row.student_id];
                  if (!cur || cur.receiptNo !== rec || cur.datePaid !== dt || cur.amount !== amt) {
                    next[row.student_id] = { receiptNo: rec, datePaid: dt, amount: amt };
                    changed = true;
                  }
                }
                // Shown here, but not stored again: the learner list is the saved copy.
                return changed ? next : prev;
              });
            }}
            onSheetPrinted={(info) => {
              if (!isAdmin) return;
              saveRecentDoc({
                ref: (!saveAsNewCopyRef.current && editingDoc?.ref) || info.ref,
                type: 'manual_sheet',
                school: school?.name ?? (schoolId || 'Partner School'),
                term: info.termSummary || termLabel,
                amount: info.amount,
                currency,
                date: new Date().toISOString(),
                studentCount: info.studentCount,
                html: info.html,
                manualSheetEntries: info.entries,
              });
            }}
          />
        </div>
      ) : (
        <div>
          <p className="text-[10px] font-black uppercase tracking-widest text-primary mb-2">
            {editingDoc ? `Step 3 — Save Changes to ${editingDoc.ref}` : 'Step 3 — Generate & Print'}
          </p>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:flex-wrap">
            <button
              onClick={() => {
                saveAsNewCopyRef.current = false;
                if (docType === 'payment_register') void generatePaymentRegister();
                else if (docType === 'attendance_roster') void generateAttendanceRoster();
                else void generateBillingStatement();
              }}
              disabled={!canGenerate || loading}
              className="w-full sm:w-auto min-h-12 flex items-center justify-center gap-2 px-6 py-3 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs font-black uppercase tracking-wider disabled:opacity-40 transition-all shadow-lg shadow-primary/20"
            >
              {loading ? <ArrowPathIcon className="w-4 h-4 animate-spin" /> : <PrinterIcon className="w-4 h-4" />}
              {loading ? (editingDoc ? 'Updating…' : 'Generating…') : (() => {
                const verb = editingDoc ? 'Save & Update' : 'Generate';
                if (docType === 'payment_register') return `${verb} ${DOC_META.payment_register.title}`;
                if (docType === 'attendance_roster') return `${verb} ${DOC_META.attendance_roster.title}`;
                if (printMode === 'individual') return `${verb} ${DOC_META.fee_slips.title}`;
                return `${verb} ${DOC_META.billing_statement.title}`;
              })()}
            </button>
            {docType === 'billing_statement' && (
              <button
                type="button"
                disabled={!canGenerate || loading}
                onClick={() => {
                  saveAsNewCopyRef.current = false;
                  void generateBillingStatement('preview');
                }}
                className="w-full sm:w-auto min-h-12 flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-border bg-card hover:bg-muted text-foreground text-xs font-black uppercase tracking-wider disabled:opacity-40 transition-colors"
              >
                <DocumentTextIcon className="w-4 h-4" />
                <span>Preview First</span>
              </button>
            )}
            {editingDoc && (
              <button
                type="button"
                onClick={() => {
                  saveAsNewCopyRef.current = true;
                  if (docType === 'payment_register') void generatePaymentRegister();
                  else if (docType === 'attendance_roster') void generateAttendanceRoster();
                  else void generateBillingStatement();
                }}
                disabled={!canGenerate || loading}
                className="flex items-center gap-1.5 px-4 py-3 rounded-xl border border-primary/40 bg-primary/10 text-primary text-[10px] font-black uppercase tracking-widest hover:bg-primary/20 disabled:opacity-40 transition-colors"
              >
                <PlusIcon className="w-3.5 h-3.5" /> Save as New Copy
              </button>
            )}
            {lastStudents.length > 0 && (docType === 'billing_statement' || docType === 'payment_register' || docType === 'attendance_roster') && (
              <div className="flex items-center gap-1.5 w-full sm:w-auto sm:ml-auto">
                <select
                  aria-label="Choose billing export format"
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value as typeof exportFormat)}
                  className="flex-1 sm:flex-initial min-h-12 rounded-xl border border-border bg-card px-3 py-2 text-xs font-bold text-foreground focus:outline-none focus:border-primary"
                >
                  <option value="pdf">PDF (.pdf)</option>
                  {lastStatementHtml && <option value="docx">Word (.docx)</option>}
                  <option value="xlsx">Excel (.xlsx)</option>
                  <option value="csv">CSV (.csv)</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    if (exportFormat === 'pdf') void downloadBillingPdf();
                    else if (exportFormat === 'docx') downloadBillingDoc();
                    else if (exportFormat === 'xlsx') downloadBillingXlsx();
                    else downloadCsv();
                  }}
                  className="inline-flex min-h-12 items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-black shadow-sm transition-colors shrink-0"
                >
                  <DocumentTextIcon className="w-4 h-4" />
                  <span>Export</span>
                </button>
              </div>
            )}
            {(rosterResult || invoiceCreated) && (
              <button
                onClick={() => { setRosterResult(null); setInvoiceCreated(null); }}
                className="flex items-center gap-1.5 px-4 py-3 rounded-xl border border-border text-muted-foreground text-[10px] font-black uppercase tracking-widest hover:text-foreground transition-colors"
              >
                <XMarkIcon className="w-3.5 h-3.5" /> Clear Result
              </button>
            )}
          </div>
          {!canGenerate && (
            <p className="text-[10px] text-muted-foreground mt-2">
              {!schoolId ? '↑ Select a partner school to continue.' : 'Enter the date range to continue.'}
            </p>
          )}

          {/* Send to school email section (admin only) */}
          {isAdmin && lastStatement && docType === 'billing_statement' && (
            <div className="mt-4 pt-4 border-t border-border">
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-2">Send Statement to School</p>
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  type="email"
                  placeholder="school@email.com (leave blank to auto-resolve)"
                  value={recipientEmail}
                  onChange={e => setRecipientEmail(e.target.value)}
                  className="flex-1 min-w-48 px-3 py-2.5 bg-card border border-border text-sm rounded-xl focus:outline-none focus:border-primary placeholder:text-muted-foreground/50"
                />
                <button
                  onClick={sendToSchool}
                  disabled={sendingEmail}
                  className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-[10px] font-black uppercase tracking-widest disabled:opacity-50 transition-colors"
                >
                  {sendingEmail ? <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" /> : <span>✉</span>}
                  {sendingEmail ? 'Sending…' : 'Email Statement'}
                </button>
              </div>
              {emailSent && (
                <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-black mt-2 flex items-center gap-1">
                  <CheckCircleIcon className="w-3.5 h-3.5" /> {emailSent}
                </p>
              )}
              {emailError && (
                <p className="text-[10px] text-red-600 dark:text-red-400 mt-2">{emailError}</p>
              )}
              <p className="text-[9px] text-muted-foreground mt-1.5">
                Sends a branded email summary of ref <span className="font-mono">{lastStatement.invoiceRef}</span> · {lastStatement.period} to the school's billing contact.
              </p>
            </div>
          )}
        </div>
      )}

      {/* ── Inline preview pane (iPhone & Desktop pop-up-free preview) ── */}
      {previewHtml && (
        <div ref={resultRef} className="rounded-xl border-2 border-primary/20 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 bg-primary/5 border-b border-primary/20">
            <div className="flex items-center gap-2 min-w-0">
              <DocumentTextIcon className="w-4 h-4 text-primary shrink-0" />
              <p className="text-xs font-black text-primary truncate">
                {DOC_META.billing_statement.title} Preview
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  try {
                    const frameWin = iframeRef.current?.contentWindow;
                    if (frameWin) {
                      frameWin.focus();
                      frameWin.print();
                      return;
                    }
                  } catch { /* fall through */ }
                  printHtml(previewHtml, { features: 'width=960,height=820' });
                }}
                className="inline-flex min-h-10 sm:min-h-8 items-center gap-1.5 px-3 py-1.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg text-xs font-black transition-colors shadow-sm"
              >
                <PrinterIcon className="w-3.5 h-3.5" /> Print / PDF
              </button>
              <button
                type="button"
                onClick={() => setPreviewHtml(null)}
                className="inline-flex min-h-10 sm:min-h-8 items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 text-xs font-black transition-colors"
                title="Close preview"
              >
                <XMarkIcon className="w-3.5 h-3.5" /> Close
              </button>
            </div>
          </div>
          <div className="p-2 sm:p-4 bg-slate-100 dark:bg-slate-950/70">
            <ScaledIframePreview
              html={previewHtml}
              label={`${DOC_META.billing_statement.title} Preview`}
              baseWidth={840}
              minHeight={960}
            />
          </div>
          <iframe
            ref={iframeRef}
            srcDoc={previewHtml}
            title={`${DOC_META.billing_statement.title} print frame`}
            style={{ position: 'fixed', width: 1, height: 1, opacity: 0, pointerEvents: 'none', border: 'none' }}
          />
        </div>
      )}

      {/* ── Roster result card ─────────────────────────────────────── */}
      {rosterResult && (
        <div ref={resultRef} className="rounded-xl border-2 border-sky-500/30 bg-sky-500/5 p-4 space-y-3">
          <div className="flex items-start gap-3">
            <CheckCircleIcon className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-black text-foreground">Attendance Roster Generated</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">Ref: <span className="font-mono">{rosterResult.docRef}</span></p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-card rounded-lg p-3 text-center border border-border">
              <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mb-1">Students</p>
              <p className="text-xl font-black text-foreground">{rosterResult.studentCount}</p>
            </div>
            <div className="bg-card rounded-lg p-3 text-center border border-border">
              <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mb-1">Rate / Session</p>
              <p className="text-xl font-black text-foreground">
                {rosterResult.rate ? fmt(rosterResult.rate, currency) : '—'}
              </p>
            </div>
            <div className={`rounded-lg p-3 text-center border ${rosterResult.total ? 'border-sky-500/30 bg-sky-500/10' : 'border-border bg-card'}`}>
              <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mb-1">Total Due</p>
              <p className="text-xl font-black text-sky-600 dark:text-sky-400">
                {rosterResult.total ? fmt(rosterResult.total, currency) : '—'}
              </p>
            </div>
          </div>
          {isAdmin && rosterResult.total ? (
            <div className="flex items-center gap-3 pt-1">
              <button
                onClick={createInvoiceFromRoster}
                disabled={creatingInvoice}
                className="flex items-center gap-2 px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-[10px] font-black uppercase tracking-widest disabled:opacity-50 transition-colors"
              >
                {creatingInvoice
                  ? <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />
                  : <PlusIcon className="w-3.5 h-3.5" />}
                {creatingInvoice ? 'Creating Invoice…' : 'Create School Invoice from This Roster'}
              </button>
              <p className="text-[10px] text-muted-foreground">
                Creates a pre-filled school invoice sent directly to {school?.name}
              </p>
            </div>
          ) : (
            <p className="text-[10px] text-amber-600 dark:text-amber-400">
              Enter a rate per session above to enable invoice creation from this roster.
            </p>
          )}
        </div>
      )}

      {/* ── Invoice created success ─────────────────────────────────── */}
      {invoiceCreated && (
        <div ref={resultRef} className="rounded-xl border-2 border-emerald-500/30 bg-emerald-500/5 p-4 flex items-start gap-3">
          <CheckCircleIcon className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-black text-emerald-600 dark:text-emerald-400">School Invoice Created!</p>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              Invoice <span className="font-mono font-black text-foreground">{invoiceCreated.invoice_number}</span> has been created and marked as <span className="text-sky-600 dark:text-sky-400 font-black">SENT</span>.
              Go to the Invoices tab to view, email or download the PDF.
            </p>
          </div>
        </div>
      )}

      {/* ── Saved & Published Documents (Extracted CRUD Archive List) ── */}
      <BillingArchiveList
        docs={recentDocs}
        docMeta={DOC_META}
        archiveQuery={archiveQuery}
        onChangeQuery={setArchiveQuery}
        archiveTypeFilter={archiveTypeFilter}
        onChangeTypeFilter={setArchiveTypeFilter}
        editingRef={editingDoc?.ref ?? null}
        recallingRef={recallingRef}
        showArchived={showArchivedDocs}
        onToggleShowArchived={isAdmin ? toggleShowArchivedDocs : undefined}
        onOpen={(doc) => void openArchivedDoc(doc as RecentDoc)}
        onEdit={(doc) => void recallArchivedDoc(doc as RecentDoc)}
        onSwitchType={(doc, next) => void recallArchivedDoc(doc as RecentDoc, next)}
        onArchive={(doc) => void deleteArchivedDoc(doc as RecentDoc)}
        onRestore={isAdmin ? (doc) => void restoreArchivedDoc(doc as RecentDoc) : undefined}
        onDeletePermanent={isAdmin ? (doc) => void permanentlyDeleteArchivedDoc(doc as RecentDoc) : undefined}
        schoolFilter={schoolId && schools.length > 1 ? {
          name: school?.name || 'This school',
          showAll: showAllSchoolDocs,
          onChange: setShowAllSchoolDocs,
        } : undefined}
        onArchiveAll={() => void clearRecentDocs()}
        onViewAsOne={(docs, title) => void viewDocsAsOne(docs as RecentDoc[], title)}
        onTidyDuplicates={isAdmin ? () => void tidyDuplicates() : undefined}
      />

      {/* ── AI Multi-File Smart Sorter Modal ── */}
      <AiFinanceBatchImportModal
        open={aiBatchOpen}
        onClose={() => setAiBatchOpen(false)}
        schoolId={schoolId}
        schoolName={school?.name || ''}
        schools={schools.map((s) => ({ id: s.id, name: s.name }))}
        onSelectSchool={(nextId) => {
          setSchoolId(nextId);
          if (typeof window !== 'undefined' && nextId) {
            try { financeStore.setItem('rillcod_finance_last_school_id', nextId); } catch { /* ignore */ }
          }
        }}
        academicYear={academicYear}
        termNumber={termNumber}
        defaultRate={flatRate}
        currency={currency}
        preloadRows={aiPreload?.rows ?? null}
        preloadNonce={aiPreload?.nonce ?? 0}
        onImportApplied={({ targetTerm, targetYear, savedTermCount, inferredRate, openDestination, affectedTerms, importedRows }) => {
          // Clear any stale recalled Vault drafts so newly imported AI data is NEVER overwritten
          setRecalledManualEntries(null);
          setRecalledSettlementConfig(null);
          setEditingDoc(null);
          setAcademicYear(targetYear);
          setTermNumber(targetTerm);
          if (!flatRate && inferredRate && inferredRate > 0) {
            setFlatRate(String(inferredRate));
          }
          const multiTerm = (savedTermCount ?? affectedTerms.length) > 1;
          setPreferAllTerms(multiTerm);
          setAutoPreviewSbs(openDestination !== 'settlement');
          // Open the papers on the section and terms that were just imported
          const primary = importedRows.filter((r) => classifyBillingSection(r.class_label) === 'primary').length;
          setOpenSetOn({
            section: primary * 2 >= importedRows.length ? 'primary' : 'secondary',
            terms: affectedTerms,
          });
          if (openDestination === 'settlement' && primary > 0 && primary < importedRows.length) {
            toast.info('This import has Primary and Secondary learners. Use the section buttons to see each set.');
          }
          setAiSyncVersion((v) => v + 1);
          setManualSheetCount((c) => c + 1);
          // Also mirror matching student receipts straight into Receipts & Ref so every view stays in sync
          if (Array.isArray(importedRows) && importedRows.length > 0 && editorStudents.length > 0) {
            const byName = new Map(
              editorStudents.map((s) => [s.full_name.trim().toLowerCase().replace(/\s+/g, ' '), s.id]),
            );
            setManualReceipts((prev) => {
              const next = { ...prev };
              let changed = false;
              for (const row of importedRows) {
                if (row.term_number !== targetTerm) continue;
                const hitId = byName.get(row.student_name.trim().toLowerCase().replace(/\s+/g, ' '));
                if (!hitId) continue;
                const cur = next[hitId] ?? { receiptNo: '' };
                next[hitId] = {
                  receiptNo: row.receipt_no || cur.receiptNo || '',
                  datePaid: row.payment_date || cur.datePaid,
                  amount: row.amount > 0 ? String(row.amount) : cur.amount,
                };
                changed = true;
              }
              return changed ? next : prev;
            });
          }
          // Smoothly route straight to the destination chosen at AI Import finish
          if (openDestination === 'settlement') {
            setDocType('settlement_pack');
            setTimeout(() => {
              document.getElementById('finance-settlement-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 120);
          } else {
            setDocType('manual_sheet');
            setTimeout(() => {
              document.getElementById('finance-manual-sheet-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 120);
          }
        }}
      />

      {/* ── In-App Saved Document Viewer Modal (Portal on document.body — Full-Bleed Mobile-First!) ── */}
      {viewerDoc && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[10060] flex flex-col h-[100dvh] bg-slate-900/90 backdrop-blur-sm p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewerDoc(null);
          }}
        >
          <div className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:rounded-t-xl bg-card border-b border-border px-3 sm:px-4 py-2.5">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-black text-foreground truncate">{viewerDoc.title}</p>
                <p className="text-[10px] text-muted-foreground hidden sm:block">
                  {viewerDoc.combined ? 'All terms together · each term is still its own saved document' : 'Saved document · print it, or edit it to make changes'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewerDoc(null)}
                aria-label="Close document viewer"
                className="sm:hidden inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 shrink-0"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 shrink-0">
              {!viewerDoc.combined && <button
                type="button"
                onClick={() => {
                  const targetDoc = viewerDoc.doc;
                  setViewerDoc(null);
                  void recallArchivedDoc(targetDoc);
                }}
                className="inline-flex min-h-10 items-center justify-center gap-1 rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/20 px-3 py-1.5 text-xs font-black text-primary transition-colors"
              >
                Edit Document
              </button>}
              <button
                type="button"
                onClick={() => {
                  try {
                    const frameWin = viewerPrintFrameRef.current?.contentWindow;
                    if (frameWin) {
                      frameWin.focus();
                      frameWin.print();
                      return;
                    }
                  } catch { /* fall through */ }
                  printHtml(viewerDoc.html, { features: 'width=1024,height=800' });
                }}
                className="inline-flex min-h-10 items-center justify-center gap-1 rounded-lg bg-primary hover:bg-primary/90 px-3 py-1.5 text-xs font-black text-primary-foreground transition-colors"
              >
                <PrinterIcon className="w-3.5 h-3.5" /> Print / PDF
              </button>
              <button
                type="button"
                onClick={() => setViewerDoc(null)}
                aria-label="Close document viewer"
                className="hidden sm:inline-flex min-h-10 items-center justify-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-1.5 text-xs font-black text-rose-700 dark:text-rose-300 transition-colors"
              >
                <XMarkIcon className="w-4 h-4" />
                <span>Close</span>
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-auto sm:rounded-b-xl bg-slate-200 dark:bg-slate-950 p-2 sm:p-4">
            <div className="mx-auto max-w-5xl">
              <ScaledIframePreview
                html={viewerDoc.html}
                label={viewerDoc.title}
                baseWidth={viewerDoc.doc.type === 'settlement_pack' ? 1080 : 860}
                minHeight={960}
              />
            </div>
          </div>
          <iframe
            ref={viewerPrintFrameRef}
            srcDoc={viewerDoc.html}
            title={`${viewerDoc.title} print frame`}
            style={{ position: 'fixed', width: 1, height: 1, opacity: 0, pointerEvents: 'none', border: 'none' }}
          />
        </div>,
        document.body,
      )}
    </div>
  );
}

export default SchoolBillingDocsPanel;
