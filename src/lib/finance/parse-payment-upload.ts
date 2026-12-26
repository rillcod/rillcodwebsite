import { onePaymentALine, plainText, TERM_COLUMN } from './table-text';

export interface ParsedPaymentUploadRow {
  student_name: string;
  class_name: string;
  amount: number;
  receipt_no: string;
  payment_date: string;
  /** Term written on the row, or in the heading above it. */
  term_hint?: '1' | '2' | '3';
  /** First year of the session written on the row or in the heading above it, e.g. "2025" for 2025/2026. */
  session_hint?: string;
  /** The list has a column for each term and this payment came from that column. */
  own_term_column?: true;
}

export interface ParsedPaymentUpload {
  rows: ParsedPaymentUploadRow[];
  /** Lines that look like a learner's payment but could not be read. Never dropped silently. */
  unread: string[];
}

const CLASS_NUMBER = '(?:\\d+[a-z]?|(?:iii|ii|iv|vi|i|v)|one|two|three|four|five|six)';
const CLASS_REGEX = new RegExp(
  `\\b(?:(?:j\\.s\\.s\\.?|jss|js|s\\.s\\.s\\.?|sss|s\\.s\\.?|ss|basic|pry\\.?|primary|grade|pre[\\s-]?nursery|nursery|nur\\.?|kg|kindergarten|creche|reception|year)[\\s-]*${CLASS_NUMBER}\\b|creche\\b|reception\\b|pre[\\s-]?nursery\\b)`,
  'i',
);
/** A line that only names a class ("JSS 1", "Class: Basic 4") and so applies to the rows under it. */
const CLASS_HEADING_REGEX = new RegExp(
  `^(?:class\\s*[:\\-–]?\\s*)?(${CLASS_REGEX.source})\\s*(?:class|pupils?|students?|learners?|list|register)?\\s*[:\\-–]?$`,
  'i',
);
/** Only a class, with no learner's name. */
export const isOnlyClass = (text: string): boolean => CLASS_HEADING_REGEX.test(text.trim());
const TERM_WORD = '(?:1st|2nd|3rd|first|second|third)';
const TERM_REGEX = new RegExp(`\\b(${TERM_WORD})\\s+term\\b|\\bterm\\s*[:·-]?\\s*(1st|2nd|3rd|first|second|third|[123]|iii|ii|i)\\b`, 'gi');
const TERM_PAIR_REGEX = new RegExp(`\\b${TERM_WORD}\\s*(?:&|and|,|/|to|-|–)\\s*${TERM_WORD}\\s+terms?\\b`, 'i');
const NOT_A_NAME_REGEX = /\b(?:total|balance|amount|bank|account|fees?|share|sum|cash\s+at|school|remit\w*|net|gross|expected|outstanding|rate|term|session|date|receipts?|teller|entries|students?|pupils?|learners?|class(?:es)?|schedule|register|page|ltd|limited|technologies)\b/i;
const SUMMARY_ROW_REGEX = /^(?:total|grand\s*total|sub\s*total|subtotal|summary|prepared\s*by|verified\s*by|approved\s*by|bursar|principal|remittance|net\s*to|school\s*share|rillcod\s*share|page\s*\d+|word\s+of\s+faith|rillcod\s+technologies|www\.|organization:|currency|session\s*\/|fee\s+collection|master\s+student|school:|term:|sorted:|ref:)/i;
const CSS_OR_CODE_NOISE_REGEX = /[{}<>]|@(?:page|media|import|keyframes)|(?:font-family|font-size|font-weight|background(?:-color)?|border(?:-[a-z]+)?|padding(?:-[a-z]+)?|margin(?:-[a-z]+)?|display|text-align|line-height|box-sizing|border-collapse|flex-direction|justify-content|align-items|grid-template|color|width|height)\s*:|!important|\b\d+(?:\.\d+)?(?:px|mm|cm|pt|rem|em)\b/i;
const STOP_SECTION_REGEX = /^(?:class-by-class\s+summary|register\s+notes|remittance\s+account|summary\s+breakdown)/i;
const CLASS_BAND_REGEX = /^(?:(?:jss|js|sss|ss|basic|pry|primary|grade|nursery|nur|kg|kindergarten|creche|year)\s*\d+[a-z]?|unassigned)\s+\d+\s+students?\b/i;
const MONTH_WORD = '(?:jan|feb|mar|apr|may|jun|jul|aug|sept|sep|oct|nov|dec)[a-z]*\\.?';
const YEAR_PART = '(?:\\d{3,4}|\\d{2}(?![\\d,]))';
const DATE_SOURCE = [
  '\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}',
  '\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}',
  `\\d{1,2}(?:st|nd|rd|th)?[\\s-]+${MONTH_WORD},?[\\s-]+${YEAR_PART}`,
  `${MONTH_WORD}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{3,4}`,
].join('|');
const DATE_TOKEN_REGEX = new RegExp(`\\b(?:${DATE_SOURCE})\\b`, 'i');
const STANDALONE_DATE_LINE_REGEX = new RegExp(`^(?:${DATE_SOURCE})$`, 'i');

const MONTH_MAP: Record<string, string> = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

const TERM_NUMBER: Record<string, '1' | '2' | '3'> = {
  '1st': '1', first: '1', '1': '1', i: '1',
  '2nd': '2', second: '2', '2': '2', ii: '2',
  '3rd': '3', third: '3', '3': '3', iii: '3',
};

/** The one term a heading, sheet name or file name talks about; null when it names none or several. */
export function readTermFromText(raw: string): '1' | '2' | '3' | null {
  const text = String(raw || '').replace(/_/g, ' ');
  if (TERM_PAIR_REGEX.test(text)) return null;
  const found = new Set<'1' | '2' | '3'>();
  for (const m of text.matchAll(TERM_REGEX)) found.add(TERM_NUMBER[(m[1] || m[2]).toLowerCase()]);
  return found.size === 1 ? [...found][0] : null;
}

/** First year of a session written as 2025/2026, 2025-26 or a PDF-damaged "202 /2027". */
export function readSessionFromText(raw: string): string | null {
  const text = String(raw || '').replace(/_/g, ' ');
  for (const m of text.matchAll(/\b(20\d{2})\s*[/\-–]\s*((?:20)?\d{2})(?![\d/-])/g)) {
    if ((Number(m[1]) + 1) % 100 === Number(m[2].slice(-2))) return m[1];
  }
  const broken = text.match(/202\s*\/\s*(202\d)/);
  return broken ? String(Number(broken[1]) - 1) : null;
}

/** Year used for dates that lost theirs. In a session, January to July fall in its second year. */
function inferContextYear(lines: string[]): { year: string; isSession: boolean } {
  const headerText = lines.slice(0, 12).join(' ');
  const session = readSessionFromText(headerText);
  if (session) return { year: session, isSession: true };
  const anyYear = headerText.match(/\b(202\d)\b/);
  return { year: anyYear ? anyYear[1] : String(new Date().getFullYear()), isSession: false };
}

function isoDate(y: string, month: number, day: number): string {
  const yr = Number(y);
  if (!(yr >= 2015 && yr <= 2045) || month < 1 || month > 12 || day < 1) return '';
  if (day > new Date(Date.UTC(yr, month, 0)).getUTCDate()) return '';
  return `${yr}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Normalize common date formats (YYYY-MM-DD, DD/MM/YYYY, 5th Dec 2026, 5-Dec-26, or PDF-cut "23 Sept 202") to YYYY-MM-DD. */
export function normalizePaymentDate(raw: string, fallbackYear?: string, fallbackIsSession = false): string {
  const s = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*[,.]?\s+/i, '')
    .replace(/[T\s]\d{1,2}:\d{2}.*$/i, '')
    .replace(/(\d)(?:st|nd|rd|th)\b/gi, '$1')
    .trim();
  if (!s) return '';

  const lostYear = (month: number, cut: string) => {
    if (!fallbackYear) return `${cut}6`;
    return fallbackIsSession && month <= 7 ? String(Number(fallbackYear) + 1) : fallbackYear;
  };
  const fullYear = (yRaw: string, month: number) =>
    yRaw.length === 4 ? yRaw : yRaw.length === 2 ? `20${yRaw}` : lostYear(month, yRaw);

  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) return isoDate(iso[1], Number(iso[2]), Number(iso[3]));

  // DD/MM/YYYY is the Nigerian standard; only swap when the "month" cannot be one.
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmy) {
    let day = Number(dmy[1]);
    let month = Number(dmy[2]);
    if (month > 12 && day <= 12) [day, month] = [month, day];
    return isoDate(fullYear(dmy[3], month), month, day);
  }

  const named = (dRaw: string, mon: string, yRaw: string) => {
    const m = Number(MONTH_MAP[mon.toLowerCase()] || 0);
    // A PDF can lose the digits of a day; keep the month rather than losing the date.
    return m ? isoDate(fullYear(yRaw, m), m, Math.max(1, Math.min(31, Number(dRaw) || 1))) : '';
  };
  const dMonY = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{2,4})$/);
  if (dMonY) return named(dMonY[1], dMonY[2], dMonY[3]);
  const monDY = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{3,4})$/);
  if (monDY) return named(monDY[2], monDY[1], monDY[3]);
  return '';
}

/** A cell known to be a date: also understands Excel day numbers and dates with no year. */
function readDateCell(raw: string, ctx: { year: string; isSession: boolean }): string {
  const s = String(raw || '').trim();
  const direct = normalizePaymentDate(s, ctx.year, ctx.isSession);
  if (direct) return direct;
  if (/^\d{5}(?:\.\d+)?$/.test(s) && Number(s) >= 42000 && Number(s) < 53000) {
    return new Date(Math.round((Math.floor(Number(s)) - 25569) * 86_400_000)).toISOString().slice(0, 10);
  }
  const noYear = s.match(/^(\d{1,2})[-/.](\d{1,2})$/);
  if (noYear) return normalizePaymentDate(`${noYear[1]}/${noYear[2]}/202`, ctx.year, ctx.isSession);
  const noYearNamed = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})\.?$/);
  if (noYearNamed) return normalizePaymentDate(`${noYearNamed[1]} ${noYearNamed[2]} 202`, ctx.year, ctx.isSession);
  return '';
}

/** Parse money such as "₦15,000.00", "NGN 15000", "N15,000", "15k", "15,000/=" -> 15000. */
export function parseMoneyCell(raw: string): number | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}$/.test(s)) return null;
  const stripped = s
    .replace(/^(?:ngn|usd|naira|=n=|n(?=\s*\d)|#)\s*/i, '')
    .replace(/\s*(?:naira|ngn|only|\/[-=]|=)$/i, '')
    .replace(/[₦$,\s]/g, '');
  const thousands = stripped.match(/^(\d{1,3}(?:\.\d)?)k$/i);
  if (thousands) return Math.round(Number(thousands[1]) * 1000);
  if (!/^\d+(?:\.\d{1,2})?$/.test(stripped)) return null;
  const num = Number(stripped);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  if (delimiter !== ',') {
    return line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));
  }
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function detectDelimiter(lines: string[]): string {
  const sample = lines.slice(0, 10);
  // Strip thousands-separator commas inside numbers (e.g. ₦18,500) before scoring delimiters
  const cleanedSample = sample.map((l) => l.replace(/\d,\d{3}/g, '0000'));
  const candidates = ['\t', ',', ';', '|'];
  let best = '  ';
  let bestScore = 0;
  for (const d of candidates) {
    const score = cleanedSample.reduce((sum, l) => sum + (l.split(d).length > 1 ? l.split(d).length - 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  const multiSpaceScore = cleanedSample.reduce((sum, l) => sum + (l.split(/\s{2,}/).length - 1), 0);
  if (multiSpaceScore > bestScore) return '  ';
  return bestScore > 0 ? best : '  ';
}

interface ColumnMap {
  name?: number;
  /** Surname / First name / Other names kept in separate columns, in the order they should be read. */
  nameParts?: number[];
  classCol?: number;
  armCol?: number;
  amount?: number;
  /** The amount column also holds teller numbers, so bare odd numbers are not money. */
  amountIsMixed?: boolean;
  receipt?: number;
  date?: number;
  term?: number;
  session?: number;
}

function detectHeaderMap(cells: string[]): ColumnMap | null {
  const best: Record<string, { idx: number; score: number }> = {};
  const parts: Array<{ idx: number; order: number }> = [];
  let mixed = false;
  const offer = (role: string, idx: number, score: number) => {
    if (!best[role] || score > best[role].score) best[role] = { idx, score };
  };
  cells.forEach((raw, idx) => {
    const h = raw.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!h || h.length > 40) return;
    if (/\b(?:parents?|guardian|phone|address|gender|sex|signature|remarks?|status|email|teacher|balance|outstanding|owing|debt|discount|expected|verified|payable|billed)\b/.test(h)) return;
    // What is due is not what was paid.
    if (/\bdue\b/.test(h) && !/\bpaid\b/.test(h)) return;
    if (/^(?:s n|sn|serial|no|student id|(?:admission|adm|reg|registration|student|pupil) (?:no|number|id))$/.test(h)) return;
    if (/^(?:surname|last ?name|family name)$/.test(h)) parts.push({ idx, order: 0 });
    else if (/^(?:first ?name|given name)$/.test(h)) parts.push({ idx, order: 1 });
    else if (/^(?:other ?names?|middle ?names?)$/.test(h)) parts.push({ idx, order: 2 });
    else if (/\bdate\b|paid on/.test(h)) offer('date', idx, /pa(?:id|y)/.test(h) ? 2 : 1);
    else if (/amount|\bamt\b/.test(h)) {
      offer('amount', idx, /paid|received/.test(h) ? 5 : 4);
      if (/teller|receipt|ref/.test(h)) mixed = true;
    } else if (/receipt|rcpt|teller|voucher|\bref\b|reference|invoice|slip|transaction/.test(h)) offer('receipt', idx, /receipt|rcpt/.test(h) ? 3 : 1);
    else if (/^(?:term|school term)$/.test(h)) offer('term', idx, 1);
    else if (/^(?:session|academic (?:year|session))$/.test(h)) offer('session', idx, 1);
    else if (/\bclass\b|^(?:grade|level|form|class level)$/.test(h)) offer('class', idx, 3);
    else if (/^arm$/.test(h)) offer('arm', idx, 1);
    else if (/^section$/.test(h)) offer('class', idx, 1);
    else if (/\bnames?\b|fullname|^(?:students?|pupils?|learners?|child|children|candidates?)$/.test(h)) offer('name', idx, /student|pupil|learner|full|child/.test(h) ? 2 : 1);
    else if (/\bpaid\b|\bfees?\b|payment|deposit|total|price|\bsum\b/.test(h)) offer('amount', idx, /paid/.test(h) ? 3 : /fee|payment/.test(h) ? 2 : 1);
  });
  const hasName = Boolean(best.name) || parts.length > 0;
  const hits = Object.keys(best).length + (best.name ? 0 : parts.length > 0 ? 1 : 0);
  if (!hasName || hits < 2) return null;
  return {
    name: best.name?.idx,
    nameParts: parts.length > 0 ? parts.sort((a, b) => a.order - b.order).map((p) => p.idx) : undefined,
    classCol: best.class?.idx,
    armCol: best.arm?.idx,
    amount: best.amount?.idx,
    amountIsMixed: mixed,
    receipt: best.receipt?.idx,
    date: best.date?.idx,
    term: best.term?.idx,
    session: best.session?.idx,
  };
}

function isLikelyFeeAmount(token: string, parsedNum: number): boolean {
  // Explicit currency symbol or comma formatting (e.g. ₦20,000 or 20,000) is always a fee
  if (/[₦$,]|^(?:ngn|=n=|n\s*\d)|\dk$/i.test(token)) return parsedNum >= 500;
  if (/^#/.test(token)) return false; // "#2500" is a receipt number
  // Bare integer without commas: must be a plausible round Nigerian school fee (multiple of 500, 1,000–500,000)
  // so 4–6 digit Teller/Receipt numbers like 81667, 7206, 29923, 0029930 are NOT mistaken for fees!
  if (/^0\d+/.test(token)) return false;
  return parsedNum >= 1000 && parsedNum <= 500_000 && parsedNum % 500 === 0;
}

function stitchWrappedPdfLines(rawLines: string[]): string[] {
  const stitched: string[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    let cur = rawLines[i];
    // Rows that already come in columns (Excel, Word, CSV with tabs or bars) are never wrapped.
    if (STOP_SECTION_REGEX.test(cur) || /\t|\s\|\s/.test(cur)) {
      stitched.push(cur);
      continue;
    }

    // Case 1: Standalone date line immediately above a student row that is missing a date
    // (e.g. "23 Sept 202" above "1 Omondeagbon Adiella Ofure Basic 1 ₦ 20,000 6653")
    if (STANDALONE_DATE_LINE_REGEX.test(cur) && i + 1 < rawLines.length) {
      const nxt = rawLines[i + 1];
      const nextIsStudentRow = (/^\d{1,3}\.?\s+/.test(nxt) || CLASS_REGEX.test(nxt)) && !CLASS_BAND_REGEX.test(nxt) && !SUMMARY_ROW_REGEX.test(nxt);
      if (nextIsStudentRow && !DATE_TOKEN_REGEX.test(nxt)) {
        stitched.push(`${nxt} ${cur}`);
        i++;
        continue;
      }
    }

    // Case 2: Wrapped student name line immediately ABOVE a serial+date+class row whose name cell wrapped
    // (e.g. "Omondeagbon Bezaleel" / "4 09/01/26 BASIC 2R 20,000 0028853" / "Inegbenose")
    const isPlainNameLine =
      /^[A-Za-z][A-Za-z'\-\s.]{2,45}$/.test(cur) &&
      !CLASS_REGEX.test(cur) &&
      !SUMMARY_ROW_REGEX.test(cur) &&
      !STOP_SECTION_REGEX.test(cur) &&
      !CLASS_BAND_REGEX.test(cur) &&
      !/^(?:s\/?n|date|name|student|class|amount|teller|verified|receipt|second\s+term|third\s+term|first\s+term)/i.test(cur);
    if (isPlainNameLine && i + 1 < rawLines.length) {
      const nxt = rawLines[i + 1];
      const nxtMatch = nxt.match(/^(\d{1,3}\.?\s+(?:\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\s+)?)((?:jss|js|sss|ss|basic|pry|primary|grade|nursery|nur|kg|year)\s*\d+[a-z]?\b.*)$/i);
      if (nxtMatch) {
        let fullName = cur;
        let advance = 1;
        if (i + 2 < rawLines.length) {
          const after = rawLines[i + 2];
          const isTrailingNamePart =
            /^[A-Za-z][A-Za-z'\-\s.]{1,35}$/.test(after) &&
            !CLASS_REGEX.test(after) &&
            !SUMMARY_ROW_REGEX.test(after) &&
            !STOP_SECTION_REGEX.test(after) &&
            !CLASS_BAND_REGEX.test(after);
          if (isTrailingNamePart) {
            fullName = `${fullName} ${after}`;
            advance = 2;
          }
        }
        stitched.push(`${nxtMatch[1]}${fullName} ${nxtMatch[2]}`);
        i += advance;
        continue;
      }
    }

    // Case 3: Serial line (e.g. "4 09/01/26") whose name/class wrapped onto the following lines
    const startsWithSerial = /^\d{1,3}\.?\s+/.test(cur) || /^\d{1,3}$/.test(cur);
    const hasFee = /[₦$]|\b\d{1,3},\d{3}\b/.test(cur);
    if (startsWithSerial && !CLASS_REGEX.test(cur) && !hasFee && !SUMMARY_ROW_REGEX.test(cur)) {
      let j = i + 1;
      while (j < rawLines.length && j <= i + 4) {
        const nxt = rawLines[j];
        if (
          /^\d{1,3}\.?\s+/.test(nxt) ||
          /^\d{1,3}$/.test(nxt) ||
          STOP_SECTION_REGEX.test(nxt) ||
          CLASS_BAND_REGEX.test(nxt) ||
          /^(?:1ST|2ND|3RD|FIRST|SECOND|THIRD)\s+TERM\b/i.test(nxt) ||
          /^S\/?N\b/i.test(nxt) ||
          SUMMARY_ROW_REGEX.test(nxt) ||
          // "JSS 2" on its own, with a new list starting under it, is a heading and not this learner's class
          (CLASS_HEADING_REGEX.test(nxt) && /^1[.)\s]/.test(rawLines[j + 1] ?? ''))
        ) {
          break;
        }
        cur = `${cur} ${nxt}`;
        j++;
        if (CLASS_REGEX.test(cur) || /[₦$]/.test(cur)) break;
      }
      i = j - 1;
    }
    stitched.push(cur);
  }
  return stitched;
}

function parseSingleSpacePdfRow(
  line: string,
  defaultAmount: number,
  defaultDate: string,
  contextYear: { year: string; isSession: boolean },
  headingClass = '',
): ParsedPaymentUploadRow | null {
  if (CLASS_BAND_REGEX.test(line) || SUMMARY_ROW_REGEX.test(line) || CSS_OR_CODE_NOISE_REGEX.test(line)) return null;
  if (/^(?:s\/?n|#|student(?:\s+full)?\s+name|amount|verifi|receipt|date\b)/i.test(line)) return null;

  // Must either start with a serial number OR contain a class/currency marker
  const hasSerial = /^\d{1,3}\.?\s+/.test(line);
  const classMatch = line.match(CLASS_REGEX);
  const hasMoneyMarker = /(?:[₦$]|\bN(?:GN)?)\s*[1-9]|\b\d{1,3},\d{3}\b|\b\d{1,3}k\b/i.test(line);
  if (!hasSerial && !classMatch && !hasMoneyMarker) return null;

  let rest = line
    .replace(/^\d{1,3}[.)]?\s+/, '')
    .replace(/(?:\bNGN|=N=|\bN)\s*(?=[1-9]\d{0,2}(?:,\d{3}|\d{2,3})\b)/gi, '₦')
    .trim();
  if (!rest || rest.length < 3) return null;

  // 1. Extract payment date anywhere in the line (supports truncated PDF years like "23 Sept 202")
  let paymentDate = '';
  const dateMatch = rest.match(DATE_TOKEN_REGEX);
  if (dateMatch) {
    const norm = normalizePaymentDate(dateMatch[0], contextYear.year, contextYear.isSession);
    if (norm) {
      paymentDate = norm;
      rest = `${rest.slice(0, dateMatch.index)} ${rest.slice((dateMatch.index ?? 0) + dateMatch[0].length)}`.replace(/\s+/g, ' ').trim();
    }
  }

  // 2. Split on class token (or standalone "—" before currency for Unassigned rows)
  let studentName = '';
  let className = '';
  let tail = '';

  const cm = rest.match(CLASS_REGEX);
  if (cm && cm.index !== undefined) {
    studentName = rest.slice(0, cm.index).replace(/[✓✔]/g, '').trim();
    className = cm[0].trim();
    tail = rest.slice(cm.index + cm[0].length).trim();
  } else {
    const dashMoney = rest.match(/\s+[—–-]\s+(?=[₦$\d])/);
    if (dashMoney && dashMoney.index !== undefined) {
      studentName = rest.slice(0, dashMoney.index).trim();
      className = '';
      tail = rest.slice(dashMoney.index + dashMoney[0].length).trim();
    } else {
      // No class on the line: "3. John Doe 20,000 00142" or "John Doe - 20k"
      const plain = rest.match(/^([A-Za-z][A-Za-z'’.\-\s]*?)[\s\-–—:|,]*(?=[₦$#]?\s?\d|$)/);
      if (!plain) return null;
      studentName = plain[1].replace(/[\s-]+(?:has\s+)?(?:paid|cash|transfer|pos)\s*$/i, '');
      tail = rest.slice(plain[0].length).trim();
      if (NOT_A_NAME_REGEX.test(studentName)) return null;
      const words = studentName.split(/\s+/).filter((w) => w.length > 1).length;
      const believable = hasSerial ? Boolean(tail || paymentDate || headingClass) : hasMoneyMarker && words >= 2;
      if (words === 0 || !believable) return null;
    }
  }

  studentName = studentName.replace(/\s+/g, ' ').replace(/^[\-—–|:,\s]+|[\-—–|:,\s(]+$/g, '').trim();
  if (!studentName || studentName.length < 2) return null;
  if (CSS_OR_CODE_NOISE_REGEX.test(studentName)) return null;
  if (SUMMARY_ROW_REGEX.test(studentName) || /^(?:s\/?n|#|name|student|class|amount|receipt|date|verified|teller)/i.test(studentName)) {
    return null;
  }

  // 3. Parse tail tokens for Amount, Teller/POS, and Receipt No.
  const tailTokens = tail
    .replace(/[✓✔]/g, ' ')
    .replace(/([₦$])\s+(\d)/g, '$1$2')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t && t !== '—' && t !== '-' && t !== '₦' && t !== '$' && !/^(?:pos|ngn|usd|naira)$/i.test(t));

  let amount: number | null = null;
  const nonAmountTokens: string[] = [];

  for (let tIdx = 0; tIdx < tailTokens.length; tIdx++) {
    const tok = tailTokens[tIdx];
    const money = parseMoneyCell(tok);
    const hasCurrencyOrComma = /[₦$,]|\dk$/i.test(tok);
    const isOnlyToken = tailTokens.length === 1;
    // Never let a lone bare receipt number (e.g. "2500", "6653", "0029930") jump into Amount!
    const safeAsAmount =
      money !== null &&
      amount === null &&
      (hasCurrencyOrComma
        ? money >= 500
        : !isOnlyToken && isLikelyFeeAmount(tok, money));

    if (safeAsAmount) {
      amount = money;
    } else {
      nonAmountTokens.push(tok);
    }
  }

  // Receipt number is the last clean remaining token (never stray month names or broken 3-digit years like "202")
  const cleanReceiptTokens = nonAmountTokens.filter(
    (t) =>
      !/^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*$/i.test(t) &&
      !/^202$/.test(t) &&
      /\d/.test(t) && // words such as "Paid" or "Gold" are never receipt numbers
      t.length >= 3,
  );
  const receiptNo = cleanReceiptTokens.length > 0 ? cleanReceiptTokens[cleanReceiptTokens.length - 1] : '';

  return {
    student_name: studentName,
    class_name: className,
    amount: amount !== null ? amount : defaultAmount,
    receipt_no: receiptNo,
    payment_date: paymentDate || defaultDate,
  };
}

const clean = (cell: string | undefined) => {
  const v = String(cell ?? '').trim();
  return /^[—–-]+$/.test(v) ? '' : v;
};

/** Keep "20,000" together when a CSV was saved without quotes round the money. */
const protectThousands = (line: string) => line.replace(/(?<!\d)(\d{1,3}),(?=\d00(?!\d))/g, '$1\u0001');

/**
 * Reads CSV, TSV, spreadsheet, PDF or Word table text into payment rows. Headings are followed as the
 * list goes down (sheet, term, session, class), so rows under them get the right place.
 */
export function parsePaymentUpload(
  rawText: string,
  options?: { defaultAmount?: number; defaultDate?: string },
): ParsedPaymentUpload {
  const defaultAmount = Number.isFinite(options?.defaultAmount) ? Math.max(0, Number(options?.defaultAmount)) : 0;
  const defaultDate = options?.defaultDate || '';

  // Tags and markdown marks go first, so they can never end up in a name or hide an amount.
  const sanitizedInput = plainText(rawText);

  const rawLines = sanitizedInput
    .replace(/\r\n?/g, '\n')
    .split('\n')
    // A leading tab is an empty first column: keep it, or every value moves one column to the left
    .map((l) => l.replace(/^ +/, '').replace(/\s+$/, ''))
    .filter((l) => l.trim().length > 0 && !/^\[(?:Page|Slide)\s+\d+\]$/i.test(l.trim()) && !CSS_OR_CODE_NOISE_REGEX.test(l));

  if (rawLines.length === 0) return { rows: [], unread: [] };

  const contextYear = inferContextYear(rawLines);
  const lines = onePaymentALine(stitchWrappedPdfLines(rawLines), (cells) => detectHeaderMap(cells) !== null);
  let delimiter = detectDelimiter(lines);
  let headerMap: ColumnMap | null = null;
  let headerWidth = 0;
  let skipping = false;
  let headingClass = '';
  let term: '1' | '2' | '3' | undefined;
  let session: string | undefined;
  let columnTerm = false;
  let termBefore: '1' | '2' | '3' | undefined;
  const rows: ParsedPaymentUploadRow[] = [];
  const unread: string[] = [];

  const place = () => ({ ...(term ? { term_hint: term } : {}), ...(session ? { session_hint: session } : {}) });
  const noteUnread = (line: string) => {
    if (unread.length >= 200 || NOT_A_NAME_REGEX.test(line) || !/[A-Za-z]{2,}/.test(line)) return;
    if (/^\d{1,3}[.)]?\s+[A-Za-z]/.test(line) || CLASS_REGEX.test(line) || /[₦$]\s*\d|\b\d{1,3},\d{3}\b/.test(line)) {
      unread.push(line.replace(/\s+/g, ' '));
    }
  };

  for (const line of lines) {
    const text = line.trim();

    if (text.startsWith(TERM_COLUMN)) {
      if (!columnTerm) termBefore = term;
      const own = text.slice(1);
      columnTerm = own !== '-';
      term = own === '1' || own === '2' || own === '3' ? own : termBefore;
      continue;
    }

    const sheet = text.match(/^\[Sheet:\s*([^\]]+)\]$/i);
    if (sheet) {
      headerMap = null;
      skipping = false;
      headingClass = sheet[1].match(CLASS_REGEX)?.[0] ?? '';
      term = readTermFromText(sheet[1]) ?? undefined;
      session = readSessionFromText(sheet[1]) ?? session;
      continue;
    }

    // A header row can appear again on a new page or under a new heading
    let foundHeader = false;
    for (const d of ['\t', '|', ',', ';']) {
      if (!line.includes(d)) continue;
      const cells = splitCsvLine(line, d);
      const detected = cells.length >= 2 ? detectHeaderMap(cells) : null;
      if (detected) {
        headerMap = detected;
        headerWidth = cells.length;
        delimiter = d;
        foundHeader = true;
        break;
      }
    }
    // Columns made with spaces lose empty cells, so there the values say what they are, not the place.
    if (!foundHeader && !line.includes('\t') && !/\d/.test(text) && detectHeaderMap(text.split(/\s{2,}/))) foundHeader = true;
    if (foundHeader) {
      skipping = false;
      continue;
    }

    const filled = line.split(/\t|\||;/).filter((c) => clean(c)).length;
    const isHeading = filled <= 2
      && !/^\d{1,3}[.)]?\s/.test(text)
      && !/[₦$]\s*\d|\b\d{1,3},\d{3}\b/.test(text)
      && !(delimiter === ',' && splitCsvLine(line, ',').length >= 3)
      && !DATE_TOKEN_REGEX.test(text);
    if (isHeading) {
      const headingTerm = readTermFromText(text);
      const headingSession = readSessionFromText(text);
      if (headingSession) session = headingSession;
      if (headingTerm) {
        if (headingTerm !== term) headingClass = '';
        term = headingTerm;
        skipping = false;
      } else if (TERM_PAIR_REGEX.test(text)) {
        term = undefined;
      }
      const onlyClass = text.replace(/[\t|]+/g, ' ').trim().match(CLASS_HEADING_REGEX);
      if (onlyClass) {
        headingClass = onlyClass[1];
        continue;
      }
      if (headingTerm || headingSession) continue;
    }

    if (STOP_SECTION_REGEX.test(text)) {
      skipping = true;
      continue;
    }
    if (skipping) continue;
    if (CLASS_BAND_REGEX.test(text)) {
      headingClass = text.match(CLASS_REGEX)?.[0] ?? '';
      continue;
    }
    if (SUMMARY_ROW_REGEX.test(text)) continue;

    const addPdfRow = () => {
      const pdfRow = parseSingleSpacePdfRow(text, defaultAmount, defaultDate, contextYear, headingClass);
      if (pdfRow) rows.push({ ...pdfRow, class_name: pdfRow.class_name || headingClass, ...place() });
      else noteUnread(text);
    };

    let cells: string[];
    if (delimiter === '  ' || !line.includes(delimiter)) {
      cells = text.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
    } else {
      cells = splitCsvLine(line, delimiter);
      if (delimiter === ',' && (!headerMap || cells.length > headerWidth)) cells = splitCsvLine(protectThousands(line), ',');
      cells = cells.map((c) => c.replace(/(\d)\u0001(\d)/g, '$1,$2'));
    }
    if (cells.every((c) => !clean(c))) continue;

    // Single-space PDF text (very common from pdf.js)
    if (
      (!headerMap && (cells.length <= 2 || (delimiter === '  ' && (CLASS_REGEX.test(cells[0]) || /[₦$]/.test(cells[0])))))
      || (headerMap && cells.length === 1)
    ) {
      addPdfRow();
      continue;
    }

    let studentName = '';
    let className = '';
    let amount: number | null = null;
    let receiptNo = '';
    let paymentDate = '';
    let rowTerm = term;
    let rowSession = session;

    if (headerMap) {
      const at = (idx: number | undefined) => (idx === undefined ? '' : clean(cells[idx]));
      studentName = at(headerMap.name);
      if (headerMap.nameParts) {
        studentName = [studentName, ...headerMap.nameParts.map(at)].filter(Boolean).join(' ');
      }
      className = at(headerMap.classCol);
      const arm = at(headerMap.armCol);
      if (className && /^[a-z]$/i.test(arm) && /\d$/.test(className)) className = `${className}${arm}`;
      const rawAmt = at(headerMap.amount);
      const parsedAmt = parseMoneyCell(rawAmt);
      if (parsedAmt !== null) {
        amount = headerMap.amountIsMixed
          ? (isLikelyFeeAmount(rawAmt, parsedAmt) ? parsedAmt : null)
          : (parsedAmt >= 100 && !/^0\d/.test(rawAmt) ? parsedAmt : null);
      }
      receiptNo = at(headerMap.receipt);
      paymentDate = readDateCell(at(headerMap.date), contextYear);
      // A value typed one column away still says what it is.
      const misplacedDate = receiptNo && !paymentDate && !/^\d+$/.test(receiptNo) ? readDateCell(receiptNo, contextYear) : '';
      if (misplacedDate) {
        paymentDate = misplacedDate;
        const other = at(headerMap.date);
        receiptNo = /\d/.test(other) ? other : '';
      }
      const termCell = at(headerMap.term);
      rowTerm = (termCell && (readTermFromText(termCell) ?? readTermFromText(`term ${termCell}`))) || term;
      rowSession = readSessionFromText(at(headerMap.session)) ?? session;
    } else {
      const looksLikeName = (c: string) =>
        /[A-Za-z]{2,}/.test(c) && !new RegExp(`^(?:${CLASS_REGEX.source})`, 'i').test(c)
        && !DATE_TOKEN_REGEX.test(c) && !/\d/.test(c.replace(/^\d+[.)\s]+/, '')) && !/^(?:pos|cash|paid|transfer|bank)$/i.test(c);
      const nameIdx = cells.findIndex(looksLikeName);
      if (nameIdx < 0) {
        noteUnread(text);
        continue;
      }
      studentName = cells[nameIdx].replace(/^\d+[.)\s]+/, '').trim();
      cells.forEach((rawCell, c) => {
        const val = clean(rawCell);
        if (c === nameIdx || !val || /^[✓✔]$/.test(val) || /^pos$/i.test(val)) return;
        if (c === 0 && /^\d{1,3}\.?$/.test(val)) return; // serial number
        const asDate = normalizePaymentDate(val, contextYear.year, contextYear.isSession);
        if (asDate) {
          if (!paymentDate) paymentDate = asDate;
          return;
        }
        const asTerm = readTermFromText(val);
        if (asTerm) {
          rowTerm = asTerm;
          return;
        }
        const asMoney = parseMoneyCell(val);
        if (asMoney !== null && amount === null && isLikelyFeeAmount(val, asMoney)) {
          amount = asMoney;
        } else if (CLASS_REGEX.test(val)) {
          if (!className) className = val;
        } else if (!receiptNo && /\d/.test(val)) {
          receiptNo = val;
        }
      });
    }

    studentName = studentName.replace(/^\d+[.)]\s*/, '').replace(/\s+/g, ' ').trim();
    if (studentName.length < 2 || !/[A-Za-z]/.test(studentName)) {
      if (cells.some((cell) => SUMMARY_ROW_REGEX.test(clean(cell)))) continue;
      if (amount !== null || receiptNo) unread.push(cells.map(clean).filter(Boolean).join(' · '));
      continue;
    }
    if (SUMMARY_ROW_REGEX.test(studentName) || CSS_OR_CODE_NOISE_REGEX.test(studentName)) continue;
    // Skip repeated header rows inside multi-page PDFs
    if (/^(?:s\/?n|#|student(?:\s+full)?\s+name|full\s+name|learner)$/i.test(studentName)) continue;
    // A class name in the name column with nothing else beside it is a heading
    if (CLASS_HEADING_REGEX.test(studentName) && amount === null && !receiptNo) {
      headingClass = studentName.match(CLASS_REGEX)?.[0] ?? headingClass;
      continue;
    }

    rows.push({
      student_name: studentName,
      class_name: className || headingClass,
      amount: amount !== null ? amount : defaultAmount,
      receipt_no: receiptNo,
      payment_date: paymentDate || defaultDate,
      ...(rowTerm ? { term_hint: rowTerm } : {}),
      ...(rowSession ? { session_hint: rowSession } : {}),
      ...(columnTerm ? { own_term_column: true as const } : {}),
    });
  }

  return { rows, unread };
}

export function parsePaymentUploadText(
  rawText: string,
  options?: { defaultAmount?: number; defaultDate?: string },
): ParsedPaymentUploadRow[] {
  return parsePaymentUpload(rawText, options).rows;
}
