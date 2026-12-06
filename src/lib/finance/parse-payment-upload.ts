export interface ParsedPaymentUploadRow {
  student_name: string;
  class_name: string;
  amount: number;
  receipt_no: string;
  payment_date: string;
}

const CLASS_REGEX = /\b(?:jss|js|sss|ss|basic|pry|primary|grade|nursery|nur|kg|kindergarten|creche|year)\s*\d*[a-z]?\b/i;
const SUMMARY_ROW_REGEX = /^(?:total|grand\s*total|sub\s*total|subtotal|summary|prepared\s*by|verified\s*by|approved\s*by|bursar|principal|remittance|net\s*to|school\s*share|rillcod\s*share|page\s*\d+)\b/i;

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

/** Normalize common date formats (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, 5 Dec 2026) to YYYY-MM-DD. */
export function normalizePaymentDate(raw: string): string {
  const s = String(raw || '').trim();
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
    const y = yRaw.length === 2 ? `20${yRaw}` : yRaw;
    const monthNum = Number(m);
    const dayNum = Number(d);
    if (monthNum >= 1 && monthNum <= 12 && dayNum >= 1 && dayNum <= 31) {
      return `${y}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    }
  }

  // "5 Dec 2026" or "05 December, 2026"
  const dMonY = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})$/);
  if (dMonY) {
    const [, d, mon, y] = dMonY;
    const m = MONTH_MAP[mon.toLowerCase()];
    if (m) return `${y}-${m}-${d.padStart(2, '0')}`;
  }

  // "Dec 5, 2026"
  const monDY = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (monDY) {
    const [, mon, d, y] = monDY;
    const m = MONTH_MAP[mon.toLowerCase()];
    if (m) return `${y}-${m}-${d.padStart(2, '0')}`;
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

  const lines = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^\[(?:Page|Slide)\s+\d+\]$/i.test(l));

  if (lines.length === 0) return [];

  const delimiter = detectDelimiter(lines);
  let headerMap: ColumnMap | null = null;
  let startIdx = 0;

  for (let i = 0; i < Math.min(8, lines.length); i++) {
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
    if (SUMMARY_ROW_REGEX.test(line)) continue;

    // Support both delimited lines and multi-space aligned PDF table lines
    const cells =
      delimiter === '  '
        ? line.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean)
        : line.includes(delimiter)
          ? splitCsvLine(line, delimiter)
          : line.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);

    if (cells.length === 0) continue;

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
      amount = headerMap.amount !== undefined ? parseMoneyCell(cells[headerMap.amount] ?? '') : null;
      receiptNo = headerMap.receipt !== undefined ? (cells[headerMap.receipt] ?? '').trim() : '';
      paymentDate = headerMap.date !== undefined ? normalizePaymentDate(cells[headerMap.date] ?? '') : '';
    } else {
      // Headerless smart inference across cells
      studentName = (workingCells[0] ?? '').replace(/^\d+[\.)]\s*/, '').trim();
      for (let c = 1; c < workingCells.length; c++) {
        const val = workingCells[c];
        if (!val) continue;
        const asDate = normalizePaymentDate(val);
        if (asDate && !paymentDate) {
          paymentDate = asDate;
          continue;
        }
        const asMoney = parseMoneyCell(val);
        if (asMoney !== null && amount === null && (asMoney >= 100 || /[₦$,]/.test(val))) {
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
    if (SUMMARY_ROW_REGEX.test(studentName)) continue;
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
