import { groupBillingRowsByClass, normalizeCollectionClass } from './class-grouping';
import { formatPaymentDateShort, type ManualSheetEntry, type StatementTermBucket } from './statement-html';
import type { XlsxSheetSpec } from '@/lib/finance/export-xlsx';
import type { PdfTableSection } from './office-export';
import { schoolWithSection } from './statement-html';

/** The learner list as Excel, Word, PDF or a WhatsApp message. All four are made from the same rows. */
export interface ListExport {
  schoolName: string;
  lists: StatementTermBucket[];
  /** Section or class shown, when the list is not whole. */
  part: string;
  currency: string;
  preparedBy: string;
  logoSrc?: string;
  split: { show: boolean; rillcodPct: number };
}

const money = (x: ListExport, n: number) => `${x.currency === 'USD' ? '$' : '₦'}${Math.round(n).toLocaleString('en-NG')}`;
const cls = (r: ManualSheetEntry) => normalizeCollectionClass(r.class_label) || r.class_label || '—';
const receipted = (rows: ManualSheetEntry[]) => rows.filter((r) => r.receipt_no.trim()).length;
const day = (r: ManualSheetEntry) => (r.payment_date ? formatPaymentDateShort(r.payment_date) : '');
const all = (x: ListExport) => x.lists.flatMap((l) => l.rows);
const total = (x: ListExport) => x.lists.reduce((n, l) => n + l.totalAmount, 0);
const parts = (x: ListExport, amount: number) => {
  const rillcod = Math.round((amount * x.split.rillcodPct) / 100);
  return { rillcod, school: Math.max(0, amount - rillcod), pct: x.split.rillcodPct, rest: Math.round((100 - x.split.rillcodPct) * 100) / 100 };
};

export function listWorkbook(x: ListExport): XlsxSheetSpec[] {
  const cur = x.currency === 'USD' ? '$' : '₦';
  const sheets: XlsxSheetSpec[] = x.lists.map((l) => ({
    name: l.label.replace(/[\\/?*[\]:]/g, '-').slice(0, 31),
    title: `${schoolWithSection(x.schoolName, x.part)}, ${l.label}`,
    subtitle: [x.part, `${l.rows.length} learners`, `${receipted(l.rows)} with receipts`].filter(Boolean).join(' · '),
    headers: ['#', 'Learner', 'Class', `Amount (${cur})`, 'Receipt No.', 'Date paid'],
    rows: l.rows.map((r, i) => [i + 1, r.full_name, cls(r), Number(r.amount) || 0, r.receipt_no || '', day(r)]),
    totalsRow: ['', `TOTAL (${l.rows.length})`, '', l.totalAmount, '', ''],
    columnWidths: [6, 30, 14, 16, 18, 16],
  }));
  const groups = groupBillingRowsByClass(all(x), {
    getClass: (r) => r.class_label,
    getName: (r) => r.full_name,
    getAmount: (r) => Number(r.amount) || 0,
    hasReceipt: (r) => Boolean(r.receipt_no.trim()),
    groupByParentGrade: true,
  });
  if (groups.length > 1 || x.split.show) {
    const s = parts(x, total(x));
    const more = (amount: number) => (x.split.show ? [parts(x, amount).school, parts(x, amount).rillcod] : []);
    sheets.push({
      name: 'By class',
      title: `${schoolWithSection(x.schoolName, x.part)}, by class`,
      headers: ['Class', 'Learners', `Total (${cur})`, ...(x.split.show ? [`School ${s.rest}% (${cur})`, `Rillcod ${s.pct}% (${cur})`] : [])],
      rows: groups.map((g) => [g.classLabel, g.studentCount, g.totalAmount, ...more(g.totalAmount)]),
      totalsRow: ['TOTAL', all(x).length, total(x), ...more(total(x))],
      columnWidths: [20, 14, 18, 18, 18],
    });
  }
  return sheets;
}

/** One continuous table, each term under its own heading with its own total. */
export function listPages(x: ListExport): PdfTableSection[] {
  const rows = all(x);
  const sum = total(x);
  const s = parts(x, sum);
  const several = x.lists.length > 1;
  const body: Array<Array<string | number>> = x.lists.flatMap((l) => [
    ...(several ? [[l.label.toUpperCase(), '', '', '', '', '']] : []),
    ...l.rows.map((r, i) => [i + 1, r.full_name, cls(r), money(x, r.amount), r.receipt_no || '—', day(r) || '—']),
    ...(several ? [['', `Total, ${l.label}`, `${l.rows.length} learners`, money(x, l.totalAmount), '', '']] : []),
  ]);
  body.push(['', 'GRAND TOTAL', `${rows.length} learners`, money(x, sum), `${receipted(rows)} with receipts`, '']);
  if (x.split.show && sum > 0) {
    body.push(['', `School (${s.rest}%)`, '', money(x, s.school), '', ''], ['', `Rillcod (${s.pct}%)`, '', money(x, s.rillcod), '', '']);
  }
  return [{
    title: `${schoolWithSection(x.schoolName, x.part).toUpperCase()}: LEARNER LIST`,
    subtitle: [x.lists.map((l) => l.label).join(', '), x.part].filter(Boolean).join(' · '),
    leftLogoUrl: x.logoSrc || undefined,
    summaryItems: [
      { label: 'Learners', value: String(rows.length) },
      { label: 'With receipts', value: `${receipted(rows)} of ${rows.length}` },
      { label: 'Total', value: money(x, sum) },
    ],
    head: ['#', 'Learner', 'Class', 'Amount', 'Receipt No.', 'Date paid'],
    body,
    signatories: [{ role: 'Prepared by', name: x.preparedBy }, { role: 'School bursar or principal', name: '' }],
  }];
}

export function listMessage(x: ListExport): string {
  const s = parts(x, total(x));
  return [
    `RILLCOD TECHNOLOGIES: learner list${x.part ? ` (${x.part})` : ''}`,
    x.schoolName,
    `${all(x).length} learners, ${money(x, total(x))}`,
    ...(x.split.show ? [`School (${s.rest}%): ${money(x, s.school)}, Rillcod (${s.pct}%): ${money(x, s.rillcod)}`] : []),
    ...x.lists.flatMap((l) => ['', `*${l.label}* (${l.rows.length}, ${money(x, l.totalAmount)})`, ...l.rows.map((r, i) => `${i + 1}. ${r.full_name}, ${cls(r)}, ${money(x, r.amount)}${r.receipt_no ? `, receipt ${r.receipt_no}` : ''}`)]),
  ].join('\n');
}
