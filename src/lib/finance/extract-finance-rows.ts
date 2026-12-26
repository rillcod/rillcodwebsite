import { classifyBillingSection, normalizeCollectionClass } from '@/lib/billing/class-grouping';
import { plainCell } from './table-text';
import {
  isOnlyClass,
  normalizePaymentDate,
  parsePaymentUpload,
  readSessionFromText,
  readTermFromText,
} from './parse-payment-upload';

export type ExtractedSection = 'primary' | 'junior_secondary' | 'senior_secondary';
export type ExtractedTerm = '1' | '2' | '3';

/** Something the person should look at before saving. */
export type FinanceRowFlag = 'fee_guessed' | 'date_other_term';

export interface ExtractedFinanceRow {
  student_name: string;
  class_label: string;
  section: ExtractedSection;
  term_number: ExtractedTerm;
  academic_year: string;
  amount: number;
  receipt_no: string;
  payment_date: string;
  source_file: string;
  flags?: FinanceRowFlag[];
}

export interface ExtractContext {
  fileName: string;
  defaultYear: string;
  defaultTerm: ExtractedTerm;
  forcedTerm: ExtractedTerm | null;
  defaultRate: number;
}

/** Nigerian school year: Sep to Dec = 1st term, Jan to Apr = 2nd, May to Aug = 3rd. */
export function termOfDate(iso: string): { term: ExtractedTerm; year: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  return {
    term: month >= 9 ? '1' : month <= 4 ? '2' : '3',
    year: String(month <= 8 ? year - 1 : year),
  };
}

/** A payment can come a little early or late, so only a date well away from its term is worth a look. */
function isFarFromTerm(iso: string, term: ExtractedTerm, year: string): boolean {
  const d = termOfDate(iso);
  if (!d) return false;
  const position = (t: ExtractedTerm, y: string) => Number(y) * 3 + Number(t);
  return Math.abs(position(d.term, d.year) - position(term, year)) >= 2;
}

/** Decide where a row belongs: what the user chose, then what is written, then the date, then the defaults. */
function placeRow(
  written: { term?: ExtractedTerm | null; year?: string | null },
  date: string,
  ctx: ExtractContext,
): { term_number: ExtractedTerm; academic_year: string } {
  const byDate = termOfDate(date);
  return {
    term_number: ctx.forcedTerm ?? written.term ?? readTermFromText(ctx.fileName) ?? byDate?.term ?? ctx.defaultTerm,
    academic_year: written.year ?? readSessionFromText(ctx.fileName) ?? byDate?.year ?? ctx.defaultYear,
  };
}

function finish(rows: ExtractedFinanceRow[], ctx: ExtractContext): ExtractedFinanceRow[] {
  // Usual fee of this document, used only for rows that show a payment but not its amount.
  const seen = new Map<number, number>();
  for (const r of rows) if (r.amount > 0) seen.set(r.amount, (seen.get(r.amount) ?? 0) + 1);
  const usualFee = [...seen.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ctx.defaultRate;

  return rows.map((r) => {
    const flags: FinanceRowFlag[] = [];
    let amount = r.amount;
    if (amount <= 0 && usualFee > 0 && (r.receipt_no || r.payment_date)) {
      amount = usualFee;
      flags.push('fee_guessed');
    }
    if (r.payment_date && isFarFromTerm(r.payment_date, r.term_number, r.academic_year)) flags.push('date_other_term');
    return { ...r, amount, ...(flags.length > 0 ? { flags } : {}) };
  });
}

export function rowsFromText(
  text: string,
  ctx: ExtractContext,
): { rows: ExtractedFinanceRow[]; unread: string[] } {
  const parsed = parsePaymentUpload(text);
  // Asked for one term, a list with a column for each term gives only that column.
  const wanted = parsed.rows.filter((r) => !ctx.forcedTerm || !r.own_term_column || r.term_hint === ctx.forcedTerm);
  const rows = wanted.map((r): ExtractedFinanceRow => {
    const class_label = normalizeCollectionClass(r.class_name);
    return {
      student_name: r.student_name,
      class_label,
      section: classifyBillingSection(class_label),
      ...placeRow({ term: r.term_hint, year: r.session_hint }, r.payment_date, ctx),
      amount: r.amount,
      receipt_no: r.receipt_no,
      payment_date: r.payment_date,
      source_file: ctx.fileName,
    };
  });
  return { rows: finish(rows, ctx), unread: parsed.unread };
}

/** Reads the AI's answer even when it was cut off half way: every complete row is kept. */
export function parseAiRows(raw: string): { items: Array<Record<string, unknown>>; cutShort: boolean } {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/i);
  const body = (fenced ? fenced[1] : trimmed).trim();
  try {
    const parsed = JSON.parse(body);
    const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.rows) ? parsed.rows : [];
    return { items: items.filter((x: unknown) => x && typeof x === 'object'), cutShort: false };
  } catch {
    const items: Array<Record<string, unknown>> = [];
    for (const m of body.matchAll(/\{[^{}]*\}/g)) {
      try {
        items.push(JSON.parse(m[0]));
      } catch { /* a damaged row */ }
    }
    return { items, cutShort: true };
  }
}

export function rowsFromAi(raw: string, ctx: ExtractContext): { rows: ExtractedFinanceRow[]; cutShort: boolean } {
  const { items, cutShort } = parseAiRows(raw);
  const rows: ExtractedFinanceRow[] = [];
  const said = (value: unknown) => plainCell(String(value ?? '')).replace(/\s+/g, ' ').trim();
  for (const r of items) {
    const student_name = said(r.student_name || r.name);
    // A class or a phone number in the name's place is not a learner
    if (student_name.length < 2 || !/\p{L}{2}/u.test(student_name) || isOnlyClass(student_name) || /^(?:(?:sub\s*|grand\s+)?total|s\/n|name|students?(?:\s+name)?)\b/i.test(student_name)) continue;

    const class_label = normalizeCollectionClass(said(r.class_label || r.class_name));
    const payment_date = normalizePaymentDate(said(r.payment_date || r.date), ctx.defaultYear, true);
    const amountText = said(r.amount);
    let receipt_no = said(r.receipt_no || r.receipt);
    let amount = Number(amountText.replace(/[^0-9.]/g, '')) || 0;
    // A receipt or teller number put in the amount place by mistake
    if (amount > 0 && (/^0\d/.test(amountText) || (!receipt_no && amount % 50 !== 0))) {
      if (!receipt_no) receipt_no = amountText;
      amount = 0;
    }
    const termText = String(r.term_number || '').trim();
    const yearText = String(r.academic_year || '').trim();
    const section = String(r.section || '');
    rows.push({
      student_name,
      class_label,
      // The class decides the section; the AI's own word only counts when there is no class
      section: class_label
        ? classifyBillingSection(class_label)
        : section === 'junior_secondary' || section === 'senior_secondary' ? section : 'primary',
      ...placeRow({
        term: termText === '1' || termText === '2' || termText === '3' ? termText : null,
        year: readSessionFromText(yearText) ?? (/^20\d{2}$/.test(yearText) ? yearText : null),
      }, payment_date, ctx),
      amount,
      receipt_no,
      payment_date,
      source_file: ctx.fileName,
    });
  }
  return { rows: finish(rows, ctx), cutShort };
}

/** Same words in any order, without initials or punctuation. */
export function nameTokenKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1)
    .sort()
    .join(' ');
}

/** Adds rows the first reading missed, without repeating a payment it already has. */
export function addMissingRows(base: ExtractedFinanceRow[], extra: ExtractedFinanceRow[]): ExtractedFinanceRow[] {
  const key = (r: ExtractedFinanceRow) => `${nameTokenKey(r.student_name)}|${r.receipt_no.toLowerCase()}`;
  const have = new Set(base.map(key));
  return [...base, ...extra.filter((r) => !have.has(key(r)) && Boolean(have.add(key(r))))];
}

/** Splits long text on line ends, repeating the title lines so each piece still says which term it is. */
export function splitForAi(text: string, size = 6000, maxPieces = 12): string[] {
  if (text.length <= size) return [text];
  const lines = text.split('\n');
  const title = lines.slice(0, 6).join('\n').slice(0, 600);
  const pieces: string[] = [];
  let current = '';
  for (const line of lines) {
    if (current && current.length + line.length + 1 > size) {
      pieces.push(current);
      current = title;
    }
    current = current ? `${current}\n${line}` : line;
  }
  if (current) pieces.push(current);
  return pieces.slice(0, maxPieces);
}
