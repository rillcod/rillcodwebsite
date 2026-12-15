export interface ParsedPaymentUploadRow {
  student_name: string;
  class_name: string;
  amount: number;
  receipt_no: string;
  payment_date: string;
}

const CLASS_REGEX = /\b(?:jss|js|sss|ss|basic|pry|primary|grade|nursery|nur|kg|kindergarten|creche|year)\s*\d+[a-z]?\b/i;
const SUMMARY_ROW_REGEX = /^(?:total|grand\s*total|sub\s*total|subtotal|summary|prepared\s*by|verified\s*by|approved\s*by|bursar|principal|remittance|net\s*to|school\s*share|rillcod\s*share|page\s*\d+|word\s+of\s+faith|rillcod\s+technologies|www\.|organization:|currency|session\s*\/|fee\s+collection|master\s+student|school:|term:|sorted:|ref:)/i;
const CSS_OR_CODE_NOISE_REGEX = /[{};<>]|@(?:page|media|import|keyframes)|(?:font-family|font-size|font-weight|background(?:-color)?|border(?:-[a-z]+)?|padding(?:-[a-z]+)?|margin(?:-[a-z]+)?|display|text-align|line-height|box-sizing|border-collapse|flex-direction|justify-content|align-items|grid-template|color|width|height)\s*:|!important|\b\d+(?:\.\d+)?(?:px|mm|cm|pt|rem|em)\b/i;
const STOP_SECTION_REGEX = /^(?:class-by-class\s+summary|register\s+notes|remittance\s+account|summary\s+breakdown)/i;
const CLASS_BAND_REGEX = /^(?:(?:jss|js|sss|ss|basic|pry|primary|grade|nursery|nur|kg|kindergarten|creche|year)\s*\d+[a-z]?|unassigned)\s+\d+\s+students?\b/i;
const DATE_TOKEN_REGEX = /\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*,?\s+\d{3,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{3,4})\b/i;
const STANDALONE_DATE_LINE_REGEX = /^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*,?\s+\d{3,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{3,4})$/i;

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

/** Infer a fallback 4-digit year from document header text (handles PDF font-subset "202 /2027" -> "2026"). */
function inferContextYear(lines: string[]): string {
  const headerText = lines.slice(0, 12).join(' ');
  const brokenSession = headerText.match(/202\s*\/\s*(202\d)/);
  if (brokenSession) {
    const endYr = parseInt(brokenSession[1], 10);
    if (endYr >= 2020 && endYr <= 2035) return String(endYr - 1);
  }
  const fullSession = headerText.match(/\b(202\d)\s*\/\s*(202\d)\b/);
  if (fullSession) return fullSession[1];
  const anyYear = headerText.match(/\b(202\d)\b/);
  if (anyYear) return anyYear[1];
  return String(new Date().getFullYear());
}

/** Normalize common date formats (YYYY-MM-DD, DD/MM/YYYY, 5 Dec 2026, or PDF-truncated "23 Sept 202") to YYYY-MM-DD. */
export function normalizePaymentDate(raw: string, fallbackYear?: string): string {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';

  // ISO YYYY-MM-DD or YYYY/MM/DD
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso) {
    const [, y, m, d] = iso;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY (Nigerian / UK standard)
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmy) {
    const [, d, m, yRaw] = dmy;
    const y = yRaw.length === 2 ? `20${yRaw}` : yRaw.length === 3 ? (fallbackYear || `${yRaw}6`) : yRaw;
    const monthNum = Number(m);
    const dayNum = Number(d);
    if (monthNum >= 1 && monthNum <= 12 && dayNum >= 1 && dayNum <= 31) {
      return `${y}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    }
  }

  // "5 Dec 2026", "05 December, 2026", or PDF font-subset "23 Sept 202" / "0 Oct 202"
  const dMonY = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{3,4})$/);
  if (dMonY) {
    const [, dRaw, mon, yRaw] = dMonY;
    const m = MONTH_MAP[mon.toLowerCase()];
    const dayNum = Math.max(1, Math.min(31, Number(dRaw) || 1));
    const y = yRaw.length === 4 ? yRaw : (fallbackYear || `${yRaw}6`);
    if (m) return `${y}-${m}-${String(dayNum).padStart(2, '0')}`;
  }

  // "Dec 5, 2026" or "Dec 5, 202"
  const monDY = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{3,4})$/);
  if (monDY) {
    const [, mon, dRaw, yRaw] = monDY;
    const m = MONTH_MAP[mon.toLowerCase()];
    const dayNum = Math.max(1, Math.min(31, Number(dRaw) || 1));
    const y = yRaw.length === 4 ? yRaw : (fallbackYear || `${yRaw}6`);
    if (m) return `${y}-${m}-${String(dayNum).padStart(2, '0')}`;
  }

  return '';
}

/** Parse currency/amount strings like "₦15,000.00", "NGN 15000", "15,000" -> 15000. */
export function parseMoneyCell(raw: string): number | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  // Reject strings that look like dates or receipt codes with letters (other than NGN/USD/N/₦/$)
  if (/^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}$/.test(s)) return null;
  const stripped = s.replace(/^(?:ngn|usd|naira)\s*/i, '').replace(/[₦$,\s]/g, '');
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
  classCol?: number;
  amount?: number;
  receipt?: number;
  date?: number;
}

function detectHeaderMap(cells: string[]): ColumnMap | null {
  const map: ColumnMap = {};
  let hits = 0;
  cells.forEach((raw, idx) => {
    const h = raw.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!h) return;
    if (/(?:student|full\s*name|learner|pupil|^name$)/.test(h) && map.name === undefined) {
      map.name = idx;
      hits++;
    } else if (/(?:^class$|class\s*level|grade|arm|level|section)/.test(h) && map.classCol === undefined) {
      map.classCol = idx;
      hits++;
    } else if (/(?:amount|fee|paid|payment\s*amount|total|price|sum)/.test(h) && !/date/.test(h) && map.amount === undefined) {
      map.amount = idx;
      hits++;
    } else if (/(?:receipt|ref|reference|teller|voucher|invoice)/.test(h) && map.receipt === undefined) {
      map.receipt = idx;
      hits++;
    } else if (/(?:date|paid\s*on|payment\s*date)/.test(h) && map.date === undefined) {
      map.date = idx;
      hits++;
    }
  });
  return hits >= 2 && map.name !== undefined ? map : null;
}

function isLikelyFeeAmount(token: string, parsedNum: number): boolean {
  // Explicit currency symbol or comma formatting (e.g. ₦20,000 or 20,000) is always a fee
  if (/[₦$,]/.test(token)) return parsedNum >= 500;
  // Bare integer without commas: must be a plausible round Nigerian school fee (multiple of 500, 1,000–500,000)
  // so 4–6 digit Teller/Receipt numbers like 81667, 7206, 29923, 0029930 are NOT mistaken for fees!
  if (/^0\d+/.test(token)) return false;
  return parsedNum >= 1000 && parsedNum <= 500_000 && parsedNum % 500 === 0;
}

function stitchWrappedPdfLines(rawLines: string[]): string[] {
  const stitched: string[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    let cur = rawLines[i];
    if (STOP_SECTION_REGEX.test(cur)) {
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
    if (startsWithSerial && !CLASS_REGEX.test(cur) && !/[₦$]/.test(cur) && !SUMMARY_ROW_REGEX.test(cur)) {
      let j = i + 1;
      while (j < rawLines.length && j <= i + 4) {
        const nxt = rawLines[j];
        if (
          /^\d{1,3}\.?\s+/.test(nxt) ||
          /^\d{1,3}$/.test(nxt) ||
          STOP_SECTION_REGEX.test(nxt) ||
          CLASS_BAND_REGEX.test(nxt) ||
          /^(?:1ST|2ND|3RD|FIRST|SECOND|THIRD)\s+TERM\b/i.test(nxt) ||
          /^S\/?N\b/i.test(nxt)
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
  contextYear?: string,
): ParsedPaymentUploadRow | null {
  if (CLASS_BAND_REGEX.test(line) || SUMMARY_ROW_REGEX.test(line) || CSS_OR_CODE_NOISE_REGEX.test(line)) return null;
  if (/^(?:s\/?n|#|student(?:\s+full)?\s+name|amount|verifi|receipt|date\b)/i.test(line)) return null;

  // Must either start with a serial number OR contain a class/currency marker
  const hasSerial = /^\d{1,3}\.?\s+/.test(line);
  const classMatch = line.match(CLASS_REGEX);
  const hasMoneyMarker = /[₦$]\s*\d/.test(line);
  if (!hasSerial && !classMatch && !hasMoneyMarker) return null;

  let rest = line.replace(/^\d{1,3}\.?\s+/, '').trim();
  if (!rest || rest.length < 3) return null;

  // 1. Extract payment date anywhere in the line (supports truncated PDF years like "23 Sept 202")
  let paymentDate = '';
  const dateMatch = rest.match(DATE_TOKEN_REGEX);
  if (dateMatch) {
    const norm = normalizePaymentDate(dateMatch[0], contextYear);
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
      return null;
    }
  }

  studentName = studentName.replace(/\s+/g, ' ').replace(/^[\-—–\s]+|[\-—–\s]+$/g, '').trim();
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
    const hasCurrencyOrComma = /[₦$,]/.test(tok);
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

/**
 * Intelligently parses uploaded CSV, TSV, PDF-extracted text, or Word table text
 * into structured payment collection rows.
 */
export function parsePaymentUploadText(
  rawText: string,
  options?: { defaultAmount?: number; defaultDate?: string },
): ParsedPaymentUploadRow[] {
  const defaultAmount = Number.isFinite(options?.defaultAmount) ? Math.max(0, Number(options?.defaultAmount)) : 0;
  const defaultDate = options?.defaultDate || '';

  // Strip any raw HTML/CSS blocks first so uploaded HTML-based .doc or web exports never leak CSS rules into rows
  const sanitizedInput = /<(?:style|script|html|table|tr|td|div|body)\b/i.test(String(rawText || ''))
    ? String(rawText || '')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, ' ')
      .replace(/<\/(?:td|th)>/gi, '\t')
      .replace(/<\/(?:tr|p|div|li|h[1-6])>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
    : String(rawText || '');

  const rawLines = sanitizedInput
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^\[(?:Page|Slide)\s+\d+\]$/i.test(l) && !CSS_OR_CODE_NOISE_REGEX.test(l));

  if (rawLines.length === 0) return [];

  const contextYear = inferContextYear(rawLines);
  const lines = stitchWrappedPdfLines(rawLines);
  const delimiter = detectDelimiter(lines);
  let headerMap: ColumnMap | null = null;
  let startIdx = 0;

  for (let i = 0; i < Math.min(10, lines.length); i++) {
    if (delimiter === '  ') break;
    const cells = splitCsvLine(lines[i], delimiter);
    const detected = detectHeaderMap(cells);
    if (detected) {
      headerMap = detected;
      startIdx = i + 1;
      break;
    }
  }

  const rows: ParsedPaymentUploadRow[] = [];

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    if (STOP_SECTION_REGEX.test(line)) break;
    if (CLASS_BAND_REGEX.test(line) || SUMMARY_ROW_REGEX.test(line)) continue;

    // Support both delimited lines and multi-space aligned PDF table lines
    const cells =
      delimiter === '  '
        ? line.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean)
        : line.includes(delimiter)
          ? splitCsvLine(line, delimiter)
          : line.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);

    if (cells.length === 0) continue;

    // Single-space PDF text fallback (very common from pdf-parse / pdfjs!)
    if (!headerMap && (cells.length <= 2 || (delimiter === '  ' && (CLASS_REGEX.test(cells[0]) || /[₦$]/.test(cells[0]))))) {
      const pdfRow = parseSingleSpacePdfRow(line, defaultAmount, defaultDate, contextYear);
      if (pdfRow) rows.push(pdfRow);
      continue;
    }

    // Strip leading serial number column like "1" or "1." when headerless
    const workingCells = [...cells];
    if (!headerMap && workingCells.length >= 2 && /^\d{1,4}\.?$/.test(workingCells[0])) {
      workingCells.shift();
    }

    let studentName = '';
    let className = '';
    let amount: number | null = null;
    let receiptNo = '';
    let paymentDate = '';

    if (headerMap) {
      studentName = (cells[headerMap.name!] ?? '').trim();
      className = headerMap.classCol !== undefined ? (cells[headerMap.classCol] ?? '').trim() : '';
      const rawAmt = headerMap.amount !== undefined ? (cells[headerMap.amount] ?? '').trim() : '';
      const parsedAmt = parseMoneyCell(rawAmt);
      amount = parsedAmt !== null && isLikelyFeeAmount(rawAmt, parsedAmt) ? parsedAmt : null;
      receiptNo = headerMap.receipt !== undefined ? (cells[headerMap.receipt] ?? '').trim() : '';
      paymentDate = headerMap.date !== undefined ? normalizePaymentDate(cells[headerMap.date] ?? '', contextYear) : '';
    } else {
      // Headerless smart inference across cells
      studentName = (workingCells[0] ?? '').replace(/^\d+[\.)]\s*/, '').trim();
      for (let c = 1; c < workingCells.length; c++) {
        const val = workingCells[c];
        if (!val || val === '—' || /^[✓✔]$/.test(val) || /^pos$/i.test(val)) continue;
        const asDate = normalizePaymentDate(val, contextYear);
        if (asDate && !paymentDate) {
          paymentDate = asDate;
          continue;
        }
        const asMoney = parseMoneyCell(val);
        if (asMoney !== null && amount === null && isLikelyFeeAmount(val, asMoney)) {
          amount = asMoney;
          continue;
        }
        if (CLASS_REGEX.test(val) && !className) {
          className = val;
          continue;
        }
        if (!receiptNo) {
          receiptNo = val;
        } else if (!className) {
          className = val;
        }
      }
    }

    if (!studentName || studentName.length < 2) continue;
    if (SUMMARY_ROW_REGEX.test(studentName) || CSS_OR_CODE_NOISE_REGEX.test(studentName)) continue;
    // Skip repeated header rows inside multi-page PDFs
    if (/^(?:s\/?n|#|student(?:\s+full)?\s+name|full\s+name|learner)$/i.test(studentName)) continue;

    rows.push({
      student_name: studentName,
      class_name: className,
      amount: amount !== null ? amount : defaultAmount,
      receipt_no: receiptNo,
      payment_date: paymentDate || defaultDate,
    });
  }

  return rows;
}
