'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PrinterIcon, EyeIcon, XMarkIcon, ArrowPathIcon, PlusIcon, TrashIcon } from '@/lib/icons';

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

export interface SettlementConfig {
  documentTitle: string;
  sessionLabel: string;
  scopeMode: 'full_session' | 'single_term';
  activeTerm: '1' | '2' | '3';
  grossPerPupil: string;
  facilitiesPerPupil: string;
  rillcodPct: string;
  pupils: TermPupilCounts;
  schoolShareRecipients: SchoolShareRecipient[];
  preparedBy: string;
  auditedBy: string;
  approvedBy: string;
}

interface SpecialSettlementSheetPanelProps {
  schoolId: string;
  schoolName: string;
  academicYear: string;
  termNumber: string;
  currency?: string;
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

export function SpecialSettlementSheetPanel({
  schoolId,
  schoolName,
  academicYear,
  termNumber,
  currency = 'NGN',
  recalledConfig,
  onDocumentPrinted,
}: SpecialSettlementSheetPanelProps) {
  const startYr = parseInt(academicYear, 10) || new Date().getFullYear();
  const defaultSessionLabel = `${startYr}/${startYr + 1} ACADEMIC SESSION`;
  const isWof = /word\s+of\s+faith/i.test(schoolName || '') || !schoolName;

  const storageKey = `rillcod_special_settlement_${schoolId || 'default'}_${startYr}`;

  const [cfg, setCfg] = useState<SettlementConfig>(() => ({
    documentTitle: isWof
      ? WOF_DEFAULTS.documentTitle
      : `${(schoolName || 'PARTNER SCHOOL').toUpperCase()} CODING LESSON`,
    sessionLabel: defaultSessionLabel,
    scopeMode: 'full_session',
    activeTerm: termNumber === '2' || termNumber === '3' ? termNumber : '1',
    grossPerPupil: WOF_DEFAULTS.grossPerPupil,
    facilitiesPerPupil: WOF_DEFAULTS.facilitiesPerPupil,
    rillcodPct: WOF_DEFAULTS.rillcodPct,
    pupils: { t1: '', t2: '', t3: '' },
    schoolShareRecipients: WOF_DEFAULT_RECIPIENTS.map((r) => ({ ...r })),
    preparedBy: isWof ? WOF_DEFAULTS.preparedBy : '',
    auditedBy: isWof ? WOF_DEFAULTS.auditedBy : '',
    approvedBy: isWof ? WOF_DEFAULTS.approvedBy : '',
  }));

  const [pullingCount, setPullingCount] = useState(false);
  const [canvasOpen, setCanvasOpen] = useState(true);
  const [canvasTab, setCanvasTab] = useState<'account' | 'admin' | 'both'>('both');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  // Apply recalled config when user clicks Edit on a saved Settlement Pack in the Vault
  useEffect(() => {
    if (!recalledConfig) return;
    setCfg((prev) => ({
      ...prev,
      ...recalledConfig,
      pupils: { ...prev.pupils, ...(recalledConfig.pupils ?? {}) },
      schoolShareRecipients:
        Array.isArray(recalledConfig.schoolShareRecipients) && recalledConfig.schoolShareRecipients.length > 0
          ? recalledConfig.schoolShareRecipients
          : prev.schoolShareRecipients,
    }));
  }, [recalledConfig]);

  // Restore saved config when school or academic year changes
  useEffect(() => {
    const nextWof = /word\s+of\s+faith/i.test(schoolName || '') || !schoolName;
    const nextSession = `${startYr}/${startYr + 1} ACADEMIC SESSION`;
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<SettlementConfig>;
          setCfg((prev) => ({
            ...prev,
            ...parsed,
            pupils: { ...prev.pupils, ...(parsed.pupils ?? {}) },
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
      documentTitle: nextWof
        ? WOF_DEFAULTS.documentTitle
        : `${(schoolName || 'PARTNER SCHOOL').toUpperCase()} CODING LESSON`,
      sessionLabel: nextSession,
      scopeMode: 'full_session',
      activeTerm: termNumber === '2' || termNumber === '3' ? termNumber : '1',
      grossPerPupil: WOF_DEFAULTS.grossPerPupil,
      facilitiesPerPupil: WOF_DEFAULTS.facilitiesPerPupil,
      rillcodPct: WOF_DEFAULTS.rillcodPct,
      pupils: { t1: '', t2: '', t3: '' },
      schoolShareRecipients: WOF_DEFAULT_RECIPIENTS.map((r) => ({ ...r })),
      preparedBy: nextWof ? WOF_DEFAULTS.preparedBy : '',
      auditedBy: nextWof ? WOF_DEFAULTS.auditedBy : '',
      approvedBy: nextWof ? WOF_DEFAULTS.approvedBy : '',
    });
  }, [storageKey, schoolName, startYr, termNumber]);

  // Auto-save edits
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(cfg));
    } catch { /* ignore */ }
  }, [storageKey, cfg]);

  const calc = useMemo(() => {
    const gross = Math.max(0, parseFloat(cfg.grossPerPupil) || 0);
    const fac = Math.max(0, parseFloat(cfg.facilitiesPerPupil) || 0);
    const balPerPupil = Math.max(0, gross - fac);
    const rPct = Math.min(100, Math.max(0, parseFloat(cfg.rillcodPct) || 0));
    const sPct = Math.max(0, Math.round((100 - rPct) * 100) / 100);

    const p1 = Math.max(0, parseInt(cfg.pupils.t1, 10) || 0);
    const p2 = Math.max(0, parseInt(cfg.pupils.t2, 10) || 0);
    const p3 = Math.max(0, parseInt(cfg.pupils.t3, 10) || 0);

    const buildCol = (count: number) => {
      const amountPaid = count * gross;
      const facilities = count * fac;
      const balance = count * balPerPupil;
      const rillcod = Math.round((balance * rPct) / 100);
      const schoolOthers = Math.max(0, balance - rillcod);
      const totalSchoolRetained = facilities + schoolOthers;
      return { count, amountPaid, facilities, balance, rillcod, schoolOthers, totalSchoolRetained };
    };

    const t1 = buildCol(p1);
    const t2 = buildCol(p2);
    const t3 = buildCol(p3);
    const grand = cfg.scopeMode === 'single_term'
      ? (cfg.activeTerm === '1' ? t1 : cfg.activeTerm === '2' ? t2 : t3)
      : buildCol(p1 + p2 + p3);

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

    return { gross, fac, balPerPupil, rPct, sPct, t1, t2, t3, grand, recipients, recipientPctTotal };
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
      const count = Array.isArray(json.data?.students) ? json.data.students.length : 0;
      const key = targetTerm === '1' ? 't1' : targetTerm === '2' ? 't2' : 't3';
      setCfg((prev) => ({ ...prev, pupils: { ...prev.pupils, [key]: String(count) } }));
      toast.success(`Pulled ${count} pupil${count === 1 ? '' : 's'} for Term ${targetTerm}.`);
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
    const docRef = `WOF-${startYr}-${isSingle ? `T${cfg.activeTerm}` : 'ALL'}-${kind.toUpperCase()}`;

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
          <div class="sig-name">${escapeHtml(cfg.preparedBy || '____________________________')}</div>
          <div class="sig-line">Sign/Date</div>
        </div>
        <div class="sig-row">
          <div class="sig-role">Audited by:</div>
          <div class="sig-name">${escapeHtml(cfg.auditedBy || '____________________________')}</div>
          <div class="sig-line">Sign/Date</div>
        </div>
        <div class="sig-row">
          <div class="sig-role">Approved by:</div>
          <div class="sig-name">${escapeHtml(cfg.approvedBy || '____________________________')}</div>
          <div class="sig-line">Sign/Date</div>
        </div>
      </div>`;

    const accountPage = `
      <div class="doc-page">
        <div class="doc-header">
          <div class="doc-title">${escapeHtml(cfg.documentTitle)}</div>
          <div class="doc-sub">${escapeHtml(periodHeading)}</div>
          <div class="doc-tag">ACCOUNT SETTLEMENT SCHEDULE — FEE DEDUCTION &amp; ${calc.rPct}% / ${calc.sPct}% SPLIT · Ref: ${docRef} · ${dateStr}</div>
        </div>
        <table>
          <thead><tr>${colHeaders}</tr></thead>
          <tbody>
            ${rowCells(
              'NO. OF PUPILS',
              '—',
              calc.t1.count ? String(calc.t1.count) : '—',
              calc.t2.count ? String(calc.t2.count) : '—',
              calc.t3.count ? String(calc.t3.count) : '—',
              singleCol.count ? String(singleCol.count) : '0',
              String(calc.grand.count),
            )}
            ${rowCells(
              'AMOUNT PAID (GROSS)',
              fmtNaira(calc.gross, currency),
              calc.t1.amountPaid ? fmtNaira(calc.t1.amountPaid, currency) : '—',
              calc.t2.amountPaid ? fmtNaira(calc.t2.amountPaid, currency) : '—',
              calc.t3.amountPaid ? fmtNaira(calc.t3.amountPaid, currency) : '—',
              fmtNaira(singleCol.amountPaid, currency),
              fmtNaira(calc.grand.amountPaid, currency),
            )}
            ${rowCells(
              'LESS FOR SCHOOL FACILITIES',
              fmtNaira(calc.fac, currency),
              calc.t1.facilities ? fmtNaira(calc.t1.facilities, currency) : '—',
              calc.t2.facilities ? fmtNaira(calc.t2.facilities, currency) : '—',
              calc.t3.facilities ? fmtNaira(calc.t3.facilities, currency) : '—',
              fmtNaira(singleCol.facilities, currency),
              fmtNaira(calc.grand.facilities, currency),
            )}
            ${rowCells(
              'BALANCE PER PUPIL (NET DISTRIBUTABLE)',
              fmtNaira(calc.balPerPupil, currency),
              calc.t1.balance ? fmtNaira(calc.t1.balance, currency) : '—',
              calc.t2.balance ? fmtNaira(calc.t2.balance, currency) : '—',
              calc.t3.balance ? fmtNaira(calc.t3.balance, currency) : '—',
              fmtNaira(singleCol.balance, currency),
              fmtNaira(calc.grand.balance, currency),
              'subtotal-row',
            )}
            ${rowCells(
              `EXTERNAL INSTRUCTORS — RILLCOD (${calc.rPct}%)`,
              `${calc.rPct}%`,
              calc.t1.rillcod ? fmtNaira(calc.t1.rillcod, currency) : '—',
              calc.t2.rillcod ? fmtNaira(calc.t2.rillcod, currency) : '—',
              calc.t3.rillcod ? fmtNaira(calc.t3.rillcod, currency) : '—',
              fmtNaira(singleCol.rillcod, currency),
              fmtNaira(calc.grand.rillcod, currency),
              'highlight-row',
            )}
            ${rowCells(
              `SCHOOL / OTHERS (${calc.sPct}%)`,
              `${calc.sPct}%`,
              calc.t1.schoolOthers ? fmtNaira(calc.t1.schoolOthers, currency) : '—',
              calc.t2.schoolOthers ? fmtNaira(calc.t2.schoolOthers, currency) : '—',
              calc.t3.schoolOthers ? fmtNaira(calc.t3.schoolOthers, currency) : '—',
              fmtNaira(singleCol.schoolOthers, currency),
              fmtNaira(calc.grand.schoolOthers, currency),
            )}
          </tbody>
        </table>
        ${sigBlock}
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

    const adminPage = `
      <div class="doc-page${kind === 'both' ? ' page-break' : ''}">
        <div class="doc-header">
          <div class="doc-title">${escapeHtml(cfg.documentTitle)}</div>
          <div class="doc-sub">${escapeHtml(periodHeading)}</div>
          <div class="doc-tag">ADMINISTRATIVE ${calc.sPct}% SCHOOL / OTHERS DISBURSEMENT SCHEDULE · Ref: ${docRef} · ${dateStr}</div>
        </div>
        <table>
          <thead><tr>${adminColHeaders}</tr></thead>
          <tbody>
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
        ${sigBlock}
      </div>`;

    const pagesHtml = kind === 'account' ? accountPage : kind === 'admin' ? adminPage : `${accountPage}${adminPage}`;
    const titleLabel = kind === 'account'
      ? `${cfg.documentTitle} — Account Settlement`
      : kind === 'admin'
        ? `${cfg.documentTitle} — School Share Summary`
        : `${cfg.documentTitle} — Consolidated 2-Doc Pack`;

    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(titleLabel)}</title>
<style>
  @page { size: A4 landscape; margin: 14mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Segoe UI', system-ui, Arial, sans-serif; color: #0f172a; background: #f1f5f9; padding: 16px; -webkit-print-color-adjust: exact; print-color-adjust: exact; font-variant-numeric: tabular-nums; }
  .toolbar { max-width: 265mm; margin: 0 auto 14px; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 14px; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; }
  .tb-btn { border: 1px solid #cbd5e1; background: #fff; color: #0f172a; font-size: 12px; font-weight: 800; padding: 7px 14px; border-radius: 8px; cursor: pointer; }
  .tb-btn-primary { background: #0f172a; border-color: #0f172a; color: #fff; }
  .doc-page { max-width: 265mm; margin: 0 auto 18px; background: #fff; padding: 14mm 14mm 12mm; border-radius: 8px; box-shadow: 0 2px 12px rgba(15,23,42,.08); }
  .doc-header { border-bottom: 2.5px solid #0f172a; padding-bottom: 10px; margin-bottom: 16px; }
  .doc-title { font-size: 18px; font-weight: 900; letter-spacing: 0.4px; text-transform: uppercase; color: #0f172a; }
  .doc-sub { font-size: 13px; font-weight: 800; color: #334155; margin-top: 3px; text-transform: uppercase; }
  .doc-tag { font-size: 10px; font-weight: 700; color: #475569; margin-top: 6px; letter-spacing: 0.3px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 12px; }
  thead th { background: #0f172a; color: #fff; font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; padding: 9px 10px; border: 1px solid #0f172a; text-align: left; }
  tbody td { padding: 10px 10px; border: 1px solid #94a3b8; color: #0f172a; font-weight: 600; }
  .item-col { font-weight: 800; text-transform: uppercase; font-size: 11px; letter-spacing: 0.2px; }
  .num-col { text-align: right; font-weight: 700; white-space: nowrap; }
  .grand-col { background: #f8fafc; font-weight: 900; }
  tr.subtotal-row td { background: #f1f5f9; font-weight: 900; border-top: 2px solid #475569; }
  tr.highlight-row td { background: #ecfdf5; color: #064e3b; font-weight: 900; border-top: 2px solid #047857; border-bottom: 2px solid #047857; }
  .sigs { margin-top: 26px; display: flex; flex-direction: column; gap: 22px; }
  .sig-row { display: grid; grid-template-columns: 120px 1fr 190px; align-items: end; gap: 16px; font-size: 12.5px; }
  .sig-role { font-weight: 700; color: #334155; }
  .sig-name { font-weight: 800; color: #0f172a; }
  .sig-line { border-top: 1px solid #0f172a; padding-top: 4px; text-align: center; font-size: 11px; font-weight: 700; color: #334155; }
  @media print {
    body { background: #fff; padding: 0; }
    .toolbar { display: none !important; }
    .doc-page { max-width: none; margin: 0; padding: 0; box-shadow: none; border-radius: 0; }
    .page-break { break-before: page; page-break-before: always; }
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
        <button
          type="button"
          onClick={() => {
            setCfg((prev) => ({
              ...prev,
              documentTitle: WOF_DEFAULTS.documentTitle,
              grossPerPupil: WOF_DEFAULTS.grossPerPupil,
              facilitiesPerPupil: WOF_DEFAULTS.facilitiesPerPupil,
              rillcodPct: WOF_DEFAULTS.rillcodPct,
              schoolShareRecipients: WOF_DEFAULT_RECIPIENTS.map((r) => ({ ...r })),
              preparedBy: WOF_DEFAULTS.preparedBy,
              auditedBy: WOF_DEFAULTS.auditedBy,
              approvedBy: WOF_DEFAULTS.approvedBy,
            }));
            toast.success('Loaded Word of Faith default arrangement (₦20,000 − ₦5,000 = ₦15,000 @ 65% / 35%).');
          }}
          className="shrink-0 rounded-xl border border-slate-300 dark:border-border bg-background hover:bg-muted px-3 py-1.5 text-xs font-bold text-foreground transition-colors"
        >
          Load Word of Faith Preset
        </button>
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
            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground focus:border-primary focus:outline-none"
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
            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground focus:border-primary focus:outline-none"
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
            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground focus:border-primary focus:outline-none"
          >
            <option value="full_session">Full Year (Term 1 + 2 + 3 + Grand Total)</option>
            <option value="term_1">First Term Only</option>
            <option value="term_2">Second Term Only</option>
            <option value="term_3">Third Term Only</option>
          </select>
        </div>
      </div>

      {/* Per-Pupil Fee & Split Formula */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-border bg-muted/20 p-3">
        <div>
          <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
            Amount Paid / Pupil
          </label>
          <input
            type="number"
            min={0}
            value={cfg.grossPerPupil}
            onChange={(e) => setCfg((p) => ({ ...p, grossPerPupil: e.target.value }))}
            className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm font-black text-foreground tabular-nums"
          />
        </div>
        <div>
          <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">
            Less School Facilities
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
            Balance / Pupil
          </span>
          <div className="rounded-lg border border-border bg-muted/50 px-2.5 py-1.5 text-sm font-black text-foreground tabular-nums">
            {fmtNaira(calc.balPerPupil, currency)}
          </div>
        </div>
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

      {/* Termly Pupil Counts */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {([
          { key: 't1' as const, num: '1' as const, label: '1st Term Pupils', col: calc.t1 },
          { key: 't2' as const, num: '2' as const, label: '2nd Term Pupils', col: calc.t2 },
          { key: 't3' as const, num: '3' as const, label: '3rd Term Pupils', col: calc.t3 },
        ]).map((t) => {
          const dimmed = cfg.scopeMode === 'single_term' && cfg.activeTerm !== t.num;
          return (
            <div key={t.key} className={`rounded-xl border border-border bg-background p-3 space-y-2 ${dimmed ? 'opacity-45' : ''}`}>
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-black uppercase tracking-wider text-foreground">{t.label}</label>
                {schoolId && (
                  <button
                    type="button"
                    disabled={pullingCount}
                    onClick={() => void pullActivePupilCount(t.num)}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-card hover:bg-muted px-2 py-0.5 text-[10px] font-bold text-foreground transition-colors disabled:opacity-40"
                    title="Auto-pull enrolled pupil count for this term"
                  >
                    <ArrowPathIcon className={`h-3 w-3 ${pullingCount ? 'animate-spin' : ''}`} />
                    Pull
                  </button>
                )}
              </div>
              <input
                type="number"
                min={0}
                placeholder="e.g. 12"
                value={cfg.pupils[t.key]}
                onChange={(e) => setCfg((p) => ({ ...p, pupils: { ...p.pupils, [t.key]: e.target.value } }))}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-base font-black text-foreground tabular-nums focus:border-primary focus:outline-none"
              />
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

      {/* Document 2: 35% School / Others Share Breakdown Table */}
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
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider border ${
                Math.abs(calc.recipientPctTotal - 100) < 0.01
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

      {/* Signatories */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div>
          <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">Prepared By</label>
          <input
            type="text"
            value={cfg.preparedBy}
            onChange={(e) => setCfg((p) => ({ ...p, preparedBy: e.target.value }))}
            placeholder="Prepared by name"
            className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground"
          />
        </div>
        <div>
          <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">Audited By</label>
          <input
            type="text"
            value={cfg.auditedBy}
            onChange={(e) => setCfg((p) => ({ ...p, auditedBy: e.target.value }))}
            placeholder="Audited by name"
            className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground"
          />
        </div>
        <div>
          <label className="block text-[10px] font-black uppercase tracking-wider text-muted-foreground mb-1">Approved By</label>
          <input
            type="text"
            value={cfg.approvedBy}
            onChange={(e) => setCfg((p) => ({ ...p, approvedBy: e.target.value }))}
            placeholder="Approved by name"
            className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground"
          />
        </div>
      </div>

      {/* Action Buttons: Consolidated 2 Documents */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
        <button
          type="button"
          onClick={() => openPrint('both')}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-primary dark:text-primary-foreground px-4 py-2 text-xs font-black text-white shadow-sm transition-colors"
        >
          <PrinterIcon className="h-4 w-4" />
          <span>Print Both (2-Doc Pack)</span>
        </button>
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
              {([
                { id: 'both' as const, label: 'Both Pages (2-Doc)' },
                { id: 'account' as const, label: `Doc 1 · Account (${calc.rPct}%)` },
                { id: 'admin' as const, label: `Doc 2 · ${calc.sPct}% School/Others` },
              ]).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCanvasTab(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-colors ${
                    canvasTab === tab.id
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
            className="w-full bg-white"
            style={{ height: '620px', border: 'none' }}
          />
        </div>
      )}
    </div>
  );
}
