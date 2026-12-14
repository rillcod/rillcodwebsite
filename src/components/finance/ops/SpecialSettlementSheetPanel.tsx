'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PrinterIcon, EyeIcon, XMarkIcon, ArrowPathIcon, PlusIcon, TrashIcon, ArrowDownTrayIcon } from '@/lib/icons';
import {
  downloadStructuredPdf,
  downloadWordDoc,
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

export interface SettlementConfig {
  section: SettlementSection;
  documentTitle: string;
  sessionLabel: string;
  scopeMode: 'full_session' | 'single_term';
  activeTerm: '1' | '2' | '3';
  enableDeduction: boolean;
  deductionLabel: string;
  includeSchoolShareDoc: boolean;
  grossPerPupil: string;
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
  }) => void;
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

function termDisplayName(t: '1' | '2' | '3'): string {
  return t === '1' ? 'FIRST TERM' : t === '2' ? 'SECOND TERM' : 'THIRD TERM';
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
  syncedReceiptCount = 0,
  editingRef,
  bankAccounts = [],
  recalledConfig,
  onDocumentPrinted,
}: SpecialSettlementSheetPanelProps) {
  const startYr = parseInt(academicYear, 10) || new Date().getFullYear();
  const defaultSessionLabel = `${startYr}/${startYr + 1} ACADEMIC SESSION`;
  const isWof = /word\s+of\s+faith/i.test(schoolName || '') || !schoolName;

  const defaultSection: SettlementSection = /secondary|college|high\s+school|jss|sss/i.test(schoolName || '')
    ? 'secondary'
    : 'primary';

  const makeStorageKey = (sec: SettlementSection) =>
    `rillcod_special_settlement_${schoolId || 'default'}_${startYr}_${sec}`;

  const [cfg, setCfg] = useState<SettlementConfig>(() => ({
    section: defaultSection,
    documentTitle: buildOfficialHeading(schoolName, defaultSection),
    sessionLabel: defaultSessionLabel,
    scopeMode: 'full_session',
    activeTerm: termNumber === '2' || termNumber === '3' ? termNumber : '1',
    enableDeduction: isWof,
    deductionLabel: 'LESS FOR SCHOOL FACILITIES',
    includeSchoolShareDoc: isWof,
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
  }));

  const [pullingCount, setPullingCount] = useState(false);
  const [canvasOpen, setCanvasOpen] = useState(true);
  const [canvasTab, setCanvasTab] = useState<'account' | 'admin' | 'both'>('both');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const skipNextStorageLoadRef = useRef(false);

  const storageKey = makeStorageKey(cfg.section);

  const switchSection = (nextSec: SettlementSection) => {
    const nextWof = /word\s+of\s+faith/i.test(schoolName || '') || !schoolName;
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(makeStorageKey(nextSec));
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<SettlementConfig>;
          setCfg((prev) => ({
            ...prev,
            ...parsed,
            section: nextSec,
            sessionLabel: defaultSessionLabel,
            documentTitle: parsed.documentTitle || buildOfficialHeading(schoolName, nextSec),
            pupils: { t1: '', t2: '', t3: '', ...(parsed.pupils ?? {}) },
            sssPupils: { t1: '', t2: '', t3: '', ...(parsed.sssPupils ?? {}) },
            schoolShareRecipients:
              Array.isArray(parsed.schoolShareRecipients) && parsed.schoolShareRecipients.length > 0
                ? parsed.schoolShareRecipients
                : prev.schoolShareRecipients,
          }));
          return;
        }
      } catch { /* ignore */ }
    }
    setCfg((prev) => ({
      ...prev,
      section: nextSec,
      sessionLabel: defaultSessionLabel,
      documentTitle: buildOfficialHeading(schoolName, nextSec),
      pupils: { t1: '', t2: '', t3: '' },
      sssPupils: { t1: '', t2: '', t3: '' },
      preparedBy: prev.preparedBy || (nextWof ? WOF_DEFAULTS.preparedBy : ''),
      auditedBy: prev.auditedBy || (nextWof ? WOF_DEFAULTS.auditedBy : ''),
      approvedBy: prev.approvedBy || (nextWof ? WOF_DEFAULTS.approvedBy : ''),
    }));
  };

  // Apply recalled config when user clicks Edit on a saved Settlement Pack in the Vault
  useEffect(() => {
    if (!recalledConfig) return;
    skipNextStorageLoadRef.current = true;
    setCfg((prev) => ({
      ...prev,
      ...recalledConfig,
      section: recalledConfig.section ?? prev.section ?? 'primary',
      pupils: { ...prev.pupils, ...(recalledConfig.pupils ?? {}) },
      sssPupils: { ...prev.sssPupils, ...(recalledConfig.sssPupils ?? {}) },
      sssGrossPerPupil: recalledConfig.sssGrossPerPupil ?? prev.sssGrossPerPupil ?? prev.grossPerPupil,
      sssFacilitiesPerPupil: recalledConfig.sssFacilitiesPerPupil ?? prev.sssFacilitiesPerPupil ?? prev.facilitiesPerPupil,
      schoolShareRecipients:
        Array.isArray(recalledConfig.schoolShareRecipients) && recalledConfig.schoolShareRecipients.length > 0
          ? recalledConfig.schoolShareRecipients
          : prev.schoolShareRecipients,
    }));
  }, [recalledConfig]);

  // Restore saved config when school or academic year changes
  useEffect(() => {
    if (skipNextStorageLoadRef.current) {
      skipNextStorageLoadRef.current = false;
      return;
    }
    const nextWof = /word\s+of\s+faith/i.test(schoolName || '') || !schoolName;
    const nextSection: SettlementSection = /secondary|college|high\s+school|jss|sss/i.test(schoolName || '')
      ? 'secondary'
      : 'primary';
    const nextSession = `${startYr}/${startYr + 1} ACADEMIC SESSION`;
    const nextTerm: '1' | '2' | '3' = termNumber === '2' || termNumber === '3' ? termNumber : '1';
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(`rillcod_special_settlement_${schoolId || 'default'}_${startYr}_${nextSection}`);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<SettlementConfig>;
          setCfg((prev) => ({
            ...prev,
            ...parsed,
            section: parsed.section ?? nextSection,
            sessionLabel: nextSession,
            activeTerm: nextTerm,
            documentTitle: parsed.documentTitle || buildOfficialHeading(schoolName, parsed.section ?? nextSection),
            pupils: { t1: '', t2: '', t3: '', ...(parsed.pupils ?? {}) },
            sssPupils: { t1: '', t2: '', t3: '', ...(parsed.sssPupils ?? {}) },
            sssGrossPerPupil: parsed.sssGrossPerPupil ?? parsed.grossPerPupil ?? WOF_DEFAULTS.grossPerPupil,
            sssFacilitiesPerPupil: parsed.sssFacilitiesPerPupil ?? parsed.facilitiesPerPupil ?? WOF_DEFAULTS.facilitiesPerPupil,
            schoolShareRecipients:
              Array.isArray(parsed.schoolShareRecipients) && parsed.schoolShareRecipients.length > 0
                ? parsed.schoolShareRecipients
                : WOF_DEFAULT_RECIPIENTS.map((r) => ({ ...r })),
          }));
          return;
        }
      } catch { /* ignore */ }
    }
    setCfg({
      section: nextSection,
      documentTitle: buildOfficialHeading(schoolName, nextSection),
      sessionLabel: nextSession,
      scopeMode: 'full_session',
      activeTerm: nextTerm,
      enableDeduction: nextWof,
      deductionLabel: 'LESS FOR SCHOOL FACILITIES',
      includeSchoolShareDoc: nextWof,
      grossPerPupil: defaultFlatRate && parseFloat(defaultFlatRate) > 0 ? defaultFlatRate : WOF_DEFAULTS.grossPerPupil,
      facilitiesPerPupil: nextWof ? WOF_DEFAULTS.facilitiesPerPupil : '0',
      sssGrossPerPupil: defaultFlatRate && parseFloat(defaultFlatRate) > 0 ? defaultFlatRate : WOF_DEFAULTS.grossPerPupil,
      sssFacilitiesPerPupil: nextWof ? WOF_DEFAULTS.facilitiesPerPupil : '0',
      rillcodPct: nextWof ? WOF_DEFAULTS.rillcodPct : (defaultRillcodPct || '70'),
      pupils: { t1: '', t2: '', t3: '' },
      sssPupils: { t1: '', t2: '', t3: '' },
      schoolShareRecipients: (nextWof ? WOF_DEFAULT_RECIPIENTS : STANDARD_DEFAULT_RECIPIENTS).map((r) => ({ ...r })),
      preparedBy: nextWof ? WOF_DEFAULTS.preparedBy : '',
      auditedBy: nextWof ? WOF_DEFAULTS.auditedBy : '',
      approvedBy: nextWof ? WOF_DEFAULTS.approvedBy : '',
    });
  }, [schoolId, schoolName, startYr, termNumber, defaultRillcodPct, defaultFlatRate]);

  // Auto-save edits
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(cfg));
    } catch { /* ignore */ }
  }, [storageKey, cfg]);

  const calc = useMemo(() => {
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

    const p1 = Math.max(0, parseInt(cfg.pupils.t1, 10) || 0);
    const p2 = Math.max(0, parseInt(cfg.pupils.t2, 10) || 0);
    const p3 = Math.max(0, parseInt(cfg.pupils.t3, 10) || 0);

    const jssT1 = buildCol(p1, gross, fac);
    const jssT2 = buildCol(p2, gross, fac);
    const jssT3 = buildCol(p3, gross, fac);
    const jssGrand = cfg.scopeMode === 'single_term'
      ? (cfg.activeTerm === '1' ? jssT1 : cfg.activeTerm === '2' ? jssT2 : jssT3)
      : buildCol(p1 + p2 + p3, gross, fac);

    const s1 = isSec ? Math.max(0, parseInt(cfg.sssPupils?.t1 || '', 10) || 0) : 0;
    const s2 = isSec ? Math.max(0, parseInt(cfg.sssPupils?.t2 || '', 10) || 0) : 0;
    const s3 = isSec ? Math.max(0, parseInt(cfg.sssPupils?.t3 || '', 10) || 0) : 0;

    const sssT1 = buildCol(s1, sssGross, sssFac);
    const sssT2 = buildCol(s2, sssGross, sssFac);
    const sssT3 = buildCol(s3, sssGross, sssFac);
    const sssGrand = cfg.scopeMode === 'single_term'
      ? (cfg.activeTerm === '1' ? sssT1 : cfg.activeTerm === '2' ? sssT2 : sssT3)
      : buildCol(s1 + s2 + s3, sssGross, sssFac);

    const t1 = isSec ? sumCols(jssT1, sssT1) : jssT1;
    const t2 = isSec ? sumCols(jssT2, sssT2) : jssT2;
    const t3 = isSec ? sumCols(jssT3, sssT3) : jssT3;
    const grand = isSec ? sumCols(jssGrand, sssGrand) : jssGrand;

    const recipients = (cfg.schoolShareRecipients ?? []).map((r) => {
      const pct = Math.max(0, parseFloat(r.pct) || 0);
      return {
        ...r,
        pctNum: pct,
        t1Amt: Math.round((t1.schoolOthers * pct) / 100),
        t2Amt: Math.round((t2.schoolOthers * pct) / 100),
        t3Amt: Math.round((t3.schoolOthers * pct) / 100),
        grandAmt: Math.round((grand.schoolOthers * pct) / 100),
      };
    });
    const recipientPctTotal = Math.round(recipients.reduce((s, r) => s + r.pctNum, 0) * 100) / 100;

    return {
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
  }, [cfg]);

  const pullActivePupilCount = async (targetTerm: '1' | '2' | '3') => {
    if (!schoolId) {
      toast.error('Select a partner school above first.');
      return;
    }
    setPullingCount(true);
    try {
      const res = await fetch(
        `/api/billing/docs/data?mode=register&schoolId=${encodeURIComponent(schoolId)}&academicYear=${encodeURIComponent(String(startYr))}&termNumber=${encodeURIComponent(targetTerm)}`,
        { cache: 'no-store' },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not load pupil count');
      const students: Array<{ grade?: string | null; section_class?: string | null }> = Array.isArray(json.data?.students)
        ? json.data.students
        : [];
      const key = targetTerm === '1' ? 't1' : targetTerm === '2' ? 't2' : 't3';

      const isSssStudent = (st: { grade?: string | null; section_class?: string | null }) =>
        /\b(sss|ss\s*[1-3]|senior|grade\s*1[0-2]|year\s*1[0-2])\b/i.test(`${st.grade || ''} ${st.section_class || ''}`);
      const isJssStudent = (st: { grade?: string | null; section_class?: string | null }) =>
        /\b(jss|js\s*[1-3]|junior|grade\s*[7-9]|year\s*[7-9])\b/i.test(`${st.grade || ''} ${st.section_class || ''}`);

      if (cfg.section === 'secondary') {
        let jssCount = 0;
        let sssCount = 0;
        for (const st of students) {
          if (isSssStudent(st)) sssCount++;
          else if (isJssStudent(st)) jssCount++;
          else jssCount++;
        }
        setCfg((prev) => ({
          ...prev,
          pupils: { ...prev.pupils, [key]: String(jssCount) },
          sssPupils: { ...prev.sssPupils, [key]: String(sssCount) },
        }));
        toast.success(`Pulled Term ${targetTerm}: ${jssCount} JNR + ${sssCount} SNR students.`);
      } else if (cfg.section === 'junior_secondary') {
        const count = students.filter((st) => isJssStudent(st) && !isSssStudent(st)).length;
        setCfg((prev) => ({ ...prev, pupils: { ...prev.pupils, [key]: String(count) } }));
        toast.success(`Pulled ${count} Junior Secondary (JNR) student${count === 1 ? '' : 's'} for Term ${targetTerm}.`);
      } else if (cfg.section === 'senior_secondary') {
        const count = students.filter((st) => isSssStudent(st)).length;
        setCfg((prev) => ({ ...prev, pupils: { ...prev.pupils, [key]: String(count) } }));
        toast.success(`Pulled ${count} Senior Secondary (SNR) student${count === 1 ? '' : 's'} for Term ${targetTerm}.`);
      } else {
        const count = students.length;
        setCfg((prev) => ({ ...prev, pupils: { ...prev.pupils, [key]: String(count) } }));
        toast.success(`Pulled ${count} pupil${count === 1 ? '' : 's'} for Term ${targetTerm}.`);
      }
    } catch (e: any) {
      toast.error(e?.message || 'Failed to pull pupil count.');
    } finally {
      setPullingCount(false);
    }
  };

  const buildSheetHtml = (kind: 'account' | 'admin' | 'both', autoPrint: boolean) => {
    const isSingle = cfg.scopeMode === 'single_term';
    const singleCol = cfg.activeTerm === '1' ? calc.t1 : cfg.activeTerm === '2' ? calc.t2 : calc.t3;
    const periodHeading = isSingle
      ? `${termDisplayName(cfg.activeTerm)} · ${cfg.sessionLabel}`
      : cfg.sessionLabel;
    const dateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const secCode =
      cfg.section === 'junior_secondary'
        ? 'JNR'
        : cfg.section === 'senior_secondary'
          ? 'SNR'
          : cfg.section === 'secondary'
            ? 'SEC'
            : 'PRI';
    const docRef = editingRef || `${buildSchoolCode(schoolName)}-${startYr}-${secCode}-${isSingle ? `T${cfg.activeTerm}` : 'ALL'}`;

    const colHeaders = isSingle
      ? `<th style="width:36%">ITEMS</th>
         <th style="width:18%;text-align:right">RATE (${currency === 'USD' ? '$' : '₦'})</th>
         <th style="width:22%;text-align:right">${termDisplayName(cfg.activeTerm)}</th>
         <th style="width:24%;text-align:right">GRAND TOTAL (${currency === 'USD' ? '$' : '₦'})</th>`
      : `<th style="width:30%">ITEMS</th>
         <th style="width:12%;text-align:right">RATE</th>
         <th style="width:13%;text-align:right">1ST TERM</th>
         <th style="width:13%;text-align:right">2ND TERM</th>
         <th style="width:13%;text-align:right">3RD TERM</th>
         <th style="width:19%;text-align:right">GRAND TOTAL (${currency === 'USD' ? '$' : '₦'})</th>`;

    const rowCells = (
      label: string,
      rateText: string,
      v1: string,
      v2: string,
      v3: string,
      vSingle: string,
      vGrand: string,
      rowClass = '',
    ) => isSingle
        ? `<tr class="${rowClass}">
           <td class="item-col">${label}</td>
           <td class="num-col">${rateText}</td>
           <td class="num-col">${vSingle}</td>
           <td class="num-col grand-col">${vGrand}</td>
         </tr>`
        : `<tr class="${rowClass}">
           <td class="item-col">${label}</td>
           <td class="num-col">${rateText}</td>
           <td class="num-col">${v1}</td>
           <td class="num-col">${v2}</td>
           <td class="num-col">${v3}</td>
           <td class="num-col grand-col">${vGrand}</td>
         </tr>`;

    const sigBlock = `
      <div class="sigs">
        <div class="sig-row">
          <div class="sig-role">Prepared by:</div>
          <div class="sig-name">${escapeHtml(cfg.preparedBy || '__________________________________')}</div>
          <div class="sig-box"><div class="sig-space"></div><div class="sig-line">Sign / Date</div></div>
        </div>
        <div class="sig-row">
          <div class="sig-role">Audited by:</div>
          <div class="sig-name">${escapeHtml(cfg.auditedBy || '__________________________________')}</div>
          <div class="sig-box"><div class="sig-space"></div><div class="sig-line">Sign / Date</div></div>
        </div>
        <div class="sig-row">
          <div class="sig-role">Approved by:</div>
          <div class="sig-name">${escapeHtml(cfg.approvedBy || '__________________________________')}</div>
          <div class="sig-box"><div class="sig-space"></div><div class="sig-line">Sign / Date</div></div>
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

    const colSpan = isSingle ? 4 : 6;
    const sectionBanner = (label: string) =>
      `<tr class="sec-banner"><td colspan="${colSpan}">${label}</td></tr>`;

    const dedLabel = (cfg.deductionLabel || 'LESS FOR SCHOOL FACILITIES').trim().toUpperCase();
    const showDedRow = cfg.enableDeduction !== false;

    const buildAccountBlock = (
      unitLabel: string,
      g: number,
      f: number,
      b: number,
      cols: { t1: typeof calc.t1; t2: typeof calc.t2; t3: typeof calc.t3; grand: typeof calc.grand },
      highlightFinal: boolean,
    ) => {
      const sCol = cfg.activeTerm === '1' ? cols.t1 : cfg.activeTerm === '2' ? cols.t2 : cols.t3;
      return `
        ${rowCells(
        `NO. OF ${unitLabel}`,
        '—',
        cols.t1.count ? String(cols.t1.count) : '—',
        cols.t2.count ? String(cols.t2.count) : '—',
        cols.t3.count ? String(cols.t3.count) : '—',
        sCol.count ? String(sCol.count) : '0',
        String(cols.grand.count),
      )}
        ${rowCells(
        'AMOUNT PAID (GROSS)',
        fmtNaira(g, currency),
        cols.t1.amountPaid ? fmtNaira(cols.t1.amountPaid, currency) : '—',
        cols.t2.amountPaid ? fmtNaira(cols.t2.amountPaid, currency) : '—',
        cols.t3.amountPaid ? fmtNaira(cols.t3.amountPaid, currency) : '—',
        fmtNaira(sCol.amountPaid, currency),
        fmtNaira(cols.grand.amountPaid, currency),
      )}
        ${showDedRow ? rowCells(
        escapeHtml(dedLabel),
        fmtNaira(f, currency),
        cols.t1.facilities ? fmtNaira(cols.t1.facilities, currency) : '—',
        cols.t2.facilities ? fmtNaira(cols.t2.facilities, currency) : '—',
        cols.t3.facilities ? fmtNaira(cols.t3.facilities, currency) : '—',
        fmtNaira(sCol.facilities, currency),
        fmtNaira(cols.grand.facilities, currency),
      ) : ''}
        ${showDedRow ? rowCells(
        `BALANCE PER ${unitLabel === 'PUPILS' ? 'PUPIL' : 'STUDENT'} (NET)`,
        fmtNaira(b, currency),
        cols.t1.balance ? fmtNaira(cols.t1.balance, currency) : '—',
        cols.t2.balance ? fmtNaira(cols.t2.balance, currency) : '—',
        cols.t3.balance ? fmtNaira(cols.t3.balance, currency) : '—',
        fmtNaira(sCol.balance, currency),
        fmtNaira(cols.grand.balance, currency),
        'subtotal-row',
      ) : ''}
        ${rowCells(
        `EXTERNAL INSTRUCTORS — RILLCOD (${calc.rPct}%)`,
        `${calc.rPct}%`,
        cols.t1.rillcod ? fmtNaira(cols.t1.rillcod, currency) : '—',
        cols.t2.rillcod ? fmtNaira(cols.t2.rillcod, currency) : '—',
        cols.t3.rillcod ? fmtNaira(cols.t3.rillcod, currency) : '—',
        fmtNaira(sCol.rillcod, currency),
        fmtNaira(cols.grand.rillcod, currency),
        highlightFinal ? 'highlight-row' : '',
      )}
        ${rowCells(
        `SCHOOL / OTHERS (${calc.sPct}%)`,
        `${calc.sPct}%`,
        cols.t1.schoolOthers ? fmtNaira(cols.t1.schoolOthers, currency) : '—',
        cols.t2.schoolOthers ? fmtNaira(cols.t2.schoolOthers, currency) : '—',
        cols.t3.schoolOthers ? fmtNaira(cols.t3.schoolOthers, currency) : '—',
        fmtNaira(sCol.schoolOthers, currency),
        fmtNaira(cols.grand.schoolOthers, currency),
      )}`;
    };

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
        calc.t1.count ? String(calc.t1.count) : '—',
        calc.t2.count ? String(calc.t2.count) : '—',
        calc.t3.count ? String(calc.t3.count) : '—',
        String(singleCol.count),
        String(calc.grand.count),
      )}
        ${rowCells(
        'TOTAL AMOUNT PAID (GROSS)',
        '—',
        calc.t1.amountPaid ? fmtNaira(calc.t1.amountPaid, currency) : '—',
        calc.t2.amountPaid ? fmtNaira(calc.t2.amountPaid, currency) : '—',
        calc.t3.amountPaid ? fmtNaira(calc.t3.amountPaid, currency) : '—',
        fmtNaira(singleCol.amountPaid, currency),
        fmtNaira(calc.grand.amountPaid, currency),
      )}
        ${showDedRow ? rowCells(
        'TOTAL LESS SCHOOL FACILITIES',
        '—',
        calc.t1.facilities ? fmtNaira(calc.t1.facilities, currency) : '—',
        calc.t2.facilities ? fmtNaira(calc.t2.facilities, currency) : '—',
        calc.t3.facilities ? fmtNaira(calc.t3.facilities, currency) : '—',
        fmtNaira(singleCol.facilities, currency),
        fmtNaira(calc.grand.facilities, currency),
      ) : ''}
        ${showDedRow ? rowCells(
        'TOTAL NET DISTRIBUTABLE BALANCE',
        '—',
        calc.t1.balance ? fmtNaira(calc.t1.balance, currency) : '—',
        calc.t2.balance ? fmtNaira(calc.t2.balance, currency) : '—',
        calc.t3.balance ? fmtNaira(calc.t3.balance, currency) : '—',
        fmtNaira(singleCol.balance, currency),
        fmtNaira(calc.grand.balance, currency),
        'subtotal-row',
      ) : ''}
        ${rowCells(
        `TOTAL EXTERNAL INSTRUCTORS — RILLCOD (${calc.rPct}%)`,
        `${calc.rPct}%`,
        calc.t1.rillcod ? fmtNaira(calc.t1.rillcod, currency) : '—',
        calc.t2.rillcod ? fmtNaira(calc.t2.rillcod, currency) : '—',
        calc.t3.rillcod ? fmtNaira(calc.t3.rillcod, currency) : '—',
        fmtNaira(singleCol.rillcod, currency),
        fmtNaira(calc.grand.rillcod, currency),
        'highlight-row',
      )}
        ${rowCells(
        `TOTAL SCHOOL / OTHERS POOL (${calc.sPct}%)`,
        `${calc.sPct}%`,
        calc.t1.schoolOthers ? fmtNaira(calc.t1.schoolOthers, currency) : '—',
        calc.t2.schoolOthers ? fmtNaira(calc.t2.schoolOthers, currency) : '—',
        calc.t3.schoolOthers ? fmtNaira(calc.t3.schoolOthers, currency) : '—',
        fmtNaira(singleCol.schoolOthers, currency),
        fmtNaira(calc.grand.schoolOthers, currency),
      )}`
      : buildAccountBlock('PUPILS', calc.gross, calc.fac, calc.balPerPupil, { t1: calc.t1, t2: calc.t2, t3: calc.t3, grand: calc.grand }, true);

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const isWofDoc = /word\s+of\s+faith/i.test(`${schoolName} ${cfg.documentTitle}`);
    const schoolLogoSrc = isWofDoc ? `${origin}/images/schools/word-of-faith-logo.jpg` : '';
    const rillcodLogoSrc = `${origin}/logo.png`;

    const buildDocHeader = (tagLine: string) => `
      <div class="doc-header">
        <div class="doc-header-inner">
          ${schoolLogoSrc ? `<img src="${schoolLogoSrc}" alt="School Crest" class="doc-logo" onerror="this.style.display='none'" />` : '<div class="doc-logo-spacer"></div>'}
          <div class="doc-header-text">
            <div class="doc-title">${escapeHtml(cfg.documentTitle)}</div>
            <div class="doc-sub">${escapeHtml(periodHeading)}</div>
            <div class="doc-tag">${tagLine}</div>
          </div>
          <img src="${rillcodLogoSrc}" alt="Rillcod" class="doc-logo-right" onerror="this.style.display='none'" />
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

    const docFooterLine = `<div class="doc-foot">Official Financial Settlement Schedule · Generated ${dateStr} · Ref: ${docRef}</div>`;

    const accountPage = `
      <div class="doc-page">
        ${buildDocHeader(`ACCOUNT SETTLEMENT SCHEDULE (${calc.isSec ? 'SECONDARY: JSS &amp; SSS SEPARATED' : 'PRIMARY SECTION'}) · ${calc.rPct}% / ${calc.sPct}% SPLIT · Ref: ${docRef} · ${dateStr}`)}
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

    const adminColHeaders = isSingle
      ? `<th style="width:36%">${calc.sPct}% FOR SCHOOL / OTHERS</th>
         <th style="width:12%;text-align:center">%</th>
         <th style="width:24%;text-align:right">AMOUNT (${currency === 'USD' ? '$' : '₦'})</th>
         <th style="width:28%;text-align:center">ACCOUNT NUMBER</th>`
      : `<th style="width:28%">${calc.sPct}% FOR SCHOOL / OTHERS</th>
         <th style="width:7%;text-align:center">%</th>
         <th style="width:12%;text-align:right">1ST TERM</th>
         <th style="width:12%;text-align:right">2ND TERM</th>
         <th style="width:12%;text-align:right">3RD TERM</th>
         <th style="width:14%;text-align:right">GRAND TOTAL (${currency === 'USD' ? '$' : '₦'})</th>
         <th style="width:15%;text-align:center">ACCOUNT NUMBER</th>`;

    const adminPoolRow = isSingle
      ? `<tr class="subtotal-row">
           <td class="item-col">${calc.sPct}% FOR SCHOOL / OTHERS (POOL)</td>
           <td style="text-align:center;font-weight:900">${calc.recipientPctTotal}%</td>
           <td class="num-col grand-col">${fmtNaira(singleCol.schoolOthers, currency)}</td>
           <td style="text-align:center;color:#64748b">—</td>
         </tr>`
      : `<tr class="subtotal-row">
           <td class="item-col">${calc.sPct}% FOR SCHOOL / OTHERS (POOL)</td>
           <td style="text-align:center;font-weight:900">${calc.recipientPctTotal}%</td>
           <td class="num-col">${calc.t1.schoolOthers ? fmtNaira(calc.t1.schoolOthers, currency) : '—'}</td>
           <td class="num-col">${calc.t2.schoolOthers ? fmtNaira(calc.t2.schoolOthers, currency) : '—'}</td>
           <td class="num-col">${calc.t3.schoolOthers ? fmtNaira(calc.t3.schoolOthers, currency) : '—'}</td>
           <td class="num-col grand-col">${fmtNaira(calc.grand.schoolOthers, currency)}</td>
           <td style="text-align:center;color:#64748b">—</td>
         </tr>`;

    const adminRecipientRows = calc.recipients
      .map((r) => {
        const singleAmt = cfg.activeTerm === '1' ? r.t1Amt : cfg.activeTerm === '2' ? r.t2Amt : r.t3Amt;
        const acct = escapeHtml(r.accountNumber || '');
        if (isSingle) {
          return `<tr>
            <td class="item-col">${escapeHtml(r.role)}</td>
            <td style="text-align:center;font-weight:800">${r.pctNum}</td>
            <td class="num-col">${singleAmt ? fmtNaira(singleAmt, currency) : '—'}</td>
            <td style="text-align:center;font-family:monospace;font-weight:700;letter-spacing:0.4px">${acct}</td>
          </tr>`;
        }
        return `<tr>
          <td class="item-col">${escapeHtml(r.role)}</td>
          <td style="text-align:center;font-weight:800">${r.pctNum}</td>
          <td class="num-col">${r.t1Amt ? fmtNaira(r.t1Amt, currency) : '—'}</td>
          <td class="num-col">${r.t2Amt ? fmtNaira(r.t2Amt, currency) : '—'}</td>
          <td class="num-col">${r.t3Amt ? fmtNaira(r.t3Amt, currency) : '—'}</td>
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
             <td class="num-col">${fmtNaira((cfg.activeTerm === '1' ? calc.jss.t1 : cfg.activeTerm === '2' ? calc.jss.t2 : calc.jss.t3).schoolOthers, currency)}</td>
             <td style="text-align:center;color:#64748b">—</td>
           </tr>
           <tr>
             <td class="item-col" style="color:#475569">↳ SENIOR SECONDARY (SNR) ${calc.sPct}% POOL</td>
             <td style="text-align:center;color:#64748b">SNR</td>
             <td class="num-col">${fmtNaira((cfg.activeTerm === '1' ? calc.sss.t1 : cfg.activeTerm === '2' ? calc.sss.t2 : calc.sss.t3).schoolOthers, currency)}</td>
             <td style="text-align:center;color:#64748b">—</td>
           </tr>`
        : `<tr>
             <td class="item-col" style="color:#475569">↳ JUNIOR SECONDARY (JNR) ${calc.sPct}% POOL</td>
             <td style="text-align:center;color:#64748b">JNR</td>
             <td class="num-col">${calc.jss.t1.schoolOthers ? fmtNaira(calc.jss.t1.schoolOthers, currency) : '—'}</td>
             <td class="num-col">${calc.jss.t2.schoolOthers ? fmtNaira(calc.jss.t2.schoolOthers, currency) : '—'}</td>
             <td class="num-col">${calc.jss.t3.schoolOthers ? fmtNaira(calc.jss.t3.schoolOthers, currency) : '—'}</td>
             <td class="num-col">${fmtNaira(calc.jss.grand.schoolOthers, currency)}</td>
             <td style="text-align:center;color:#64748b">—</td>
           </tr>
           <tr>
             <td class="item-col" style="color:#475569">↳ SENIOR SECONDARY (SNR) ${calc.sPct}% POOL</td>
             <td style="text-align:center;color:#64748b">SNR</td>
             <td class="num-col">${calc.sss.t1.schoolOthers ? fmtNaira(calc.sss.t1.schoolOthers, currency) : '—'}</td>
             <td class="num-col">${calc.sss.t2.schoolOthers ? fmtNaira(calc.sss.t2.schoolOthers, currency) : '—'}</td>
             <td class="num-col">${calc.sss.t3.schoolOthers ? fmtNaira(calc.sss.t3.schoolOthers, currency) : '—'}</td>
             <td class="num-col">${fmtNaira(calc.sss.grand.schoolOthers, currency)}</td>
             <td style="text-align:center;color:#64748b">—</td>
           </tr>`
      : '';

    const adminPage = `
      <div class="doc-page${kind === 'both' ? ' page-break' : ''}">
        ${buildDocHeader(`ADMINISTRATIVE ${calc.sPct}% SCHOOL / OTHERS DISBURSEMENT SCHEDULE · Ref: ${docRef} · ${dateStr}`)}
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
                   <td class="num-col">${fmtNaira(singleCol.schoolOthers, currency)}</td>
                   <td style="text-align:center;font-size:10px">+ Facilities ${fmtNaira(singleCol.facilities, currency)}</td>
                 </tr>`
        : `<tr class="highlight-row">
                   <td class="item-col">TOTAL DISBURSED (${calc.sPct}% POOL)</td>
                   <td style="text-align:center">${calc.recipientPctTotal}%</td>
                   <td class="num-col">${calc.t1.schoolOthers ? fmtNaira(calc.t1.schoolOthers, currency) : '—'}</td>
                   <td class="num-col">${calc.t2.schoolOthers ? fmtNaira(calc.t2.schoolOthers, currency) : '—'}</td>
                   <td class="num-col">${calc.t3.schoolOthers ? fmtNaira(calc.t3.schoolOthers, currency) : '—'}</td>
                   <td class="num-col">${fmtNaira(calc.grand.schoolOthers, currency)}</td>
                   <td style="text-align:center;font-size:10px">+ Facilities ${fmtNaira(calc.grand.facilities, currency)}</td>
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

    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(titleLabel)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Segoe UI', system-ui, Arial, sans-serif; color: #0f172a; background: #e2e8f0; padding: 18px; -webkit-print-color-adjust: exact; print-color-adjust: exact; font-variant-numeric: tabular-nums; }
  .toolbar { max-width: 272mm; margin: 0 auto 14px; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 16px; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; }
  .tb-btn { border: 1px solid #cbd5e1; background: #fff; color: #0f172a; font-size: 13px; font-weight: 800; padding: 8px 16px; border-radius: 8px; cursor: pointer; }
  .tb-btn-primary { background: #0f172a; border-color: #0f172a; color: #fff; }
  .doc-page { max-width: 272mm; min-height: 182mm; display: flex; flex-direction: column; margin: 0 auto 20px; background: #fff; padding: 14mm 15mm 12mm; border-radius: 8px; box-shadow: 0 3px 16px rgba(15,23,42,.10); }
  .doc-bottom { margin-top: auto; padding-top: 20px; }
  .doc-header { border-top: 4px solid #0f172a; border-bottom: 2.5px solid #0f172a; padding: 12px 0 12px; margin-bottom: 16px; }
  .doc-header-inner { display: flex; align-items: center; justify-content: space-between; gap: 18px; }
  .doc-header-text { flex: 1; min-width: 0; text-align: center; }
  .doc-logo { width: 80px; height: 80px; object-fit: contain; flex-shrink: 0; }
  .doc-logo-spacer { width: 56px; flex-shrink: 0; }
  .doc-logo-right { width: 60px; height: 60px; object-fit: contain; flex-shrink: 0; opacity: 0.95; }
  .doc-title { font-size: 23px; font-weight: 900; letter-spacing: 0.4px; text-transform: uppercase; color: #0f172a; line-height: 1.2; }
  .doc-sub { font-size: 16px; font-weight: 800; color: #1e293b; margin-top: 4px; text-transform: uppercase; }
  .doc-tag { font-size: 11.5px; font-weight: 700; color: #334155; margin-top: 6px; letter-spacing: 0.25px; }
  .kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; break-inside: avoid; }
  .kpi-card { border: 1.5px solid #64748b; border-radius: 6px; padding: 9px 12px; background: #fff; text-align: center; }
  .kpi-focus { border: 2px solid #0f172a; background: #f8fafc; }
  .kpi-lbl { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.35px; color: #475569; }
  .kpi-val { font-size: 18px; font-weight: 900; color: #0f172a; margin-top: 3px; }
  .doc-foot { margin-top: 22px; padding-top: 8px; border-top: 1px solid #cbd5e1; text-align: center; font-size: 10.5px; font-weight: 700; color: #475569; letter-spacing: 0.2px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 26px; font-size: 14.5px; }
  thead th { background: #0f172a; color: #fff; font-size: 12.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; padding: 12px 13px; border: 1.5px solid #0f172a; text-align: left; }
  tbody td { padding: 12px 13px; border: 1.5px solid #64748b; color: #0f172a; font-weight: 700; line-height: 1.3; }
  .item-col { font-weight: 800; text-transform: uppercase; font-size: 13.5px; letter-spacing: 0.2px; }
  .num-col { text-align: right; font-weight: 800; font-size: 14.5px; white-space: nowrap; }
  .grand-col { background: #f8fafc; font-weight: 900; font-size: 15px; }
  tr.subtotal-row td { background: #f1f5f9; font-weight: 900; border-top: 2.5px solid #334155; }
  tr.sec-banner td { background: #e2e8f0; color: #0f172a; font-weight: 900; font-size: 12.5px; letter-spacing: 0.5px; text-transform: uppercase; padding: 8px 13px; }
  tr.highlight-row td { background: #ecfdf5; color: #064e3b; font-weight: 900; font-size: 15px; border-top: 2.5px solid #047857; border-bottom: 2.5px solid #047857; }
  .bank-box { margin-top: 16px; margin-bottom: 10px; border: 1.5px solid #0f172a; border-radius: 6px; padding: 11px 14px; background: #fff; break-inside: avoid; }
  .bank-title { font-size: 11.5px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.5px; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 5px; margin-bottom: 8px; }
  .bank-grid { display: flex; flex-wrap: wrap; gap: 18px; }
  .bank-card { flex: 1; min-width: 210px; }
  .bank-name { font-size: 12px; font-weight: 800; color: #334155; text-transform: uppercase; }
  .bank-acct { font-size: 17px; font-weight: 900; font-family: monospace; letter-spacing: 1px; color: #0f172a; margin: 2px 0; }
  .bank-holder { font-size: 12.5px; font-weight: 700; color: #1e293b; }
  .sigs { margin-top: 36px; display: flex; flex-direction: column; gap: 22px; break-inside: avoid; }
  .sig-row { display: grid; grid-template-columns: 155px 1fr 310px; align-items: end; gap: 22px; font-size: 15.5px; }
  .sig-role { font-weight: 800; color: #1e293b; padding-bottom: 20px; }
  .sig-name { font-weight: 800; color: #0f172a; padding-bottom: 20px; }
  .sig-box { display: flex; flex-direction: column; }
  .sig-space { height: 42px; }
  .sig-line { border-top: 1.5px solid #0f172a; padding-top: 6px; text-align: center; font-size: 13px; font-weight: 700; color: #1e293b; }
  @media print {
    body { background: #fff; padding: 0; }
    .toolbar { display: none !important; }
    .doc-page { max-width: none; margin: 0; padding: 0; box-shadow: none; border-radius: 0; }
    .page-break { break-before: page; page-break-before: always; }
    thead th { background: #f1f5f9 !important; color: #0f172a !important; border: 1.5px solid #0f172a !important; }
    tr.highlight-row td { background: #f8fafc !important; color: #0f172a !important; border-top: 2.5px solid #0f172a !important; border-bottom: 2.5px solid #0f172a !important; }
  }
</style></head><body>
<div class="toolbar">
  <strong style="font-size:12px">${escapeHtml(titleLabel)}</strong>
  <div style="display:flex;gap:8px">
    <button type="button" class="tb-btn tb-btn-primary" onclick="window.print()">Print / Save PDF</button>
    <button type="button" class="tb-btn" onclick="window.close()">Close</button>
  </div>
</div>
${pagesHtml}
${autoPrint ? '<script>window.onload = () => { setTimeout(() => window.print(), 300); };</script>' : ''}
</body></html>`;

    return { html, docRef, titleLabel };
  };

  const openPrint = (kind: 'account' | 'admin' | 'both') => {
    const { html, docRef, titleLabel } = buildSheetHtml(kind, true);
    const cleanHtml = buildSheetHtml(kind, false).html;
    const w = window.open('', '_blank', 'width=1100,height=780');
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
    } else {
      setCanvasTab(kind);
      setCanvasOpen(true);
      toast.info('Pop-up blocked — use the Print button on the Live Document Canvas below.');
    }
    onDocumentPrinted?.({
      ref: docRef,
      title: titleLabel,
      amount: kind === 'admin' ? calc.grand.schoolOthers : calc.grand.rillcod,
      studentCount: calc.grand.count,
      html: cleanHtml,
      config: cfg,
    });
  };

  const saveToVaultOnly = () => {
    const { docRef, titleLabel, html } = buildSheetHtml('both', false);
    onDocumentPrinted?.({
      ref: docRef,
      title: titleLabel,
      amount: calc.grand.rillcod,
      studentCount: calc.grand.count,
      html,
      config: cfg,
    });
    toast.success(`Saved ${docRef} to the Preserved Document Vault.`);
  };

  const fileSlug = `${(cfg.documentTitle || 'settlement').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}-${startYr}`;

  const buildStructuredTables = () => {
    const isSingle = cfg.scopeMode === 'single_term';
    const singleCol = cfg.activeTerm === '1' ? calc.t1 : cfg.activeTerm === '2' ? calc.t2 : calc.t3;
    const periodHeading = isSingle ? `${termDisplayName(cfg.activeTerm)} · ${cfg.sessionLabel}` : cfg.sessionLabel;
    const sym = currency === 'USD' ? '$' : 'NGN ';

    const accHead = isSingle
      ? ['ITEMS', `RATE (${sym.trim()})`, termDisplayName(cfg.activeTerm), `GRAND TOTAL (${sym.trim()})`]
      : ['ITEMS', 'RATE', '1ST TERM', '2ND TERM', '3RD TERM', `GRAND TOTAL (${sym.trim()})`];

    const pushBlock = (
      target: Array<Array<string | number>>,
      heading: string | null,
      unit: string,
      g: number,
      f: number,
      b: number,
      cols: { t1: typeof calc.t1; t2: typeof calc.t2; t3: typeof calc.t3; grand: typeof calc.grand },
    ) => {
      const sCol = cfg.activeTerm === '1' ? cols.t1 : cfg.activeTerm === '2' ? cols.t2 : cols.t3;
      if (heading) target.push([heading, '', ...(isSingle ? ['', ''] : ['', '', '', ''])]);
      const mk = (lbl: string, rt: string | number, v1: number, v2: number, v3: number, vs: number, vg: number) =>
        isSingle ? [lbl, rt, vs, vg] : [lbl, rt, v1, v2, v3, vg];
      target.push(mk(`NO. OF ${unit}`, '-', cols.t1.count, cols.t2.count, cols.t3.count, sCol.count, cols.grand.count));
      target.push(mk('AMOUNT PAID (GROSS)', g, cols.t1.amountPaid, cols.t2.amountPaid, cols.t3.amountPaid, sCol.amountPaid, cols.grand.amountPaid));
      if (cfg.enableDeduction !== false) {
        target.push(mk((cfg.deductionLabel || 'LESS FOR SCHOOL FACILITIES').toUpperCase(), f, cols.t1.facilities, cols.t2.facilities, cols.t3.facilities, sCol.facilities, cols.grand.facilities));
        target.push(mk('BALANCE (NET DISTRIBUTABLE)', b, cols.t1.balance, cols.t2.balance, cols.t3.balance, sCol.balance, cols.grand.balance));
      }
      target.push(mk(`EXTERNAL INSTRUCTORS - RILLCOD (${calc.rPct}%)`, `${calc.rPct}%`, cols.t1.rillcod, cols.t2.rillcod, cols.t3.rillcod, sCol.rillcod, cols.grand.rillcod));
      target.push(mk(`SCHOOL / OTHERS (${calc.sPct}%)`, `${calc.sPct}%`, cols.t1.schoolOthers, cols.t2.schoolOthers, cols.t3.schoolOthers, sCol.schoolOthers, cols.grand.schoolOthers));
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
      : [`${calc.sPct}% FOR SCHOOL / OTHERS`, '%', '1ST TERM', '2ND TERM', '3RD TERM', `GRAND TOTAL (${sym.trim()})`, 'ACCOUNT NUMBER'];

    const adminBody: Array<Array<string | number>> = [
      ...(calc.isSec
        ? isSingle
          ? [
            [`JUNIOR SECONDARY (JNR) ${calc.sPct}% POOL`, 'JNR', (cfg.activeTerm === '1' ? calc.jss.t1 : cfg.activeTerm === '2' ? calc.jss.t2 : calc.jss.t3).schoolOthers, ''],
            [`SENIOR SECONDARY (SNR) ${calc.sPct}% POOL`, 'SNR', (cfg.activeTerm === '1' ? calc.sss.t1 : cfg.activeTerm === '2' ? calc.sss.t2 : calc.sss.t3).schoolOthers, ''],
          ]
          : [
            [`JUNIOR SECONDARY (JNR) ${calc.sPct}% POOL`, 'JNR', calc.jss.t1.schoolOthers, calc.jss.t2.schoolOthers, calc.jss.t3.schoolOthers, calc.jss.grand.schoolOthers, ''],
            [`SENIOR SECONDARY (SNR) ${calc.sPct}% POOL`, 'SNR', calc.sss.t1.schoolOthers, calc.sss.t2.schoolOthers, calc.sss.t3.schoolOthers, calc.sss.grand.schoolOthers, ''],
          ]
        : []),
      isSingle
        ? [`${calc.sPct}% FOR SCHOOL / OTHERS (POOL)`, `${calc.recipientPctTotal}%`, singleCol.schoolOthers, '']
        : [`${calc.sPct}% FOR SCHOOL / OTHERS (POOL)`, `${calc.recipientPctTotal}%`, calc.t1.schoolOthers, calc.t2.schoolOthers, calc.t3.schoolOthers, calc.grand.schoolOthers, ''],
      ...calc.recipients.map((r) => {
        const sAmt = cfg.activeTerm === '1' ? r.t1Amt : cfg.activeTerm === '2' ? r.t2Amt : r.t3Amt;
        return isSingle
          ? [r.role, r.pctNum, sAmt, r.accountNumber || '']
          : [r.role, r.pctNum, r.t1Amt, r.t2Amt, r.t3Amt, r.grandAmt, r.accountNumber || ''];
      }),
    ];

    const sigs = [
      { role: 'Prepared by', name: cfg.preparedBy },
      { role: 'Audited by', name: cfg.auditedBy },
      { role: 'Approved by', name: cfg.approvedBy },
    ];

    return { periodHeading, accHead, accBody, adminHead, adminBody, sigs };
  };

  const handleExportXlsx = () => {
    const { periodHeading, accHead, accBody, adminHead, adminBody, sigs } = buildStructuredTables();
    const sheets: XlsxSheetSpec[] = [
      {
        name: 'Doc 1 - Account Settlement',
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
      ...(cfg.includeSchoolShareDoc
        ? [{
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
        }]
        : []),
    ];
    downloadXlsxWorkbook(`${fileSlug}.xlsx`, sheets);
    toast.success(`Downloaded Excel workbook (.xlsx) with ${sheets.length} sheet${sheets.length === 1 ? '' : 's'}.`);
  };

  const handleExportDoc = () => {
    const { html, titleLabel } = buildSheetHtml('both', false);
    downloadWordDoc(`${fileSlug}.doc`, html, titleLabel);
    toast.success('Downloaded Word document (.doc) with both pages.');
  };

  const handleExportPdf = async () => {
    const { periodHeading, accHead, accBody, adminHead, adminBody, sigs } = buildStructuredTables();
    const pages: PdfTableSection[] = [
      {
        title: cfg.documentTitle,
        subtitle: `${periodHeading} · Account Settlement (${calc.rPct}% / ${calc.sPct}%)`,
        head: accHead,
        body: accBody,
        signatories: sigs,
      },
      ...(cfg.includeSchoolShareDoc
        ? [{
          title: cfg.documentTitle,
          subtitle: `${periodHeading} · ${calc.sPct}% School / Others Disbursement Schedule`,
          head: adminHead,
          body: adminBody,
          signatories: sigs,
        }]
        : []),
    ];
    await downloadStructuredPdf(`${fileSlug}.pdf`, pages, 'landscape');
    toast.success(`Downloaded ${pages.length}-page PDF (.pdf).`);
  };

  const liveCanvasDoc = useMemo(
    () => buildSheetHtml(canvasTab, false),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cfg, calc, canvasTab, currency, startYr],
  );

  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
        <div>
          <span className="inline-flex items-center rounded-full bg-emerald-100 text-emerald-950 border border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-200 dark:border-emerald-500/30 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider">
            Consolidated 2-Document Settlement
          </span>
          <h3 className="mt-1.5 text-sm sm:text-base font-black text-foreground">
            Fee Deduction + {calc.rPct}% / {calc.sPct}% Split &amp; School Share Sheets
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Consolidates the 3 manual sheets into <strong>1 Account Settlement Sheet</strong> (Fees − Facilities = Balance → {calc.rPct}%/{calc.sPct}% split) + <strong>1 School Share Admin Sheet</strong> across Terms 1–3 with automatic Grand Totals.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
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
              toast.success('Switched to Standard Partner Split (no facility deduction, 1-page Account Settlement).');
            }}
            className="rounded-xl border border-slate-300 dark:border-border bg-background hover:bg-muted px-3 py-1.5 text-xs font-bold text-foreground transition-colors"
          >
            Standard Split Preset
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
              toast.success('Loaded Word of Faith preset (₦20,000 − ₦5,000 = ₦15,000 @ 65% / 35% + 8-office Doc 2).');
            }}
            className="rounded-xl border border-emerald-600/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-1.5 text-xs font-black text-emerald-800 dark:text-emerald-300 transition-colors"
          >
            Word of Faith Preset
          </button>
        </div>
      </div>

      {/* School Section Switcher (Primary / JNR / SNR / Combined Secondary) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mr-1">School Section:</span>
          {([
            { id: 'primary' as const, label: 'Primary' },
            { id: 'junior_secondary' as const, label: 'Junior Sec (JNR)' },
            { id: 'senior_secondary' as const, label: 'Senior Sec (SNR)' },
            { id: 'secondary' as const, label: 'Secondary (JNR + SNR Separate)' },
          ]).map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => switchSection(sec.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-black transition-colors ${cfg.section === sec.id
                ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground shadow-sm'
                : 'border border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
            >
              {sec.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {syncedReceiptCount > 0 && !calc.isSec && (
            <button
              type="button"
              onClick={() => {
                const key = cfg.activeTerm === '1' ? 't1' : cfg.activeTerm === '2' ? 't2' : 't3';
                setCfg((p) => ({ ...p, pupils: { ...p.pupils, [key]: String(syncedReceiptCount) } }));
                toast.success(`Synced ${syncedReceiptCount} paid receipt${syncedReceiptCount === 1 ? '' : 's'} into Term ${cfg.activeTerm}.`);
              }}
              className="rounded-lg border border-emerald-600/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300 transition-colors"
            >
              Sync {syncedReceiptCount} Paid Receipt{syncedReceiptCount === 1 ? '' : 's'} → Term {cfg.activeTerm}
            </button>
          )}
          <span className="text-[10px] font-bold text-muted-foreground hidden sm:inline">
            Heading auto-syncs with school &amp; section
          </span>
        </div>
      </div>

      {/* Document Title, Session & Scope */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="sm:col-span-6">
          <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
            Official Document Title
          </label>
          <input
            type="text"
            value={cfg.documentTitle}
            onChange={(e) => setCfg((p) => ({ ...p, documentTitle: e.target.value }))}
            className="w-full min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-base sm:text-xs font-bold text-foreground focus:border-primary focus:outline-none"
          />
        </div>
        <div className="sm:col-span-3">
          <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
            Academic Session / Year
          </label>
          <input
            type="text"
            value={cfg.sessionLabel}
            onChange={(e) => setCfg((p) => ({ ...p, sessionLabel: e.target.value }))}
            placeholder="2025/2026 ACADEMIC SESSION"
            className="w-full min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-base sm:text-xs font-bold text-foreground focus:border-primary focus:outline-none"
          />
        </div>
        <div className="sm:col-span-3">
          <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
            Period Layout
          </label>
          <select
            aria-label="Settlement period layout"
            value={cfg.scopeMode === 'full_session' ? 'full_session' : `term_${cfg.activeTerm}`}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'full_session') setCfg((p) => ({ ...p, scopeMode: 'full_session' }));
              else setCfg((p) => ({ ...p, scopeMode: 'single_term', activeTerm: v.replace('term_', '') as '1' | '2' | '3' }));
            }}
            className="w-full min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-base sm:text-xs font-bold text-foreground focus:border-primary focus:outline-none"
          >
            <option value="full_session">Full Year (Term 1 + 2 + 3 + Grand Total)</option>
            <option value="term_1">First Term Only</option>
            <option value="term_2">Second Term Only</option>
            <option value="term_3">Third Term Only</option>
          </select>
        </div>
      </div>

      {/* Optional Arrangement Features (Scalable for Any Partner School) */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-3 py-2">
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-foreground">
          <input
            type="checkbox"
            checked={cfg.enableDeduction !== false}
            onChange={(e) => setCfg((p) => ({ ...p, enableDeduction: e.target.checked }))}
            className="h-3.5 w-3.5 accent-emerald-700"
          />
          <span>Deduct School Facilities / Levy before Split</span>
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
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-foreground sm:ml-auto">
          <input
            type="checkbox"
            checked={cfg.includeSchoolShareDoc !== false}
            onChange={(e) => setCfg((p) => ({ ...p, includeSchoolShareDoc: e.target.checked }))}
            className="h-3.5 w-3.5 accent-emerald-700"
          />
          <span>Include Document 2 ({calc.sPct}% School/Others Breakdown)</span>
        </label>
      </div>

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

      {/* Termly Pupil / Student Counts */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {([
          { key: 't1' as const, num: '1' as const, label: '1st Term', col: calc.t1 },
          { key: 't2' as const, num: '2' as const, label: '2nd Term', col: calc.t2 },
          { key: 't3' as const, num: '3' as const, label: '3rd Term', col: calc.t3 },
        ]).map((t) => {
          const dimmed = cfg.scopeMode === 'single_term' && cfg.activeTerm !== t.num;
          return (
            <div key={t.key} className={`rounded-xl border border-border bg-background p-3 space-y-2 ${dimmed ? 'opacity-45' : ''}`}>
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

      {/* Live Consolidated Grand Total Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10 p-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900/75 dark:text-emerald-300">Total Pupils</p>
          <p className="text-lg font-black text-emerald-950 dark:text-emerald-100 tabular-nums">{calc.grand.count}</p>
        </div>
        <div>
          <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900/75 dark:text-emerald-300">Gross Paid</p>
          <p className="text-lg font-black text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(calc.grand.amountPaid, currency)}</p>
        </div>
        <div>
          <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900/75 dark:text-emerald-300">Facilities</p>
          <p className="text-lg font-black text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(calc.grand.facilities, currency)}</p>
        </div>
        <div>
          <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900/75 dark:text-emerald-300">Rillcod ({calc.rPct}%)</p>
          <p className="text-lg font-black text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(calc.grand.rillcod, currency)}</p>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900/75 dark:text-emerald-300">School Total</p>
          <p className="text-lg font-black text-emerald-950 dark:text-emerald-100 tabular-nums">{fmtNaira(calc.grand.totalSchoolRetained, currency)}</p>
        </div>
      </div>

      {/* Document 2: Optional School / Others Share Breakdown Table */}
      {cfg.includeSchoolShareDoc !== false && (
        <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-black uppercase tracking-wider text-foreground">
                Document 2 — {calc.sPct}% School / Others Disbursement ({fmtNaira(calc.grand.schoolOthers, currency)})
              </p>
              <p className="text-[10px] text-muted-foreground">
                Splits the {calc.sPct}% school/others pool across school offices with Account Numbers.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider border ${Math.abs(calc.recipientPctTotal - 100) < 0.01
                  ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30'
                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                  }`}
              >
                Total: {calc.recipientPctTotal}%
              </span>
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
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card hover:bg-muted px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-foreground"
              >
                <PlusIcon className="h-3 w-3" /> Add Row
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            {calc.recipients.map((rec, idx) => (
              <div key={rec.id} className="grid grid-cols-12 gap-1.5 items-center rounded-lg border border-border bg-card px-2 py-1.5">
                <div className="col-span-5 sm:col-span-4">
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
                    className="w-full rounded-md border border-border bg-background px-2 py-1 text-xs font-bold text-foreground uppercase focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="col-span-2 sm:col-span-2">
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
                      className="w-full rounded-md border border-border bg-background px-2 py-1 pr-5 text-xs font-black text-foreground tabular-nums focus:border-primary focus:outline-none"
                    />
                    <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-muted-foreground">%</span>
                  </div>
                </div>
                <div className="col-span-5 sm:col-span-2 text-right text-xs font-black text-emerald-800 dark:text-emerald-300 tabular-nums pr-1">
                  {fmtNaira(rec.grandAmt, currency)}
                </div>
                <div className="col-span-10 sm:col-span-3">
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
                    className="w-full rounded-md border border-border bg-background px-2 py-1 text-xs font-mono text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    aria-label={`Remove ${rec.role}`}
                    onClick={() =>
                      setCfg((p) => ({
                        ...p,
                        schoolShareRecipients: p.schoolShareRecipients.filter((r) => r.id !== rec.id),
                      }))
                    }
                    className="p-1 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Signatories */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div>
          <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">Prepared By</label>
          <input
            type="text"
            value={cfg.preparedBy}
            onChange={(e) => setCfg((p) => ({ ...p, preparedBy: e.target.value }))}
            placeholder="Prepared by name"
            className="w-full min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-base sm:text-xs font-semibold text-foreground"
          />
        </div>
        <div>
          <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">Audited By</label>
          <input
            type="text"
            value={cfg.auditedBy}
            onChange={(e) => setCfg((p) => ({ ...p, auditedBy: e.target.value }))}
            placeholder="Audited by name"
            className="w-full min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-base sm:text-xs font-semibold text-foreground"
          />
        </div>
        <div>
          <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">Approved By</label>
          <input
            type="text"
            value={cfg.approvedBy}
            onChange={(e) => setCfg((p) => ({ ...p, approvedBy: e.target.value }))}
            placeholder="Approved by name"
            className="w-full min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-base sm:text-xs font-semibold text-foreground"
          />
        </div>
      </div>

      {/* Action Buttons: Consolidated Documents + PDF/Word/Excel */}
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 pt-2 border-t border-border">
        <button
          type="button"
          onClick={() => openPrint(cfg.includeSchoolShareDoc !== false ? 'both' : 'account')}
          className="col-span-2 sm:col-span-1 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-primary dark:text-primary-foreground px-4 py-2.5 text-xs font-black text-white shadow-sm transition-colors"
        >
          <PrinterIcon className="h-4 w-4" />
          <span>{cfg.includeSchoolShareDoc !== false ? 'Print Both (2-Doc Pack)' : 'Print Settlement Sheet'}</span>
        </button>
        {cfg.includeSchoolShareDoc !== false && (
          <>
            <button
              type="button"
              onClick={() => openPrint('account')}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 px-3.5 py-2 text-xs font-black text-white shadow-sm transition-colors"
            >
              <PrinterIcon className="h-4 w-4" />
              <span>Doc 1: Account ({calc.rPct}%/{calc.sPct}%)</span>
            </button>
            <button
              type="button"
              onClick={() => openPrint('admin')}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 dark:border-border bg-background hover:bg-muted px-3.5 py-2 text-xs font-bold text-foreground transition-colors"
            >
              <PrinterIcon className="h-4 w-4" />
              <span>Doc 2: {calc.sPct}% School/Others</span>
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => void handleExportPdf()}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-2 text-xs font-black text-rose-700 dark:text-rose-300 transition-colors"
        >
          <ArrowDownTrayIcon className="h-4 w-4" />
          <span>PDF</span>
        </button>
        <button
          type="button"
          onClick={handleExportDoc}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 px-3 py-2 text-xs font-black text-sky-800 dark:text-sky-300 transition-colors"
        >
          <ArrowDownTrayIcon className="h-4 w-4" />
          <span>Word (.doc)</span>
        </button>
        <button
          type="button"
          onClick={handleExportXlsx}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-emerald-600/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-2 text-xs font-black text-emerald-800 dark:text-emerald-300 transition-colors"
        >
          <ArrowDownTrayIcon className="h-4 w-4" />
          <span>Excel (.xlsx)</span>
        </button>
        {onDocumentPrinted && (
          <button
            type="button"
            onClick={saveToVaultOnly}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-emerald-600/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 py-2 text-xs font-black text-emerald-800 dark:text-emerald-300 transition-colors"
          >
            <span>Save to Vault</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setCanvasOpen((v) => !v)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-background hover:bg-muted px-3 py-2 text-xs font-bold text-foreground transition-colors ml-auto"
        >
          <EyeIcon className="h-4 w-4" />
          <span>{canvasOpen ? 'Hide Live Canvas' : 'Show Live Canvas'}</span>
        </button>
      </div>

      {/* Live WYSIWYG A4 Document Canvas */}
      {canvasOpen && (
        <div className="rounded-xl border-2 border-primary/30 overflow-hidden bg-slate-100 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-card border-b border-border px-3 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-primary mr-1">
                Live Document Canvas
              </span>
              {(cfg.includeSchoolShareDoc !== false
                ? [
                  { id: 'both' as const, label: 'Both Pages (2-Doc)' },
                  { id: 'account' as const, label: `Doc 1 · Account (${calc.rPct}%)` },
                  { id: 'admin' as const, label: `Doc 2 · ${calc.sPct}% School/Others` },
                ]
                : [
                  { id: 'account' as const, label: `Account Settlement (${calc.rPct}%/${calc.sPct}%)` },
                ]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCanvasTab(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-colors ${canvasTab === tab.id
                    ? 'bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground'
                    : 'border border-border bg-background text-muted-foreground hover:text-foreground'
                    }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => iframeRef.current?.contentWindow?.print()}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-[11px] font-black text-white transition-colors"
              >
                <PrinterIcon className="h-3.5 w-3.5" /> Print Canvas
              </button>
              <button
                type="button"
                onClick={() => setCanvasOpen(false)}
                aria-label="Hide live document canvas"
                className="rounded-lg border border-border bg-card p-1 text-foreground hover:bg-muted"
              >
                <XMarkIcon className="h-4 w-4" />
              </button>
            </div>
          </div>
          <iframe
            ref={iframeRef}
            srcDoc={liveCanvasDoc.html}
            title={liveCanvasDoc.titleLabel}
            className="w-full bg-white h-[420px] sm:h-[620px]"
            style={{ border: 'none' }}
          />
        </div>
      )}
    </div>
  );
}
