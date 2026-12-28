import { brandContact } from '@/config/brand';
import {
  buildClassSummaryTableHtml,
  classifyBillingSection,
  collectionGradeRank,
  compareReceiptNumbers,
  groupBillingRowsByClass,
  normalizeCollectionClass,
} from '@/lib/billing/class-grouping';

/**
 * The printable school billing statement (SBS), built from saved payment rows.
 * Shared by the SBS register and the statement + settlement set, so both always
 * print the same document.
 */

export interface SheetBankAccount {
  id?: string;
  label?: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  payment_note?: string | null;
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
  /** Photo of the paper receipt, kept with the payment */
  photo?: string;
  /** Paid with the school fees, so there is no receipt */
  via?: 'school' | 'online';
}

export type StatementSort = 'class_name' | 'section_class' | 'name_asc' | 'date_desc' | 'date_asc' | 'amount_desc' | 'receipt_asc';
export type StatementSection = 'all' | 'primary' | 'junior_secondary' | 'senior_secondary' | 'secondary';
export type StatementTerm = '1' | '2' | '3';

export interface StatementTermBucket {
  key: string;
  year: string;
  term: StatementTerm;
  label: string;
  rows: ManualSheetEntry[];
  totalAmount: number;
}

export interface StatementInput {
  schoolName: string;
  academicYear: string;
  termNumber: string;
  termLabel: string;
  currency: string;
  preparedBy: string;
  logoSrc: string;
  bankAccounts: SheetBankAccount[];
  /** Every row of the current term, and the rows left after the on-screen filters. */
  entries: ManualSheetEntry[];
  visibleEntries: ManualSheetEntry[];
  /** Several terms on one statement. */
  allTermsMode: boolean;
  selectedTermBuckets: StatementTermBucket[];
  sectionScope: StatementSection;
  activeClassFilter: string;
  docRole: 'billing_statement' | 'collection_schedule';
  docRefInput: string;
  sheetNote: string;
  unitPrice: string;
  classInput: string;
  resolveFeeForClass: (cls: string) => number;
  showSplit: boolean;
  rillcodPct: string;
  pdfDisplayMode: 'detailed' | 'executive' | 'compact';
  sortBy: StatementSort;
  groupByClass: boolean;
  segregateByTerm: boolean;
  segregateByYear: boolean;
  segregateBySection: boolean;
  groupOrder: 'term_section' | 'section_term';
  splitTermsByPage: boolean;
  summaryPlacement: 'embedded' | 'separate_page' | 'summary_only' | 'none';
  effectiveShowBottomSummary: boolean;
  blankRowCount: number;
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatPaymentDateShort(iso?: string | null): string {
  if (!iso) return '—';
  const raw = iso.trim();
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00` : raw);
  if (Number.isNaN(d.getTime())) return raw;
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

/** One section's paper carries it in the school's name: Hilltop Group of Schools (Primary Section). */
export function schoolWithSection(schoolName: string, section: string): string {
  const [word, tag] = /^primary/i.test(section) ? ['primary', 'Primary Section']
    : /^(jss|junior)/i.test(section) ? ['junior', 'Junior Secondary Section']
      : /^(sss|senior)/i.test(section) ? ['senior', 'Senior Secondary Section']
        : /^secondary/i.test(section) ? ['secondary', 'Secondary Section'] : ['', ''];
  // A school whose own name already says it is left as it is.
  return !schoolName || !word || schoolName.toLowerCase().includes(word) ? schoolName : `${schoolName} (${tag})`;
}

export function statementSectionLabel(scope: StatementSection): string {
  switch (scope) {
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
}

export function sortStatementRows(rows: ManualSheetEntry[], mode: StatementSort): ManualSheetEntry[] {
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
}

export function buildStatementHtml(
  input: StatementInput,
  mode: 'filled' | 'blank',
  forceAllClasses: boolean,
  autoPrint: boolean,
  overrideDisplay?: StatementInput['pdfDisplayMode'],
  overrideSort?: StatementSort,
) {
  const {
    pdfDisplayMode,
    sortBy,
    allTermsMode,
    selectedTermBuckets,
    entries,
    visibleEntries,
    activeClassFilter,
    schoolName,
    academicYear,
    sectionScope,
    docRole,
    docRefInput,
    termNumber,
    resolveFeeForClass,
    classInput,
    unitPrice,
    rillcodPct,
    groupByClass,
    segregateBySection,
    blankRowCount,
    splitTermsByPage,
    segregateByTerm,
    groupOrder,
    segregateByYear,
    termLabel,
    summaryPlacement,
    showSplit,
    bankAccounts,
    logoSrc,
    effectiveShowBottomSummary,
    sheetNote,
    currency,
    preparedBy,
  } = input;
  const sectionScopeLabel = statementSectionLabel(sectionScope);
  const fmtMoney = (n: number) => `${currency === 'USD' ? '$' : '₦'}${n.toLocaleString('en-NG')}`;
  const activeDisplay = mode === 'blank' ? 'detailed' : (overrideDisplay ?? pdfDisplayMode);
  const activeSort = overrideSort ?? sortBy;
  const isCombinedMaster = mode === 'filled' && allTermsMode && selectedTermBuckets.length > 0;
  const combinedBuckets = isCombinedMaster
    ? selectedTermBuckets.map((b) => ({ ...b, rows: sortStatementRows(b.rows, activeSort) }))
    : [];
  const rawScope = isCombinedMaster
    ? combinedBuckets.flatMap((b) => b.rows)
    : (forceAllClasses ? entries : visibleEntries);
  const printScope = isCombinedMaster ? rawScope : sortStatementRows(rawScope, activeSort);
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

  // With one term, a total row would only repeat the line above it.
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
          ` : `<div style="font-size:10.5px;font-weight:900;text-transform:uppercase;letter-spacing:.5px;color:#0f172a;margin-bottom:5px">${secMatrixRows.length > 1 ? 'Term-by-Term ' : ''}Section Summary (Primary · JNR · SNR)</div>`}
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
                    ${yRows.length > 1 ? `<tr style="background:#f8fafc;font-weight:900;border-top:1.25px solid #475569">
                      <td style="font-weight:900;color:#0f172a">${yr}/${yrNum + 1} Session Subtotal</td>
                      ${hasPri ? `<td style="text-align:center">${fmtCell(yPriC, yPriA)}</td>` : ''}
                      ${hasJss ? `<td style="text-align:center">${fmtCell(yJssC, yJssA)}</td>` : ''}
                      ${hasSss ? `<td style="text-align:center">${fmtCell(ySssC, ySssA)}</td>` : ''}
                      <td style="text-align:right;font-weight:900;color:#0f172a">${yTotC} · ${fmtMoney(yTotA)}</td>
                    </tr>` : ''}
                  `;
        }).join('');
      })()}
            </tbody>
            ${secMatrixRows.length > 1 ? `<tfoot>
              <tr style="background:#f1f5f9;font-weight:900;border-top:2px solid #0f172a">
                <td style="text-transform:uppercase">CONSOLIDATED TOTAL</td>
                ${hasPri ? `<td style="text-align:center">${fmtCell(mPriC, mPriA)}</td>` : ''}
                ${hasJss ? `<td style="text-align:center">${fmtCell(mJssC, mJssA)}</td>` : ''}
                ${hasSss ? `<td style="text-align:center">${fmtCell(mSssC, mSssA)}</td>` : ''}
                <td style="text-align:right;font-size:12.5px">${printScope.length} · ${fmtMoney(printTotalAmt)}</td>
              </tr>
            </tfoot>` : ''}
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
        ? 'School Account Statement'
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
.totals-bar{overflow:visible !important;break-inside:avoid;break-after:avoid;page-break-after:avoid}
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
tfoot td{padding:${isShortSinglePage ? '7.5px 9px' : isCompact ? '3.5px 5px' : '4.5px 7px'};vertical-align:middle}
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
<div><strong>School:</strong> ${escapeHtml(schoolWithSection(schoolName, sectionScope) || '____________________________')}</div>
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
}
