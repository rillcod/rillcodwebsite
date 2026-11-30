'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { brandContact } from '@/config/brand';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  ClipboardIcon,
  DocumentTextIcon,
  PlusIcon,
  PrinterIcon,
  TrashIcon,
  XMarkIcon,
} from '@/lib/icons';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';

const QUICK_CLASSES = [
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
  on_system: boolean;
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
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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
}: ManualCollectionSheetPanelProps) {
  const [systemStudents, setSystemStudents] = useState<SystemStudent[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);

  // Sheet entries (persisted per school + year + term)
  const [entries, setEntries] = useState<ManualSheetEntry[]>([]);
  const [docRefInput, setDocRefInput] = useState('');
  const [sheetNote, setSheetNote] = useState('');
  const [blankRowCount, setBlankRowCount] = useState<number>(25);

  // Smart Pricing Per Student + Revenue Share Split (Rillcod % vs School %)
  const [unitPrice, setUnitPrice] = useState(defaultRate || '');
  const [showSplit, setShowSplit] = useState(true);
  const [rillcodPct, setRillcodPct] = useState('70');

  // Phone-first quick-add inputs
  const [nameInput, setNameInput] = useState('');
  const [matchedStudentId, setMatchedStudentId] = useState<string | null>(null);
  const [classInput, setClassInput] = useState('');
  const [amountInput, setAmountInput] = useState(defaultRate || '');
  const [receiptInput, setReceiptInput] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);

  // Bulk paste drawer
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState('');

  const nameRef = useRef<HTMLInputElement | null>(null);
  const storageKey = schoolId
    ? `rillcod_manual_collection_sheet_${schoolId}_${academicYear}_T${termNumber}`
    : '';
  const pricingStorageKey = schoolId ? `rillcod_manual_sheet_pricing_${schoolId}` : '';

  // Sync default fee rate when user hasn't typed a custom price yet
  useEffect(() => {
    if (defaultRate && !unitPrice) {
      setUnitPrice(defaultRate);
      setAmountInput(defaultRate);
    }
  }, [defaultRate, unitPrice]);

  // Restore saved per-school pricing & Rillcod % split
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
      }
    } catch { /* ignore */ }
  }, [pricingStorageKey]);

  const savePricingPrefs = (nextPrice: string, nextPct: string, nextShow: boolean) => {
    if (!pricingStorageKey || typeof window === 'undefined') return;
    try {
      localStorage.setItem(pricingStorageKey, JSON.stringify({
        unitPrice: nextPrice,
        rillcodPct: nextPct,
        showSplit: nextShow,
      }));
    } catch { /* ignore */ }
  };

  const applyUnitPriceToAll = () => {
    const rateNum = Math.max(0, parseFloat(unitPrice.replace(/,/g, '')) || 0);
    if (rateNum <= 0) {
      toast.error('Enter a valid price per student first.');
      return;
    }
    setAmountInput(String(rateNum));
    if (entries.length > 0) {
      persistEntries(entries.map((e) => ({ ...e, amount: rateNum })));
      toast.success(`Applied ${fmtMoney(rateNum)} to all ${entries.length} students.`);
    }
  };

  // Load saved sheet entries for this school + term
  useEffect(() => {
    if (!storageKey || typeof window === 'undefined') {
      setEntries([]);
      return;
    }
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        setEntries(Array.isArray(parsed) ? parsed : []);
      } else {
        setEntries([]);
      }
    } catch {
      setEntries([]);
    }
  }, [storageKey]);

  const persistEntries = useCallback(
    (next: ManualSheetEntry[]) => {
      setEntries(next);
      if (storageKey && typeof window !== 'undefined') {
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
        } catch { /* ignore quota errors */ }
      }
    },
    [storageKey],
  );

  const [termReportCount, setTermReportCount] = useState(0);
  const [inactiveAlumniCount, setInactiveAlumniCount] = useState(0);

  // Load ALL students ever linked to this school (active, old-session report holders, inactive alumni, registration-only)
  const loadSchoolDirectory = useCallback(async () => {
    if (!schoolId) {
      setSystemStudents([]);
      setTermReportCount(0);
      setInactiveAlumniCount(0);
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
      const res = await fetch(`/api/billing/docs/data?${qs.toString()}`, {
        cache: 'no-store',
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.data) {
        setSystemStudents((json.data.students ?? []) as SystemStudent[]);
        setTermReportCount(Number(json.data.termReportCount ?? 0));
        setInactiveAlumniCount(Number(json.data.inactiveCount ?? 0));
        // Auto-apply school's agreed Rillcod % share if user hasn't saved a custom split yet
        const agreedRate = json.data.billingRate?.rate;
        if (typeof agreedRate === 'number' && agreedRate > 0 && typeof window !== 'undefined') {
          const savedRaw = pricingStorageKey ? localStorage.getItem(pricingStorageKey) : null;
          if (!savedRaw) {
            setRillcodPct(String(agreedRate));
          }
        }
      }
    } catch {
      /* offline-tolerant: manual entry still works */
    } finally {
      setLoadingStudents(false);
    }
  }, [schoolId, academicYear, termNumber, pricingStorageKey]);

  useEffect(() => {
    void loadSchoolDirectory();
  }, [loadSchoolDirectory]);

  // 1-tap intelligent import from old term / school directory
  const importFromDirectory = (mode: 'term_reports' | 'all_school') => {
    const pool = mode === 'term_reports'
      ? systemStudents.filter((s) => s.has_term_report)
      : systemStudents;
    if (pool.length === 0) {
      toast.info('No matching students found to import.');
      return;
    }
    const existingNames = new Set(entries.map((e) => e.full_name.trim().toLowerCase()));
    const existingIds = new Set(entries.map((e) => e.student_id).filter(Boolean) as string[]);
    const defaultAmt = Math.max(0, parseFloat((unitPrice || amountInput).replace(/,/g, '')) || parseFloat(defaultRate) || 0);

    const additions: ManualSheetEntry[] = [];
    for (const s of pool) {
      const canonicalId = s.portal_user_id || s.id;
      if (existingIds.has(canonicalId) || existingNames.has(s.full_name.trim().toLowerCase())) continue;
      const idt = resolveReportClassIdentity({
        studentGrade: s.historical_grade || s.grade,
        sectionClass: s.historical_section || s.section_class,
      });
      additions.push({
        uid: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${additions.length}`,
        student_id: s.portal_user_id ?? s.id,
        full_name: s.full_name,
        class_label: idt.classLabel || idt.rawSection || '—',
        amount: s.existing_amount && s.existing_amount > 0 ? s.existing_amount : defaultAmt,
        receipt_no: s.existing_receipt_no || '',
        on_system: true,
      });
    }
    if (additions.length === 0) {
      toast.info('All matching students are already on your sheet.');
      return;
    }
    persistEntries([...entries, ...additions]);
    toast.success(`Imported ${additions.length} student${additions.length === 1 ? '' : 's'} with ${mode === 'term_reports' ? `${termLabel} historical classes` : 'school records'}.`);
  };

  // Smart live autocomplete matches (excluding already-added system IDs)
  const addedStudentIds = useMemo(
    () => new Set(entries.map((e) => e.student_id).filter(Boolean) as string[]),
    [entries],
  );

  const suggestions = useMemo(() => {
    const q = nameInput.trim().toLowerCase();
    if (q.length < 2) return [];
    return systemStudents
      .filter((s) => {
        if (addedStudentIds.has(s.id) || (s.portal_user_id && addedStudentIds.has(s.portal_user_id))) return false;
        return (
          s.full_name.toLowerCase().includes(q) ||
          (s.historical_grade || '').toLowerCase().includes(q) ||
          (s.grade || '').toLowerCase().includes(q) ||
          (s.section_class || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 6);
  }, [nameInput, systemStudents, addedStudentIds]);

  const selectSuggestion = (s: SystemStudent) => {
    const identity = resolveReportClassIdentity({
      studentGrade: s.historical_grade || s.grade,
      sectionClass: s.historical_section || s.section_class,
    });
    setNameInput(s.full_name);
    setMatchedStudentId(s.portal_user_id || s.id);
    if (identity.classLabel || identity.rawSection) {
      setClassInput(identity.classLabel || identity.rawSection || '');
    }
    if (s.existing_receipt_no && !receiptInput) {
      setReceiptInput(s.existing_receipt_no);
    }
    if (s.existing_amount && s.existing_amount > 0 && !unitPrice) {
      setAmountInput(String(s.existing_amount));
    }
    setShowSuggestions(false);
  };

  const handleAddEntry = () => {
    const cleanName = nameInput.trim();
    if (!cleanName) {
      toast.error('Enter the student name first.');
      nameRef.current?.focus();
      return;
    }
    // Auto-match exact name if teacher typed it without tapping dropdown
    let resolvedId = matchedStudentId;
    let resolvedClass = classInput.trim();
    if (!resolvedId) {
      const exact = systemStudents.find(
        (s) => s.full_name.trim().toLowerCase() === cleanName.toLowerCase(),
      );
      if (exact) {
        resolvedId = exact.id;
        if (!resolvedClass) {
          const idt = resolveReportClassIdentity({
            studentGrade: exact.grade,
            sectionClass: exact.section_class,
          });
          resolvedClass = idt.classLabel || idt.rawSection || '';
        }
      }
    }

    const parsedAmt = Math.max(
      0,
      parseFloat((amountInput || unitPrice).replace(/,/g, '')) || 0,
    );
    const nextEntry: ManualSheetEntry = {
      uid: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      student_id: resolvedId,
      full_name: cleanName,
      class_label: resolvedClass || '—',
      amount: parsedAmt,
      receipt_no: receiptInput.trim(),
      on_system: Boolean(resolvedId),
    };
    persistEntries([...entries, nextEntry]);
    // Keep classInput + amountInput sticky for rapid phone entry!
    setNameInput('');
    setMatchedStudentId(null);
    setReceiptInput('');
    if (unitPrice) setAmountInput(unitPrice);
    setShowSuggestions(false);
    nameRef.current?.focus();
  };

  const updateEntry = (uid: string, patch: Partial<ManualSheetEntry>) => {
    persistEntries(entries.map((e) => (e.uid === uid ? { ...e, ...patch } : e)));
  };

  const removeEntry = (uid: string) => {
    persistEntries(entries.filter((e) => e.uid !== uid));
  };

  const handleBulkPaste = () => {
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      toast.error('Paste at least one student line first.');
      return;
    }
    const fallbackAmt = Math.max(0, parseFloat((unitPrice || amountInput).replace(/,/g, '')) || parseFloat(defaultRate) || 0);
    const created: ManualSheetEntry[] = [];

    for (const line of lines) {
      // Support: "Name, Class, Amount, ReceiptNo" (comma, tab, or pipe separated)
      const parts = line.split(/[\t|,]+/).map((p) => p.trim()).filter(Boolean);
      const rawName = (parts[0] || '').replace(/^\d+[\.\)\-]\s*/, '').trim();
      if (!rawName) continue;

      let rawClass = parts[1] || '';
      let rawAmount = fallbackAmt;
      let rawReceipt = '';

      if (parts.length === 2) {
        // Could be "Name, ReceiptNo" or "Name, Class"
        if (/^\d+(?:[.,]\d+)?$/.test(parts[1].replace(/,/g, ''))) {
          rawAmount = parseFloat(parts[1].replace(/,/g, '')) || fallbackAmt;
          rawClass = classInput.trim();
        }
      } else if (parts.length === 3) {
        const p2Num = parseFloat(parts[2].replace(/[,₦$]/g, ''));
        if (!Number.isNaN(p2Num) && /^\d/.test(parts[2].replace(/[₦$]/g, ''))) {
          rawAmount = p2Num;
        } else {
          rawReceipt = parts[2];
        }
      } else if (parts.length >= 4) {
        const p2Num = parseFloat(parts[2].replace(/[,₦$]/g, ''));
        if (!Number.isNaN(p2Num)) rawAmount = p2Num;
        rawReceipt = parts[3];
      }

      const sysHit = systemStudents.find(
        (s) => s.full_name.trim().toLowerCase() === rawName.toLowerCase(),
      );
      const sysClass = sysHit
        ? resolveReportClassIdentity({ studentGrade: sysHit.grade, sectionClass: sysHit.section_class }).classLabel || ''
        : '';

      created.push({
        uid: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${created.length}`,
        student_id: sysHit?.id ?? null,
        full_name: sysHit?.full_name ?? rawName,
        class_label: rawClass || sysClass || classInput.trim() || '—',
        amount: rawAmount,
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
    setShowPaste(false);
    toast.success(`Added ${created.length} student${created.length === 1 ? '' : 's'} to collection sheet.`);
  };

  const totals = useMemo(() => {
    const totalAmount = entries.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const onSystem = entries.filter((e) => e.on_system).length;
    const offSystem = entries.length - onSystem;
    const withReceipt = entries.filter((e) => e.receipt_no.trim()).length;
    const rPct = Math.min(100, Math.max(0, parseFloat(rillcodPct) || 0));
    const sPct = Math.max(0, Math.round((100 - rPct) * 100) / 100);
    const rillcodAmount = Math.round((totalAmount * rPct) / 100);
    const schoolAmount = Math.max(0, totalAmount - rillcodAmount);
    return { totalAmount, onSystem, offSystem, withReceipt, rPct, sPct, rillcodAmount, schoolAmount };
  }, [entries, rillcodPct]);

  const fmtMoney = (n: number) =>
    `${currency === 'USD' ? '$' : '₦'}${n.toLocaleString('en-NG')}`;

  const printSheet = (mode: 'filled' | 'blank') => {
    if (mode === 'filled' && entries.length === 0) {
      toast.error('Add at least one student first, or click "Print Blank Form".');
      return;
    }
    const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
    const docRef = docRefInput.trim() || `CS-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const rateNum = parseFloat(amountInput.replace(/,/g, '')) || parseFloat(defaultRate) || 0;

    const bankHtml = bankAccounts.length > 0
      ? `<div class="bank-box keep">
          <div class="bank-title">Remittance / Payment Account Details</div>
          <div class="bank-grid">
            ${bankAccounts.slice(0, 2).map((a) => `
              <div class="bank-item">
                <div class="bank-name">${escapeHtml(a.label || a.bank_name)}</div>
                <div class="bank-acct">${escapeHtml(a.account_number)}</div>
                <div class="bank-meta">${escapeHtml(a.account_name)} · ${escapeHtml(a.bank_name)}</div>
              </div>
            `).join('')}
          </div>
        </div>`
      : '';

    const rowsHtml = mode === 'filled'
      ? entries.map((e, i) => `
          <tr>
            <td style="text-align:center;color:#64748b;font-weight:700">${i + 1}</td>
            <td style="font-weight:800;color:#0f172a">${escapeHtml(e.full_name)}</td>
            <td style="text-align:center;font-weight:700">${escapeHtml(e.class_label || '—')}</td>
            <td style="text-align:right;font-weight:800">${e.amount > 0 ? fmtMoney(e.amount) : '—'}</td>
            <td style="text-align:center;font-family:monospace;font-weight:800">${e.receipt_no ? escapeHtml(e.receipt_no) : '<span style="display:inline-block;width:85%;border-bottom:1px solid #94a3b8;height:12px">&nbsp;</span>'}</td>
            <td style="text-align:center;font-size:9.5px;font-weight:800;color:${e.on_system ? '#059669' : '#b45309'}">${e.on_system ? 'On System' : 'Manual / Resolve'}</td>
          </tr>
        `).join('')
      : Array.from({ length: blankRowCount }).map((_, i) => `
          <tr>
            <td style="text-align:center;color:#64748b;font-weight:700;height:28px">${i + 1}</td>
            <td style="height:28px">&nbsp;</td>
            <td style="height:28px">&nbsp;</td>
            <td style="height:28px">&nbsp;</td>
            <td style="height:28px">&nbsp;</td>
            <td style="height:28px">&nbsp;</td>
          </tr>
        `).join('');

    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<title>${mode === 'blank' ? 'Blank' : 'Filled'} Fee Collection Sheet — ${escapeHtml(schoolName || 'Partner School')}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Segoe UI',Arial,sans-serif;background:#fff;color:#0f172a;padding:14px 16px;font-size:11px;line-height:1.35;-webkit-print-color-adjust:exact;print-color-adjust:exact}
@page{size:A4 portrait;margin:10mm 11mm}
@media print{body{padding:0}.no-print{display:none!important}.keep{break-inside:avoid;page-break-inside:avoid}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}}
.header{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;border-bottom:4px solid #0f766e;padding-bottom:10px;margin-bottom:10px}
.logo-block{display:flex;align-items:center;gap:12px}
.logo{width:56px;height:56px;object-fit:contain}
.org-name{font-size:17px;font-weight:900;color:#0f766e;letter-spacing:-0.3px}
.org-sub{font-size:8.5px;color:#64748b;font-weight:600;margin-top:1px}
.org-contact{font-size:8px;color:#0f766e;font-weight:700;margin-top:2px}
.doc-badge{text-align:right;flex-shrink:0}
.doc-type{font-size:8.5px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:.7px}
.doc-ref{font-size:16px;font-weight:900;color:#0f766e;font-family:monospace;margin-top:2px}
.title-band{text-align:center;margin-bottom:10px;padding:7px 10px;background:#f0fdfa;border:1px solid #0f766e33;border-radius:6px}
.title-band h1{font-size:13.5px;font-weight:900;text-transform:uppercase;letter-spacing:.4px;color:#115e59}
.meta{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}
.meta-item{flex:1;min-width:110px;padding:6px 10px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;text-align:center}
.meta-lbl{font-size:7.5px;font-weight:800;color:#0f766e;text-transform:uppercase;letter-spacing:.5px}
.meta-val{font-size:11.5px;font-weight:900;color:#0f172a;margin-top:2px}
table{width:100%;border-collapse:collapse;margin-bottom:10px}
thead tr{background:#0f766e;color:#fff}
thead th{padding:7px 8px;text-align:left;font-size:8.5px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;border:1px solid #0f766e}
tbody td{padding:6px 8px;border:1px solid #cbd5e1;vertical-align:middle}
tbody tr:nth-child(even){background:#f8fafc}
.summary{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}
.sum-box{flex:1;min-width:120px;padding:8px 10px;border-radius:6px;border:1px solid #cbd5e1;background:#f8fafc;text-align:center}
.sum-box.total{border-color:#0f766e;background:#f0fdfa}
.sum-lbl{font-size:7.5px;font-weight:800;color:#64748b;text-transform:uppercase}
.sum-val{font-size:15px;font-weight:900;color:#0f172a;margin-top:2px}
.sum-box.total .sum-val{color:#0f766e}
.bank-box{padding:10px 12px;border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc;margin-bottom:10px}
.bank-title{font-size:8px;font-weight:900;color:#0f766e;text-transform:uppercase;letter-spacing:.6px;margin-bottom:6px}
.bank-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.bank-name{font-size:8.5px;font-weight:800;color:#475569;text-transform:uppercase}
.bank-acct{font-size:13px;font-weight:900;font-family:monospace;color:#0f172a;margin:2px 0}
.bank-meta{font-size:9px;color:#475569}
.note-box{padding:8px 10px;border-radius:6px;background:#fffbeb;border:1px solid #fcd34d;font-size:10px;color:#92400e;margin-bottom:10px}
.footer{margin-top:12px;border-top:1px solid #cbd5e1;padding-top:10px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:14px}
.sig-box{text-align:center}
.sig-line{border-bottom:1px solid #334155;height:28px;margin-bottom:4px}
.sig-lbl{font-size:7.5px;color:#475569;text-transform:uppercase;font-weight:700}
.foot-meta{text-align:center;margin-top:10px;font-size:8px;color:#94a3b8}
</style></head><body>
<div class="header keep">
  <div class="logo-block">
    <img src="${logoSrc}" class="logo" onerror="this.style.display='none'" />
    <div>
      <div class="org-name">${brandContact.legalName}</div>
      <div class="org-sub">${brandContact.tagline.replace(/&/g, '&amp;')}</div>
      <div class="org-contact">${brandContact.web} · ${brandContact.email} · ${brandContact.phone}</div>
    </div>
  </div>
  <div class="doc-badge">
    <div class="doc-type">${mode === 'blank' ? 'Blank Collection Form' : 'Fee Collection Sheet'}</div>
    <div class="doc-ref">${escapeHtml(docRef)}</div>
    <div style="font-size:9px;color:#64748b;margin-top:3px"><b>Date:</b> ${today}</div>
  </div>
</div>

<div class="title-band keep">
  <h1>${mode === 'blank' ? 'School Fee Collection &amp; Receipt Register (Blank Sheet)' : 'School Fee Collection &amp; Payment Schedule'}</h1>
</div>

<div class="meta keep">
  <div class="meta-item"><div class="meta-lbl">Partner School</div><div class="meta-val">${escapeHtml(schoolName || '________________________')}</div></div>
  <div class="meta-item"><div class="meta-lbl">Term / Session</div><div class="meta-val">${escapeHtml(termLabel)}</div></div>
  ${rateNum > 0 ? `<div class="meta-item"><div class="meta-lbl">Fee Per Student</div><div class="meta-val">${fmtMoney(rateNum)}</div></div>` : ''}
  <div class="meta-item"><div class="meta-lbl">${mode === 'blank' ? 'Rows' : 'Students Listed'}</div><div class="meta-val">${mode === 'blank' ? blankRowCount : entries.length}</div></div>
</div>

<table>
  <thead>
    <tr>
      <th style="width:5%;text-align:center">#</th>
      <th style="width:34%">Student Full Name</th>
      <th style="width:15%;text-align:center">Class / Section</th>
      <th style="width:15%;text-align:right">Amount (${currency === 'USD' ? '$' : '₦'})</th>
      <th style="width:17%;text-align:center">Receipt No.</th>
      <th style="width:14%;text-align:center">${mode === 'blank' ? 'Date / Sign' : 'Record'}</th>
    </tr>
  </thead>
  <tbody>${rowsHtml}</tbody>
</table>

${mode === 'filled' ? `
<div class="summary keep">
  <div class="sum-box"><div class="sum-lbl">Total Students</div><div class="sum-val">${entries.length}</div></div>
  <div class="sum-box"><div class="sum-lbl">On System / Manual</div><div class="sum-val">${totals.onSystem} / ${totals.offSystem}</div></div>
  <div class="sum-box"><div class="sum-lbl">Receipts Entered</div><div class="sum-val">${totals.withReceipt}</div></div>
  <div class="sum-box total"><div class="sum-lbl">Gross Total</div><div class="sum-val">${fmtMoney(totals.totalAmount)}</div></div>
</div>
${showSplit ? `
<div class="keep" style="margin-bottom:10px;border:1.5px solid #0f766e;border-radius:8px;overflow:hidden">
  <div style="background:#0f766e;color:#fff;padding:6px 12px;font-size:8.5px;font-weight:900;text-transform:uppercase;letter-spacing:.6px">
    Revenue Share &amp; Settlement Breakdown (${totals.rPct}% Rillcod · ${totals.sPct}% School)
  </div>
  <div style="display:grid;grid-template-columns:1fr 1fr 1fr;background:#f0fdfa">
    <div style="padding:10px 12px;border-right:1px solid #cbd5e1;text-align:center">
      <div style="font-size:7.5px;font-weight:800;color:#475569;text-transform:uppercase">Gross Collection</div>
      <div style="font-size:15px;font-weight:900;color:#0f172a;margin-top:2px">${fmtMoney(totals.totalAmount)}</div>
      <div style="font-size:8px;color:#64748b">${entries.length} student${entries.length === 1 ? '' : 's'}</div>
    </div>
    <div style="padding:10px 12px;border-right:1px solid #cbd5e1;text-align:center">
      <div style="font-size:7.5px;font-weight:800;color:#475569;text-transform:uppercase">School Share (${totals.sPct}%)</div>
      <div style="font-size:15px;font-weight:900;color:#334155;margin-top:2px">${fmtMoney(totals.schoolAmount)}</div>
      <div style="font-size:8px;color:#64748b">Retained by school</div>
    </div>
    <div style="padding:10px 12px;background:#ccfbf1;text-align:center">
      <div style="font-size:7.5px;font-weight:900;color:#0f766e;text-transform:uppercase">Net Due to Rillcod (${totals.rPct}%)</div>
      <div style="font-size:17px;font-weight:900;color:#115e59;margin-top:2px">${fmtMoney(totals.rillcodAmount)}</div>
      <div style="font-size:8px;font-weight:700;color:#0f766e">Amount to remit</div>
    </div>
  </div>
</div>
` : ''}
` : `
<div class="summary keep">
  <div class="sum-box"><div class="sum-lbl">Total Students</div><div class="sum-val" style="color:#94a3b8">_______</div></div>
  <div class="sum-box"><div class="sum-lbl">Gross Total (${currency === 'USD' ? '$' : '₦'})</div><div class="sum-val" style="color:#94a3b8">____________</div></div>
  ${showSplit ? `<div class="sum-box"><div class="sum-lbl">School (${totals.sPct}%)</div><div class="sum-val" style="color:#94a3b8">__________</div></div>` : ''}
  <div class="sum-box total"><div class="sum-lbl">${showSplit ? `Rillcod Due (${totals.rPct}%)` : `Total Collected (${currency === 'USD' ? '$' : '₦'})`}</div><div class="sum-val" style="color:#94a3b8">____________</div></div>
</div>
`}

${sheetNote.trim() ? `<div class="note-box keep"><b>Note:</b> ${escapeHtml(sheetNote.trim())}</div>` : ''}
${bankHtml}

<div class="footer keep">
  <div class="sig-box"><div class="sig-line"></div><div class="sig-lbl">Prepared By (${escapeHtml(preparedBy)})</div></div>
  <div class="sig-box"><div class="sig-line"></div><div class="sig-lbl">School Bursar / Principal &amp; Stamp</div></div>
  <div class="sig-box"><div class="sig-line"></div><div class="sig-lbl">Date &amp; Verification</div></div>
</div>
<div class="foot-meta">${brandContact.legalName} · Ref: ${escapeHtml(docRef)} · ${brandContact.address}</div>
<script>window.onload = () => { setTimeout(() => window.print(), 450); }</script>
</body></html>`;

    const w = window.open('', '_blank', 'width=960,height=820');
    if (!w) {
      toast.error('Pop-up blocked — allow pop-ups to print.');
      return;
    }
    w.document.write(html);
    w.document.close();
  };

  const handleCopySummary = () => {
    if (entries.length === 0) {
      toast.error('Add students to the sheet first.');
      return;
    }
    const text = [
      `RILLCOD TECHNOLOGIES — Fee Collection Sheet`,
      `School: ${schoolName || 'Partner School'}`,
      `Term: ${termLabel}`,
      `Students: ${entries.length} (${totals.onSystem} on system, ${totals.offSystem} manual)`,
      `Gross Total: ${fmtMoney(totals.totalAmount)}`,
      showSplit ? `School Share (${totals.sPct}%): ${fmtMoney(totals.schoolAmount)}` : null,
      showSplit ? `Net Due to Rillcod (${totals.rPct}%): ${fmtMoney(totals.rillcodAmount)}` : null,
      '',
      ...entries.map((e, i) => `${i + 1}. ${e.full_name} (${e.class_label}) — ${fmtMoney(e.amount)}${e.receipt_no ? ` · Rcpt: ${e.receipt_no}` : ''}`),
    ].filter((l) => l !== null).join('\n');
    navigator.clipboard.writeText(text);
    toast.success('Collection sheet summary copied for WhatsApp.');
  };

  const handleExportCsv = () => {
    if (entries.length === 0) {
      toast.error('No rows to export.');
      return;
    }
    const headers = ['#', 'Student Full Name', 'Class / Section', 'Amount', 'Receipt No.', 'System Status'];
    const csvRows = entries.map((e, i) => [
      i + 1,
      `"${e.full_name.replace(/"/g, '""')}"`,
      `"${e.class_label.replace(/"/g, '""')}"`,
      e.amount,
      `"${e.receipt_no.replace(/"/g, '""')}"`,
      e.on_system ? 'On System' : 'Manual / Off-System',
    ].join(','));
    const blob = new Blob([[headers.join(','), ...csvRows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `collection-sheet-${(schoolName || 'school').toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Smart Pricing Per Student + Revenue Share Split Bar */}
      <div className="rounded-2xl border border-teal-500/25 bg-card p-4 space-y-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-black uppercase tracking-wider text-teal-800 dark:text-teal-300">
              Smart Pricing &amp; Revenue Split
            </p>
            <p className="text-[11px] text-muted-foreground">
              Set the fee per student once — every new student auto-fills it, and Rillcod / School percentages total automatically.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5 text-[11px] font-bold text-foreground">
            <input
              type="checkbox"
              aria-label="Show Rillcod and School revenue share split"
              checked={showSplit}
              onChange={(e) => {
                setShowSplit(e.target.checked);
                savePricingPrefs(unitPrice, rillcodPct, e.target.checked);
              }}
              className="h-3.5 w-3.5 accent-teal-600"
            />
            <span>Show Rillcod / School % Split</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
              Default Fee Per Student ({currency === 'USD' ? '$' : '₦'})
            </label>
            <div className="flex gap-1.5">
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
                placeholder="e.g. 15000"
                className="flex-1 min-w-0 min-h-10 px-3 py-2 rounded-xl border border-border bg-background text-sm font-black text-foreground focus:outline-none focus:border-teal-600"
              />
              {entries.length > 0 && unitPrice && (
                <button
                  type="button"
                  onClick={applyUnitPriceToAll}
                  className="shrink-0 px-2.5 py-2 rounded-xl bg-teal-500/15 border border-teal-500/30 text-[10px] font-black uppercase tracking-wider text-teal-800 dark:text-teal-300 hover:bg-teal-500/25"
                >
                  Apply All
                </button>
              )}
            </div>
          </div>

          {showSplit && (
            <>
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                  Rillcod Share (%)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    aria-label="Rillcod share percentage"
                    inputMode="numeric"
                    min={0}
                    max={100}
                    value={rillcodPct}
                    onChange={(e) => {
                      setRillcodPct(e.target.value);
                      savePricingPrefs(unitPrice, e.target.value, showSplit);
                    }}
                    className="w-20 min-h-10 px-3 py-2 rounded-xl border border-border bg-background text-sm font-black text-teal-800 dark:text-teal-300 text-center focus:outline-none focus:border-teal-600"
                  />
                  <div className="flex gap-1">
                    {['60', '70', '80', '100'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setRillcodPct(preset);
                          savePricingPrefs(unitPrice, preset, showSplit);
                        }}
                        className={`px-2 py-1.5 rounded-lg text-[10px] font-black border ${
                          rillcodPct === preset
                            ? 'bg-teal-700 text-white border-teal-700'
                            : 'bg-background text-muted-foreground border-border hover:text-foreground'
                        }`}
                      >
                        {preset}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-muted/20 px-3 py-2 flex items-center justify-between text-xs">
                <div>
                  <span className="block text-[9px] font-black uppercase tracking-wider text-muted-foreground">School Share</span>
                  <span className="font-black text-foreground">{totals.sPct}% ({fmtMoney(totals.schoolAmount)})</span>
                </div>
                <div className="text-right">
                  <span className="block text-[9px] font-black uppercase tracking-wider text-teal-700 dark:text-teal-400">Net to Rillcod</span>
                  <span className="font-black text-teal-800 dark:text-teal-300">{totals.rPct}% ({fmtMoney(totals.rillcodAmount)})</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Phone-First Quick Entry Studio */}
      <div className="rounded-2xl border-2 border-teal-500/30 bg-teal-500/[0.03] p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-black uppercase tracking-wider text-teal-800 dark:text-teal-300">
              Quick Entry · Phone-First Collection Sheet
            </p>
            <p className="text-[11px] text-muted-foreground">
              Type any student name — picks from system if found, or adds off-system / ex-students freely for {termLabel}.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {loadingStudents && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-muted-foreground">
                <ArrowPathIcon className="w-3 h-3 animate-spin" /> Syncing roster…
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowPaste((v) => !v)}
              className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-bold text-foreground"
            >
              {showPaste ? 'Close Bulk Paste' : 'Bulk Paste'}
            </button>
          </div>
        </div>

        {/* Bulk Paste Box */}
        {showPaste && (
          <div className="rounded-xl border border-border bg-card p-3 space-y-2">
            <p className="text-[11px] text-muted-foreground">
              Paste one student per line: <code className="font-mono text-foreground">Name, Class, Amount, Receipt No</code>
            </p>
            <textarea
              rows={4}
              aria-label="Paste students and receipt numbers"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={'Adaeze Okafor, JSS 2, 15000, WOF-041\nChidi Eze, Basic 5, 15000, WOF-042'}
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono text-foreground focus:outline-none focus:border-teal-600"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleBulkPaste}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-black"
              >
                Add Pasted Students
              </button>
            </div>
          </div>
        )}

        {/* Old-Session & School Directory Intelligence Bar */}
        {schoolId && systemStudents.length > 0 && (
          <div className="rounded-xl border border-violet-500/25 bg-violet-500/[0.06] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] text-foreground">
              <span className="font-black text-violet-800 dark:text-violet-300">Smart Directory: </span>
              <span>
                {systemStudents.length} total record{systemStudents.length === 1 ? '' : 's'} found
                {termReportCount > 0 ? ` · ${termReportCount} with ${termLabel} reports` : ''}
                {inactiveAlumniCount > 0 ? ` · ${inactiveAlumniCount} left/inactive` : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {termReportCount > 0 && (
                <button
                  type="button"
                  onClick={() => importFromDirectory('term_reports')}
                  className="px-2.5 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-[10px] font-black uppercase tracking-wider transition-colors"
                >
                  Load {termReportCount} from {termLabel}
                </button>
              )}
              <button
                type="button"
                onClick={() => importFromDirectory('all_school')}
                className="px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-[10px] font-black uppercase tracking-wider transition-colors"
              >
                Load All ({systemStudents.length})
              </button>
            </div>
          </div>
        )}

        {/* Smart Student Name + Autocomplete */}
        <div className="relative">
          <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
            Student Name *
            {matchedStudentId ? (
              <span className="ml-2 text-emerald-700 dark:text-emerald-400">✓ Matched on System</span>
            ) : nameInput.trim().length >= 2 ? (
              <span className="ml-2 text-amber-700 dark:text-amber-400">Manual / Off-System Entry</span>
            ) : null}
          </label>
          <input
            ref={nameRef}
            type="text"
            aria-label="Student name"
            value={nameInput}
            onFocus={() => setShowSuggestions(true)}
            onChange={(e) => {
              setNameInput(e.target.value);
              setMatchedStudentId(null);
              setShowSuggestions(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddEntry();
              }
            }}
            placeholder="Start typing student name (matches active, old-term, & ex-students)…"
            className="w-full min-h-12 px-3.5 py-2.5 bg-card border border-border rounded-xl text-sm font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-teal-600"
          />
          {showSuggestions && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-xl border border-border bg-card shadow-xl overflow-hidden divide-y divide-border">
              {suggestions.map((s) => {
                const idt = resolveReportClassIdentity({
                  studentGrade: s.historical_grade || s.grade,
                  sectionClass: s.historical_section || s.section_class,
                });
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => selectSuggestion(s)}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-teal-500/10 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-foreground truncate">{s.full_name}</p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px]">
                        <span className="text-muted-foreground font-semibold">
                          {idt.combinedLabel || 'No class on file'}
                        </span>
                        {s.has_term_report && (
                          <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-800 dark:text-violet-300 font-black">
                            ✓ {termLabel} Report
                          </span>
                        )}
                        {s.is_active === false && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 font-black">
                            Left / Inactive
                          </span>
                        )}
                        {s.source === 'registration_only' && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-800 dark:text-sky-300 font-black">
                            Registered Only
                          </span>
                        )}
                        {s.existing_receipt_no && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-mono font-black">
                            Rcpt: {s.existing_receipt_no}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                      Select
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Class Chips + 3-Field Mobile Grid (Class, Amount, Receipt No) */}
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1">
            {QUICK_CLASSES.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setClassInput(g)}
                className={`px-2 py-1 rounded-lg text-[10px] font-black border transition-colors touch-manipulation ${
                  classInput === g
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-card text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                Class / Section
              </label>
              <input
                type="text"
                aria-label="Student class or section"
                value={classInput}
                onChange={(e) => setClassInput(e.target.value)}
                placeholder="e.g. JSS 2"
                className="w-full min-h-11 px-3 py-2 bg-card border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                Amount ({currency === 'USD' ? '$' : '₦'})
              </label>
              <input
                type="number"
                aria-label="Fee amount"
                inputMode="numeric"
                min={0}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="e.g. 15000"
                className="w-full min-h-11 px-3 py-2 bg-card border border-border rounded-xl text-sm font-bold text-foreground focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                Receipt Number (optional)
              </label>
              <input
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
                placeholder="e.g. WOF-041"
                className="w-full min-h-11 px-3 py-2 bg-card border border-border rounded-xl text-sm font-mono font-bold text-foreground focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleAddEntry}
          className="w-full min-h-12 flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs uppercase tracking-widest shadow-sm transition-colors touch-manipulation"
        >
          <PlusIcon className="w-4 h-4" />
          Add Student to Sheet
        </button>
      </div>

      {/* Live Totals Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-xl border border-border bg-card p-3 text-center">
          <p className="text-xl font-black text-foreground tabular-nums">{entries.length}</p>
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Students</p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 text-center">
          <p className="text-xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums">{totals.onSystem}</p>
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">On System</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-center">
          <p className="text-xl font-black text-amber-700 dark:text-amber-300 tabular-nums">{totals.offSystem}</p>
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Off-System</p>
        </div>
        <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-3 text-center">
          <p className="text-lg sm:text-xl font-black text-teal-800 dark:text-teal-300 tabular-nums">{fmtMoney(totals.totalAmount)}</p>
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Total Amount</p>
        </div>
      </div>

      {/* Added Students List (Editable Inline) */}
      {entries.length > 0 && (
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2.5 bg-muted/30 border-b border-border">
            <span className="text-xs font-black uppercase tracking-wider text-foreground">
              Sheet Entries ({entries.length})
            </span>
            <button
              type="button"
              onClick={() => {
                if (!confirm(`Clear all ${entries.length} entries from this sheet?`)) return;
                persistEntries([]);
                toast.success('Sheet cleared.');
              }}
              className="text-[10px] font-black uppercase tracking-wider text-rose-600 dark:text-rose-400 hover:underline"
            >
              Clear All
            </button>
          </div>
          <div className="divide-y divide-border max-h-96 overflow-y-auto">
            {entries.map((entry, idx) => (
              <div key={entry.uid} className="p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <div className="sm:col-span-5 flex items-center gap-2 min-w-0">
                  <span className="text-xs font-bold text-muted-foreground w-5 shrink-0">{idx + 1}.</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-foreground truncate">{entry.full_name}</p>
                    <span className={`inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-full border ${
                      entry.on_system
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                    }`}>
                      {entry.on_system ? <><CheckCircleIcon className="w-2.5 h-2.5" /> On System</> : 'Off-System · Resolve Later'}
                    </span>
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <input
                    type="text"
                    value={entry.class_label}
                    onChange={(e) => updateEntry(entry.uid, { class_label: e.target.value })}
                    aria-label="Class"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-semibold text-foreground"
                  />
                </div>
                <div className="sm:col-span-2">
                  <input
                    type="number"
                    min={0}
                    value={entry.amount || ''}
                    onChange={(e) => updateEntry(entry.uid, { amount: parseFloat(e.target.value) || 0 })}
                    aria-label="Amount"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-bold text-foreground"
                  />
                </div>
                <div className="sm:col-span-2">
                  <input
                    type="text"
                    value={entry.receipt_no}
                    onChange={(e) => updateEntry(entry.uid, { receipt_no: e.target.value })}
                    placeholder="Receipt No."
                    aria-label="Receipt Number"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background font-mono text-xs font-bold text-foreground"
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => removeEntry(entry.uid)}
                    aria-label={`Remove ${entry.full_name}`}
                    className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                  >
                    <TrashIcon className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Optional Ref, Note & Blank Form Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-border bg-card p-3.5">
        <div>
          <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
            Document Ref No. (optional)
          </label>
          <input
            type="text"
            aria-label="Document reference number"
            value={docRefInput}
            onChange={(e) => setDocRefInput(e.target.value)}
            placeholder="Auto-generated if blank"
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-mono text-foreground"
          />
        </div>
        <div>
          <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
            Note on Printed Sheet (optional)
          </label>
          <input
            type="text"
            aria-label="Note on printed collection sheet"
            value={sheetNote}
            onChange={(e) => setSheetNote(e.target.value)}
            placeholder="e.g. Old-term arrears settlement"
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs text-foreground"
          />
        </div>
        <div>
          <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
            Blank Paper Rows
          </label>
          <select
            aria-label="Blank paper row count"
            value={blankRowCount}
            onChange={(e) => setBlankRowCount(Number(e.target.value))}
            className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-bold text-foreground"
          >
            <option value={15}>15 blank rows (1 page, spacious)</option>
            <option value={25}>25 blank rows (1 page, standard)</option>
            <option value={40}>40 blank rows (2 pages)</option>
          </select>
        </div>
      </div>

      {/* Print & Share Action Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => printSheet('filled')}
          disabled={entries.length === 0}
          className="inline-flex min-h-11 items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-40 text-white text-xs font-black uppercase tracking-wider shadow-sm transition-colors"
        >
          <PrinterIcon className="w-4 h-4" />
          Print Filled Sheet ({entries.length})
        </button>
        <button
          type="button"
          onClick={() => printSheet('blank')}
          className="inline-flex min-h-11 items-center gap-2 px-4 py-2.5 rounded-xl border border-teal-600/40 bg-teal-500/10 hover:bg-teal-500/20 text-teal-800 dark:text-teal-300 text-xs font-black uppercase tracking-wider transition-colors"
        >
          <DocumentTextIcon className="w-4 h-4" />
          Print Blank Paper Form ({blankRowCount} rows)
        </button>
        <button
          type="button"
          onClick={handleCopySummary}
          disabled={entries.length === 0}
          className="inline-flex min-h-11 items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-border bg-card hover:bg-muted disabled:opacity-40 text-xs font-bold text-foreground"
        >
          <ClipboardIcon className="w-4 h-4" /> Copy WhatsApp
        </button>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={entries.length === 0}
          className="inline-flex min-h-11 items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-border bg-card hover:bg-muted disabled:opacity-40 text-xs font-bold text-foreground"
        >
          Export CSV
        </button>
      </div>
    </div>
  );
}
