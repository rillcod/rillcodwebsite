import { inferGradeFromSection } from '@/lib/reports/class-identity';

/**
 * Canonical school class levels in Nigerian teaching order.
 * Keeps billing registers, payment sheets, and PDFs ordered Nursery → Basic/Primary → JSS → SS.
 */
export const CANONICAL_BILLING_GRADES = [
  'Creche',
  'KG 1', 'KG 2', 'KG 3',
  'Nursery 1', 'Nursery 2', 'Nursery 3',
  'Basic 1', 'Basic 2', 'Basic 3', 'Basic 4', 'Basic 5', 'Basic 6',
  'Primary 1', 'Primary 2', 'Primary 3', 'Primary 4', 'Primary 5', 'Primary 6',
  'JSS 1', 'JSS 2', 'JSS 3',
  'SS 1', 'SS 2', 'SS 3',
] as const;

const GRADE_RANK_MAP: Record<string, number> = {
  creche: 1,
  reception: 2,
  kg1: 10, kg2: 11, kg3: 12,
  nursery1: 20, nursery2: 21, nursery3: 22,
  basic1: 30, primary1: 30, grade1: 30, year1: 30,
  basic2: 31, primary2: 31, grade2: 31, year2: 31,
  basic3: 32, primary3: 32, grade3: 32, year3: 32,
  basic4: 33, primary4: 33, grade4: 33, year4: 33,
  basic5: 34, primary5: 34, grade5: 34, year5: 34,
  basic6: 35, primary6: 35, grade6: 35, year6: 35,
  jss1: 40, grade7: 40, year7: 40,
  jss2: 41, grade8: 41, year8: 41,
  jss3: 42, grade9: 42, year9: 42,
  ss1: 50, grade10: 50, year10: 50,
  ss2: 51, grade11: 51, year11: 51,
  ss3: 52, grade12: 52, year12: 52,
};

function compactGradeKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/^pry(\d+)/, 'primary$1')
    .replace(/^js(\d+)/, 'jss$1')
    .replace(/^sss(\d+)/, 'ss$1')
    .replace(/^kindergarten(\d+)/, 'kg$1')
    .replace(/^nur(\d+)/, 'nursery$1')
    .replace(/^bas(\d+)/, 'basic$1');
}

/**
 * Normalizes messy teacher/phone class input into a clean canonical class label.
 * Examples:
 * - "js2" -> "JSS 2"
 * - "jss 1a" -> "JSS 1A"
 * - "pry 4" -> "Primary 4"
 * - "basic5" -> "Basic 5"
 * - "sss 1" -> "SS 1"
 * - "nur 2" -> "Nursery 2"
 */
export function normalizeCollectionClass(raw: string | null | undefined): string {
  const trimmed = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed === '—' || trimmed === '-') return '';

  // Match canonical prefix + digit + optional arm letter (e.g. "jss2a", "basic 4b", "pry 3")
  const m = trimmed.match(
    /^(creche|reception|kg|kindergarten|nursery|nur|basic|bas|primary|pry|grade|year|jss|js|sss|ss)\s*(\d+)?\s*([a-z])?$/i,
  );
  if (m) {
    const rawPrefix = m[1].toLowerCase();
    const num = m[2] ?? '';
    const arm = m[3] ? m[3].toUpperCase() : '';
    let prefix: string;
    if (rawPrefix === 'creche') prefix = 'Creche';
    else if (rawPrefix === 'reception') prefix = 'Reception';
    else if (rawPrefix === 'kg' || rawPrefix === 'kindergarten') prefix = 'KG';
    else if (rawPrefix === 'nursery' || rawPrefix === 'nur') prefix = 'Nursery';
    else if (rawPrefix === 'basic' || rawPrefix === 'bas') prefix = 'Basic';
    else if (rawPrefix === 'primary' || rawPrefix === 'pry') prefix = 'Primary';
    else if (rawPrefix === 'grade') prefix = 'Grade';
    else if (rawPrefix === 'year') prefix = 'Year';
    else if (rawPrefix === 'jss' || rawPrefix === 'js') prefix = 'JSS';
    else prefix = 'SS';
    return num ? `${prefix} ${num}${arm}` : prefix;
  }

  return trimmed;
}

/**
 * Extracts the parent grade level from a class or arm label for grouping & filtering.
 * Examples: "JSS 2A" -> "JSS 2", "Basic 4 - Gold" -> "Basic 4", "Unassigned" -> "Unassigned".
 */
export function extractParentGrade(classLabel: string | null | undefined): string {
  const normalized = normalizeCollectionClass(classLabel);
  if (!normalized) return 'Unassigned';
  const strippedArm = normalized.replace(/^((?:KG|Nursery|Basic|Primary|Grade|Year|JSS|SS)\s+\d+)[A-Za-z]$/, '$1');
  if (strippedArm !== normalized) return strippedArm;
  const inferred = inferGradeFromSection(normalized);
  return inferred ? normalizeCollectionClass(inferred) : normalized;
}

/** Returns a numeric teaching-order rank for sorting classes cleanly. */
export function collectionGradeRank(classLabel: string | null | undefined): number {
  const parent = extractParentGrade(classLabel);
  if (!parent || parent === 'Unassigned') return 999;
  const key = compactGradeKey(parent);
  if (key in GRADE_RANK_MAP) return GRADE_RANK_MAP[key];
  // Check prefix match e.g. "jss2a"
  const prefixMatch = key.match(/^([a-z]+\d+)/);
  if (prefixMatch && prefixMatch[1] in GRADE_RANK_MAP) {
    return GRADE_RANK_MAP[prefixMatch[1]];
  }
  return 900;
}

/** True when a student's class/grade matches a selected grade filter (e.g. "JSS 2" matches "JSS 2A"). */
export function matchesClassFilter(
  classLabel: string | null | undefined,
  filterGrade: string | null | undefined,
): boolean {
  const f = normalizeCollectionClass(filterGrade);
  if (!f) return true;
  const c = normalizeCollectionClass(classLabel);
  if (!c) return false;
  const fk = compactGradeKey(extractParentGrade(f));
  const ck = compactGradeKey(extractParentGrade(c));
  return fk === ck || compactGradeKey(c) === compactGradeKey(f);
}

/**
 * Computes the next sequential receipt number from a previous receipt string.
 * Examples: "WOF-041" -> "WOF-042", "RCT/2026/009" -> "RCT/2026/010", "105" -> "106".
 * Returns empty string if no trailing digits exist.
 */
export function nextSequentialReceiptNo(current: string | null | undefined): string {
  const trimmed = String(current ?? '').trim();
  if (!trimmed) return '';
  const m = trimmed.match(/^(.*?)(\d+)$/);
  if (!m) return '';
  const [, prefix, digits] = m;
  const nextVal = String(Number(digits) + 1).padStart(digits.length, '0');
  return `${prefix}${nextVal}`;
}

export interface ClassBillingGroup<T> {
  /** Normalized class/grade heading (e.g. "Basic 4", "JSS 2", "Unassigned"). */
  classLabel: string;
  /** Teaching-order rank for deterministic ordering. */
  rank: number;
  /** Rows in this class sorted alphabetically by student name. */
  rows: T[];
  studentCount: number;
  paidCount: number;
  receiptCount: number;
  totalAmount: number;
  totalSessions: number;
}

export function groupBillingRowsByClass<T>(
  rows: T[],
  accessors: {
    getClass: (row: T) => string | null | undefined;
    getName: (row: T) => string;
    getAmount?: (row: T) => number;
    isPaid?: (row: T) => boolean;
    hasReceipt?: (row: T) => boolean;
    getSessions?: (row: T) => number;
    groupByParentGrade?: boolean;
  },
): ClassBillingGroup<T>[] {
  const map = new Map<string, ClassBillingGroup<T>>();

  for (const row of rows) {
    const raw = accessors.getClass(row);
    const label = accessors.groupByParentGrade
      ? extractParentGrade(raw)
      : (normalizeCollectionClass(raw) || 'Unassigned');

    let group = map.get(label);
    if (!group) {
      group = {
        classLabel: label,
        rank: collectionGradeRank(label),
        rows: [],
        studentCount: 0,
        paidCount: 0,
        receiptCount: 0,
        totalAmount: 0,
        totalSessions: 0,
      };
      map.set(label, group);
    }

    group.rows.push(row);
    group.studentCount += 1;
    if (accessors.isPaid?.(row)) group.paidCount += 1;
    if (accessors.hasReceipt?.(row)) group.receiptCount += 1;
    group.totalAmount += Number(accessors.getAmount?.(row) || 0);
    group.totalSessions += Number(accessors.getSessions?.(row) || 0);
  }

  const groups = Array.from(map.values()).sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.classLabel.localeCompare(b.classLabel);
  });

  for (const g of groups) {
    g.rows.sort((a, b) => accessors.getName(a).localeCompare(accessors.getName(b)));
  }

  return groups;
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Renders a crisp, print-ready Class-by-Class Summary Table for PDF outputs
 * (Payment Register, Billing Statement, Attendance Roster, and Manual Collection Sheet).
 */
export function buildClassSummaryTableHtml<T>(
  groups: ClassBillingGroup<T>[],
  opts: {
    accentHex: string;
    fmtMoney: (n: number) => string;
    mode: 'collection' | 'register' | 'attendance';
    showSplit?: boolean;
    rillcodPct?: number;
  },
): string {
  if (groups.length <= 1) return '';
  const accent = opts.accentHex.replace(/^#/, '');
  const rPct = Math.min(100, Math.max(0, Number(opts.rillcodPct ?? 100)));
  const sPct = Math.max(0, Math.round((100 - rPct) * 100) / 100);

  const totalStudents = groups.reduce((s, g) => s + g.studentCount, 0);
  const totalPaid = groups.reduce((s, g) => s + g.paidCount, 0);
  const totalReceipts = groups.reduce((s, g) => s + g.receiptCount, 0);
  const totalSessions = groups.reduce((s, g) => s + g.totalSessions, 0);
  const grandTotal = groups.reduce((s, g) => s + g.totalAmount, 0);
  const grandRillcod = Math.round((grandTotal * rPct) / 100);
  const grandSchool = Math.max(0, grandTotal - grandRillcod);

  const bodyRows = groups
    .map((g) => {
      const rAmt = Math.round((g.totalAmount * rPct) / 100);
      const sAmt = Math.max(0, g.totalAmount - rAmt);
      if (opts.mode === 'attendance') {
        return `<tr>
          <td style="font-weight:800;color:#0f172a">${escapeHtml(g.classLabel)}</td>
          <td style="text-align:center;font-weight:700">${g.studentCount}</td>
          <td style="text-align:center;font-weight:700">${g.totalSessions}</td>
          <td style="text-align:right;font-weight:800">${g.totalAmount > 0 ? opts.fmtMoney(g.totalAmount) : '—'}</td>
        </tr>`;
      }
      if (opts.mode === 'register') {
        return `<tr>
          <td style="font-weight:800;color:#0f172a">${escapeHtml(g.classLabel)}</td>
          <td style="text-align:center;font-weight:700">${g.studentCount}</td>
          <td style="text-align:center;font-weight:800;color:#059669">${g.paidCount}</td>
          <td style="text-align:center;font-weight:700;color:#d97706">${Math.max(0, g.studentCount - g.paidCount)}</td>
          <td style="text-align:right;font-weight:800">${opts.fmtMoney(g.totalAmount)}</td>
          ${opts.showSplit ? `<td style="text-align:right;font-weight:700;color:#475569">${opts.fmtMoney(sAmt)}</td><td style="text-align:right;font-weight:900;color:#${accent}">${opts.fmtMoney(rAmt)}</td>` : ''}
        </tr>`;
      }
      return `<tr>
        <td style="font-weight:800;color:#0f172a">${escapeHtml(g.classLabel)}</td>
        <td style="text-align:center;font-weight:700">${g.studentCount}</td>
        <td style="text-align:center;font-weight:700">${g.receiptCount}</td>
        <td style="text-align:right;font-weight:800">${opts.fmtMoney(g.totalAmount)}</td>
        ${opts.showSplit ? `<td style="text-align:right;font-weight:700;color:#475569">${opts.fmtMoney(sAmt)}</td><td style="text-align:right;font-weight:900;color:#${accent}">${opts.fmtMoney(rAmt)}</td>` : ''}
      </tr>`;
    })
    .join('');

  const headCols =
    opts.mode === 'attendance'
      ? `<th>Class / Grade</th><th style="text-align:center">Students</th><th style="text-align:center">Sessions</th><th style="text-align:right">Amount Due</th>`
      : opts.mode === 'register'
        ? `<th>Class / Grade</th><th style="text-align:center">Students</th><th style="text-align:center">Paid</th><th style="text-align:center">Pending</th><th style="text-align:right">Gross Total</th>${opts.showSplit ? `<th style="text-align:right">School (${sPct}%)</th><th style="text-align:right">Rillcod (${rPct}%)</th>` : ''}`
        : `<th>Class / Grade</th><th style="text-align:center">Students</th><th style="text-align:center">Receipts</th><th style="text-align:right">Gross Total</th>${opts.showSplit ? `<th style="text-align:right">School (${sPct}%)</th><th style="text-align:right">Rillcod (${rPct}%)</th>` : ''}`;

  const footCols =
    opts.mode === 'attendance'
      ? `<td style="font-weight:900">TOTAL (${groups.length} Classes)</td><td style="text-align:center;font-weight:900">${totalStudents}</td><td style="text-align:center;font-weight:900">${totalSessions}</td><td style="text-align:right;font-weight:900">${grandTotal > 0 ? opts.fmtMoney(grandTotal) : '—'}</td>`
      : opts.mode === 'register'
        ? `<td style="font-weight:900">TOTAL (${groups.length} Classes)</td><td style="text-align:center;font-weight:900">${totalStudents}</td><td style="text-align:center;font-weight:900;color:#059669">${totalPaid}</td><td style="text-align:center;font-weight:900;color:#d97706">${Math.max(0, totalStudents - totalPaid)}</td><td style="text-align:right;font-weight:900">${opts.fmtMoney(grandTotal)}</td>${opts.showSplit ? `<td style="text-align:right;font-weight:900">${opts.fmtMoney(grandSchool)}</td><td style="text-align:right;font-weight:900;color:#${accent}">${opts.fmtMoney(grandRillcod)}</td>` : ''}`
        : `<td style="font-weight:900">TOTAL (${groups.length} Classes)</td><td style="text-align:center;font-weight:900">${totalStudents}</td><td style="text-align:center;font-weight:900">${totalReceipts}</td><td style="text-align:right;font-weight:900">${opts.fmtMoney(grandTotal)}</td>${opts.showSplit ? `<td style="text-align:right;font-weight:900">${opts.fmtMoney(grandSchool)}</td><td style="text-align:right;font-weight:900;color:#${accent}">${opts.fmtMoney(grandRillcod)}</td>` : ''}`;

  return `<div class="class-summary-section" style="margin-top:10px;margin-bottom:8px;break-inside:auto;page-break-inside:auto">
  <div style="font-size:8.5px;font-weight:900;color:#${accent};text-transform:uppercase;letter-spacing:.6px;margin-bottom:5px;break-after:avoid;page-break-after:avoid">
    Class-by-Class Summary Breakdown (${groups.length} Classes)
  </div>
  <table style="width:100%;border-collapse:collapse;font-size:10px;margin-bottom:0;table-layout:auto">
    <thead>
      <tr style="background:#${accent};color:#fff">${headCols}</tr>
    </thead>
    <tbody>${bodyRows}</tbody>
    <tfoot style="display:table-row-group">
      <tr style="background:#f1f5f9;border-top:2px solid #${accent}">${footCols}</tr>
    </tfoot>
  </table>
</div>`;
}
