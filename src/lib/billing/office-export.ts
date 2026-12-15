/**
 * Zero-dependency client-side Office & PDF exporter for Rillcod Finance Center.
 *
 * - `.xlsx`: genuine multi-sheet OOXML workbook (ZIP STORE + CRC32) that opens
 *   natively in Microsoft Excel, Google Sheets, LibreOffice, and WPS Office.
 * - `.doc`: Word HTML document with print-view namespaces & page-break support.
 * - `.pdf`: direct PDF download via jsPDF + jspdf-autotable (already installed).
 */

export interface XlsxSheetSpec {
  name: string;
  rows: Array<Array<string | number | null | undefined>>;
}

function xmlEscape(val: string): string {
  return val
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(indexZeroBased: number): string {
  let n = indexZeroBased + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function sanitizeSheetName(name: string, fallbackIdx: number): string {
  const cleaned = name.replace(/[\\/*?:[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || `Sheet ${fallbackIdx + 1}`).slice(0, 31);
}

// Standard CRC32 table for ZIP archive entries
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipBytes(entries: Array<{ name: string; content: string }>): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const dataBytes = enc.encode(entry.content);
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    const local = new Uint8Array(30 + nameBytes.length + size);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true); // STORE (no compression needed for small XML)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    local.set(dataBytes, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}

function buildWorksheetXml(rows: Array<Array<string | number | null | undefined>>): string {
  const rowXml = rows
    .map((cells, rIdx) => {
      const rNum = rIdx + 1;
      const cellXml = cells
        .map((raw, cIdx) => {
          if (raw === null || raw === undefined || raw === '') return '';
          const ref = `${colLetter(cIdx)}${rNum}`;
          if (typeof raw === 'number' && Number.isFinite(raw)) {
            return `<c r="${ref}"><v>${raw}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(String(raw))}</t></is></c>`;
        })
        .filter(Boolean)
        .join('');
      return `<row r="${rNum}">${cellXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXml}</sheetData>
</worksheet>`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadXlsxWorkbook(filename: string, sheets: XlsxSheetSpec[]): void {
  const safeSheets = sheets.length > 0 ? sheets : [{ name: 'Sheet 1', rows: [] }];
  const entries: Array<{ name: string; content: string }> = [];

  const contentTypesOverrides = safeSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');

  entries.push({
    name: '[Content_Types].xml',
    content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  ${contentTypesOverrides}
</Types>`,
  });

  entries.push({
    name: '_rels/.rels',
    content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  });

  const sheetsXml = safeSheets
    .map(
      (s, i) =>
        `<sheet name="${xmlEscape(sanitizeSheetName(s.name, i))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
    )
    .join('');

  entries.push({
    name: 'xl/workbook.xml',
    content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetsXml}</sheets>
</workbook>`,
  });

  const wbRels = safeSheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join('');

  entries.push({
    name: 'xl/_rels/workbook.xml.rels',
    content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${wbRels}
</Relationships>`,
  });

  safeSheets.forEach((s, i) => {
    entries.push({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      content: buildWorksheetXml(s.rows),
    });
  });

  const zipBytes = buildZipBytes(entries);
  const safeFile = filename.toLowerCase().endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  const blob = new Blob([zipBytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, safeFile);
}

export function downloadWordDoc(filename: string, printableHtml: string, title = 'Document'): void {
  // Strip floating browser toolbar and scripts so Word opens a crisp print-ready document
  const bodyMatch = printableHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const styleMatch = printableHtml.match(/<style[^>]*>([\s\S]*?)<\/style>/i);
  const rawBody = (bodyMatch ? bodyMatch[1] : printableHtml)
    .replace(/<div class="toolbar"[\s\S]*?<\/div>\s*<\/div>/i, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '');
  const styles = styleMatch ? styleMatch[1] : '';

  const wordHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office"
xmlns:w="urn:schemas-microsoft-com:office:word"
xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<title>${xmlEscape(title)}</title>
<!--[if gte mso 9]><xml>
<w:WordDocument>
  <w:View>Print</w:View>
  <w:Zoom>100</w:Zoom>
  <w:DoNotOptimizeForBrowser/>
</w:WordDocument>
</xml><![endif]-->
<style>
  @page Section1 { size: 29.7cm 21.0cm; margin: 1.4cm; mso-page-orientation: landscape; }
  div.Section1 { page: Section1; }
  .toolbar { display: none !important; }
  .page-break { page-break-before: always; }
  ${styles}
</style>
</head>
<body><div class="Section1">${rawBody}</div></body>
</html>`;

  const safeFile = filename.toLowerCase().endsWith('.doc') ? filename : `${filename}.doc`;
  const blob = new Blob(['\ufeff', wordHtml], { type: 'application/msword;charset=utf-8' });
  triggerBlobDownload(blob, safeFile);
}

export interface PdfTableSection {
  title: string;
  subtitle: string;
  head: string[];
  body: Array<Array<string | number>>;
  signatories?: Array<{ role: string; name: string }>;
  summaryItems?: Array<{ label: string; value: string }>;
  leftLogoUrl?: string;
  rightLogoUrl?: string;
  /** True for single-page executive documents (Doc 1, Doc 2, or short <=18-row statements) to use larger, fuller-page typography. */
  singlePageExecutive?: boolean;
}

function computeSmartColumns(
  head: string[],
  totalWidth: number,
): Array<{ width: number; align: 'left' | 'center' | 'right' }> {
  const weights = head.map((raw, idx) => {
    const h = String(raw ?? '').toLowerCase().trim();
    if (h === '#' || h === 's/n' || h === 'no' || h === 'no.') return { w: 0.65, align: 'center' as const };
    if (/name|student|pupil|description|item|particular|school/.test(h)) return { w: 3.4, align: 'left' as const };
    if (/class|grade|level|section/.test(h)) return { w: 1.35, align: 'center' as const };
    if (/amount|total|gross|net|fee|balance|paid|due|share|rillcod|ngn|₦|\$/.test(h)) return { w: 1.65, align: 'right' as const };
    if (/receipt|rcpt|ref|teller|account/.test(h)) return { w: 1.65, align: 'center' as const };
    if (/date|period|term/.test(h)) return { w: 1.5, align: 'center' as const };
    return { w: idx === 0 ? 2.4 : 1.4, align: idx === 0 ? ('left' as const) : ('right' as const) };
  });
  const sumW = weights.reduce((s, x) => s + x.w, 0) || 1;
  return weights.map((x) => ({
    width: Math.max(450, Math.round((x.w / sumW) * totalWidth)),
    align: x.align,
  }));
}

function buildDocxDocumentXml(
  pages: PdfTableSection[],
  orientation: 'landscape' | 'portrait',
): string {
  const isLand = orientation === 'landscape';
  const pgW = isLand ? 16838 : 11906;
  const pgH = isLand ? 11906 : 16838;
  const margin = 650; // ~11.5mm crisp print margin
  const contentWidth = pgW - margin * 2;

  const pText = (
    text: string,
    opts: { bold?: boolean; size?: number; color?: string; align?: 'left' | 'center' | 'right'; spaceAfter?: number; spaceBefore?: number } = {},
  ) => {
    const jc = opts.align ? `<w:jc w:val="${opts.align}"/>` : '';
    const spBefore = opts.spaceBefore !== undefined ? ` w:before="${opts.spaceBefore}"` : '';
    const spAfter = opts.spaceAfter !== undefined ? ` w:after="${opts.spaceAfter}"` : ' w:after="60"';
    const b = opts.bold ? '<w:b/>' : '';
    const sz = opts.size ? `<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>` : '<w:sz w:val="20"/><w:szCs w:val="20"/>';
    const col = opts.color ? `<w:color w:val="${opts.color}"/>` : '<w:color w:val="0F172A"/>';
    return `<w:p><w:pPr>${jc}<w:spacing${spBefore}${spAfter}/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>${b}${sz}${col}</w:rPr><w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r></w:p>`;
  };

  const tblBorders = `<w:tblBorders>
    <w:top w:val="single" w:sz="8" w:space="0" w:color="334155"/>
    <w:left w:val="single" w:sz="8" w:space="0" w:color="334155"/>
    <w:bottom w:val="single" w:sz="8" w:space="0" w:color="334155"/>
    <w:right w:val="single" w:sz="8" w:space="0" w:color="334155"/>
    <w:insideH w:val="single" w:sz="6" w:space="0" w:color="94A3B8"/>
    <w:insideV w:val="single" w:sz="6" w:space="0" w:color="94A3B8"/>
  </w:tblBorders>`;

  const makeCell = (
    text: string,
    widthTwips: number,
    opts: { fill?: string; bold?: boolean; color?: string; align?: 'left' | 'center' | 'right'; size?: number } = {},
  ) => {
    const shd = opts.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${opts.fill}"/>` : '';
    return `<w:tc><w:tcPr><w:tcW w:w="${Math.max(500, Math.round(widthTwips))}" w:type="dxa"/>${shd}<w:vAlign w:val="center"/><w:tcMar><w:top w:w="75" w:type="dxa"/><w:bottom w:w="75" w:type="dxa"/><w:left w:w="110" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tcMar></w:tcPr>${pText(text, {
      bold: opts.bold,
      color: opts.color,
      align: opts.align,
      size: opts.size ?? 19,
      spaceAfter: 0,
    })}</w:tc>`;
  };

  const bodyParts: string[] = [];

  pages.forEach((page, pageIdx) => {
    if (pageIdx > 0) {
      bodyParts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    }

    bodyParts.push(pText(page.title, { bold: true, size: 30, color: '0F172A', align: 'center', spaceAfter: 40 }));
    if (page.subtitle) {
      bodyParts.push(pText(page.subtitle, { bold: true, size: 20, color: '334155', align: 'center', spaceAfter: 120 }));
    }

    if (page.summaryItems && page.summaryItems.length > 0) {
      const sCount = page.summaryItems.length;
      const sW = Math.floor(contentWidth / sCount);
      const sCells = page.summaryItems
        .map((item) => {
          const inner = `${pText(item.label.toUpperCase(), { bold: true, size: 15, color: '475569', align: 'center', spaceAfter: 20 })}${pText(item.value, { bold: true, size: 22, color: '0F172A', align: 'center', spaceAfter: 0 })}`;
          return `<w:tc><w:tcPr><w:tcW w:w="${sW}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/><w:tcMar><w:top w:w="70" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tcMar></w:tcPr>${inner}</w:tc>`;
        })
        .join('');
      bodyParts.push(`<w:tbl><w:tblPr><w:tblW w:w="${contentWidth}" w:type="dxa"/>${tblBorders}</w:tblPr><w:tr>${sCells}</w:tr></w:tbl>`);
      bodyParts.push(pText('', { size: 8, spaceAfter: 80 }));
    }

    const colSpecs = computeSmartColumns(page.head, contentWidth);
    const colWidths = colSpecs.map((c) => c.width);

    const headerCells = page.head
      .map((h, idx) =>
        makeCell(String(h ?? ''), colWidths[idx], {
          fill: '0F172A',
          bold: true,
          color: 'FFFFFF',
          align: colSpecs[idx].align,
          size: 18,
        }),
      )
      .join('');
    const headerRow = `<w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>${headerCells}</w:tr>`;

    const dataRows = page.body
      .map((row, rIdx) => {
        const c0 = String(row[0] ?? '').trim();
        const c1 = String(row[1] ?? '').trim();
        const joinedLabel = `${c0} ${c1}`.toUpperCase();
        const isBanner =
          (c0.startsWith('===') ||
            (c0.length > 0 && row.slice(1).every((c) => String(c ?? '').trim() === ''))) &&
          !/\b(TOTAL|SHARE|RILLCOD)\b/.test(joinedLabel);
        const isHighlight = /\b(GRAND TOTAL|SUBTOTAL|TERM TOTAL|NET DUE|NET DISTRIBUTABLE|SCHOOL SHARE)\b/.test(joinedLabel) ||
          /^TOTAL\b/.test(c0.toUpperCase()) ||
          /^TOTAL\b/.test(c1.toUpperCase());

        if (isBanner) {
          const bannerLabel = c0.replace(/^=+\s*|\s*=+$/g, '').trim();
          const spanCell = `<w:tc><w:tcPr><w:tcW w:w="${contentWidth}" w:type="dxa"/><w:gridSpan w:val="${page.head.length}"/><w:shd w:val="clear" w:color="auto" w:fill="E2E8F0"/><w:vAlign w:val="center"/><w:tcMar><w:top w:w="75" w:type="dxa"/><w:bottom w:w="75" w:type="dxa"/><w:left w:w="110" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tcMar></w:tcPr>${pText(bannerLabel, {
            bold: true,
            color: '0F172A',
            align: 'left',
            size: 18,
            spaceAfter: 0,
          })}</w:tc>`;
          return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${spanCell}</w:tr>`;
        }

        const fill = isHighlight ? 'F1F5F9' : rIdx % 2 === 1 ? 'F8FAFC' : undefined;
        const textColor = '0F172A';
        const cells = page.head
          .map((_, cIdx) => {
            const raw = row[cIdx];
            const text = raw === null || raw === undefined ? '' : String(raw);
            return makeCell(text, colWidths[cIdx], {
              fill,
              bold: isHighlight || (cIdx === 1 && page.head[0]?.trim() === '#'),
              color: textColor,
              align: colSpecs[cIdx].align,
              size: isHighlight ? 19 : 18,
            });
          })
          .join('');
        return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>`;
      })
      .join('');

    bodyParts.push(
      `<w:tbl><w:tblPr><w:tblW w:w="${contentWidth}" w:type="dxa"/>${tblBorders}</w:tblPr>${headerRow}${dataRows}</w:tbl>`,
    );

    if (page.signatories && page.signatories.length > 0) {
      bodyParts.push(pText('', { size: 10, spaceAfter: 100 }));
      const sigW1 = Math.round(contentWidth * 0.18);
      const sigW2 = Math.round(contentWidth * 0.44);
      const sigW3 = contentWidth - sigW1 - sigW2;
      const noBorders = `<w:tblBorders>
        <w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/>
        <w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/>
      </w:tblBorders>`;
      const sigRows = page.signatories
        .map((s) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>
          ${makeCell(`${s.role}:`, sigW1, { bold: true, color: '1E293B', align: 'left', size: 20 })}
          ${makeCell(s.name || '____________________________', sigW2, { bold: true, color: '0F172A', align: 'left', size: 20 })}
          ${makeCell('___________________________  (Sign / Date)', sigW3, { bold: false, color: '334155', align: 'right', size: 18 })}
        </w:tr>`)
        .join('');
      bodyParts.push(`<w:tbl><w:tblPr><w:tblW w:w="${contentWidth}" w:type="dxa"/>${noBorders}</w:tblPr>${sigRows}</w:tbl>`);
    }
  });

  const pgSz = isLand
    ? `<w:pgSz w:w="${pgW}" w:h="${pgH}" w:orient="landscape"/>`
    : `<w:pgSz w:w="${pgW}" w:h="${pgH}"/>`;

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr>
      ${pgSz}
      <w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="400" w:footer="400" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;
}

/**
 * Generates a genuine, spec-compliant OOXML `.docx` file (ZIP archive)
 * that opens cleanly in Microsoft Word, Google Docs, LibreOffice, and WPS
 * with zero "file format / corrupt" warnings.
 */
export function downloadStructuredDocx(
  filename: string,
  pages: PdfTableSection[],
  orientation: 'landscape' | 'portrait' = 'landscape',
): void {
  const safePages = pages.length > 0 ? pages : [{ title: 'Document', subtitle: '', head: ['Item'], body: [] }];
  const entries: Array<{ name: string; content: string }> = [
    {
      name: '[Content_Types].xml',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
    },
    {
      name: '_rels/.rels',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    },
    {
      name: 'word/_rels/document.xml.rels',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`,
    },
    {
      name: 'word/document.xml',
      content: buildDocxDocumentXml(safePages, orientation),
    },
  ];

  const zipBytes = buildZipBytes(entries);
  const safeFile = filename.toLowerCase().endsWith('.docx')
    ? filename
    : `${filename.replace(/\.doc$/i, '')}.docx`;
  const blob = new Blob([zipBytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  triggerBlobDownload(blob, safeFile);
}

function pdfSafeText(raw: unknown): string {
  return String(raw ?? '')
    .replace(/₦/g, 'NGN ')
    .replace(/[—–]/g, '-')
    .replace(/·/g, '|')
    .replace(/[✓✔]/g, 'OK')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

async function loadImageDataUrl(url?: string): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' } | null> {
  if (!url || typeof window === 'undefined') return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const format: 'PNG' | 'JPEG' = /jpe?g/i.test(blob.type || url) ? 'JPEG' : 'PNG';
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    return dataUrl ? { dataUrl, format } : null;
  } catch {
    return null;
  }
}

export async function downloadStructuredPdf(
  filename: string,
  pages: PdfTableSection[],
  orientation: 'landscape' | 'portrait' = 'landscape',
): Promise<void> {
  const jspdfMod: any = await import('jspdf');
  const jsPDFCtor = jspdfMod.jsPDF ?? jspdfMod.default;
  const autoTableMod: any = await import('jspdf-autotable');
  const runAutoTable: ((doc: any, opts: any) => void) | null =
    typeof autoTableMod.autoTable === 'function'
      ? autoTableMod.autoTable
      : typeof autoTableMod.default === 'function'
        ? autoTableMod.default
        : null;

  const doc = new jsPDFCtor({ orientation, unit: 'mm', format: 'a4' });
  const safePages = pages.length > 0 ? pages : [{ title: 'Document', subtitle: '', head: ['Item'], body: [] }];

  // Preload unique logos once so PDF header mirrors the Live Preview
  const logoCache = new Map<string, { dataUrl: string; format: 'PNG' | 'JPEG' } | null>();
  for (const p of safePages) {
    for (const u of [p.leftLogoUrl, p.rightLogoUrl]) {
      if (u && !logoCache.has(u)) {
        logoCache.set(u, await loadImageDataUrl(u));
      }
    }
  }

  safePages.forEach((page, idx) => {
    if (idx > 0) doc.addPage('a4', orientation);
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const marginLR = 8;
    const usableW = pageW - marginLR * 2;

    const isExecPage = Boolean(page.singlePageExecutive) || page.body.length <= 16;
    const isVeryCompact = page.body.length > 26;

    // Executive top accent bar + crisp header with optional School & Rillcod logos
    doc.setFillColor(15, 23, 42);
    doc.rect(marginLR, 8, usableW, isExecPage ? 2.5 : 2, 'F');

    const leftImg = page.leftLogoUrl ? logoCache.get(page.leftLogoUrl) : null;
    const rightImg = page.rightLogoUrl ? logoCache.get(page.rightLogoUrl) : null;
    const hasLogo = Boolean(leftImg || rightImg);
    const logoSizeL = isExecPage ? 16 : 13;
    const logoSizeR = isExecPage ? 14.5 : 12;

    if (leftImg) {
      try {
        doc.addImage(leftImg.dataUrl, leftImg.format, marginLR, 12, logoSizeL, logoSizeL);
      } catch { /* ignore */ }
    }
    if (rightImg) {
      try {
        doc.addImage(rightImg.dataUrl, rightImg.format, pageW - marginLR - logoSizeR, 12.5, logoSizeR, logoSizeR);
      } catch { /* ignore */ }
    }

    const textCenterX = pageW / 2;
    const textMaxW = hasLogo ? usableW - (logoSizeL + logoSizeR + 8) : usableW;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isExecPage ? 15 : 13);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(page.title), hasLogo ? textCenterX : marginLR, isExecPage ? 18 : 16.5, {
      align: hasLogo ? 'center' : 'left',
      maxWidth: textMaxW,
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isExecPage ? 9.5 : 8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(pdfSafeText(page.subtitle), hasLogo ? textCenterX : marginLR, isExecPage ? 24.5 : 22, {
      align: hasLogo ? 'center' : 'left',
      maxWidth: textMaxW,
    });

    const headerBottomY = hasLogo ? (isExecPage ? 30 : 26.5) : 24.5;
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.45);
    doc.line(marginLR, headerBottomY, pageW - marginLR, headerBottomY);

    let tableStartY = headerBottomY + 4;

    // Full-width bordered At-a-Glance KPI Strip (matching Preview visually on white paper)
    if (page.summaryItems && page.summaryItems.length > 0) {
      const kpiCount = page.summaryItems.length;
      const boxW = usableW / kpiCount;
      const boxH = isExecPage ? 16 : 13.5;
      const boxY = headerBottomY + 3;

      page.summaryItems.forEach((it, kIdx) => {
        const bx = marginLR + kIdx * boxW;
        const isFocus = kIdx === kpiCount - 1;
        if (isFocus) {
          doc.setFillColor(15, 23, 42);
          doc.setDrawColor(15, 23, 42);
        } else {
          doc.setFillColor(241, 245, 249);
          doc.setDrawColor(71, 85, 105);
        }
        doc.setLineWidth(0.4);
        doc.rect(bx, boxY, boxW, boxH, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(isExecPage ? 7.8 : 7);
        doc.setTextColor(isFocus ? 226 : 51, isFocus ? 232 : 65, isFocus ? 240 : 85);
        doc.text(pdfSafeText(it.label).toUpperCase(), bx + boxW / 2, boxY + (isExecPage ? 5.2 : 4.5), { align: 'center', maxWidth: boxW - 3 });

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(isExecPage ? 12 : 10.5);
        doc.setTextColor(isFocus ? 255 : 15, isFocus ? 255 : 23, isFocus ? 255 : 42);
        doc.text(pdfSafeText(it.value), bx + boxW / 2, boxY + (isExecPage ? 12.2 : 10.5), { align: 'center', maxWidth: boxW - 3 });
      });

      tableStartY = boxY + boxH + (isExecPage ? 5.5 : 4);
    }

    const headRow = page.head.map((h) => pdfSafeText(h));
    const pdfColSpecs = computeSmartColumns(page.head, usableW * 10);
    const pdfTotalSpec = pdfColSpecs.reduce((s, c) => s + c.width, 0) || 1;
    const columnStyles: Record<number, { cellWidth: number; halign: 'left' | 'center' | 'right' }> = {};
    pdfColSpecs.forEach((spec, cIdx) => {
      columnStyles[cIdx] = {
        cellWidth: Number(((spec.width / pdfTotalSpec) * usableW).toFixed(2)),
        halign: spec.align,
      };
    });

    const bodyRows = page.body.map((r) => {
      const c0 = pdfSafeText(r[0]);
      const isBanner =
        c0.startsWith('===') ||
        (c0.length > 0 && r.slice(1).every((c) => pdfSafeText(c) === '') && !/\b(TOTAL|SHARE|RILLCOD)\b/i.test(c0));
      if (isBanner) {
        return [
          {
            content: c0.replace(/^=+\s*|\s*=+$/g, '').trim(),
            colSpan: page.head.length,
            styles: {
              fillColor: [226, 232, 240],
              textColor: [15, 23, 42],
              fontStyle: 'bold',
              halign: 'left',
              fontSize: 8.5,
              cellPadding: { top: 2.8, right: 3, bottom: 2.8, left: 3 },
            },
          },
        ];
      }
      return r.map((c) => pdfSafeText(c));
    });

    const tableOpts = {
      startY: tableStartY,
      tableWidth: usableW,
      margin: { top: 8, right: marginLR, bottom: 11, left: marginLR },
      head: [headRow],
      body: bodyRows,
      theme: 'grid',
      columnStyles,
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: isExecPage ? 9.5 : isVeryCompact ? 8 : 8.5,
        cellPadding: isExecPage ? 3.4 : isVeryCompact ? 2 : 2.4,
      },
      styles: {
        fontSize: isExecPage ? 9.5 : isVeryCompact ? 8 : 8.5,
        fontStyle: isExecPage ? 'bold' : 'normal',
        cellPadding: isExecPage ? 3.5 : isVeryCompact ? 1.7 : 2.2,
        textColor: [15, 23, 42],
        lineColor: [100, 116, 139],
        lineWidth: isExecPage ? 0.3 : 0.2,
        overflow: 'linebreak',
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      didParseCell: (hookData: any) => {
        if (hookData.section !== 'body') return;
        const rawRow = hookData.row?.raw;
        if (!Array.isArray(rawRow) || (rawRow[0] && typeof rawRow[0] === 'object')) return;
        const label = `${String(rawRow[0] ?? '')} ${String(rawRow[1] ?? '')}`.toUpperCase();
        if (/\b(GRAND TOTAL|SUBTOTAL|TERM TOTAL|NET DUE|NET DISTRIBUTABLE|SCHOOL SHARE)\b/.test(label)) {
          hookData.cell.styles.fontStyle = 'bold';
          hookData.cell.styles.fillColor = label.includes('GRAND TOTAL') || label.includes('NET DUE')
            ? [226, 232, 240]
            : [241, 245, 249];
          hookData.cell.styles.textColor = [15, 23, 42];
        }
      },
    };

    if (runAutoTable) {
      runAutoTable(doc, tableOpts);
    } else if (typeof doc.autoTable === 'function') {
      doc.autoTable(tableOpts);
    }

    // Formal horizontal signature columns (matching Preview!)
    if (page.signatories && page.signatories.length > 0) {
      const lastY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 135;
      const sigBlockH = 26;
      let y = lastY + 14;
      if (y + sigBlockH > pageH - 12) {
        doc.addPage('a4', orientation);
        y = 26;
      }
      const sigCount = page.signatories.length;
      const gap = 10;
      const colW = (usableW - gap * (sigCount - 1)) / sigCount;
      page.signatories.forEach((sig, sIdx) => {
        const sx = marginLR + sIdx * (colW + gap);
        const lineY = y + 11;
        doc.setDrawColor(15, 23, 42);
        doc.setLineWidth(0.45);
        doc.line(sx, lineY, sx + colW, lineY);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text(pdfSafeText(sig.name) || '______________________', sx + colW / 2, lineY + 4.5, { align: 'center', maxWidth: colW });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(71, 85, 105);
        doc.text(`${pdfSafeText(sig.role).toUpperCase()} | SIGN & DATE`, sx + colW / 2, lineY + 8.5, { align: 'center', maxWidth: colW });
      });
    }
  });

  // Add crisp full-width footer + page numbers to every page
  const totalPages = typeof doc.getNumberOfPages === 'function' ? doc.getNumberOfPages() : 1;
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(8, ph - 10, pw - 8, ph - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Official Financial Document', 8, ph - 6);
    doc.text(`Page ${p} of ${totalPages}`, pw - 8, ph - 6, { align: 'right' });
  }

  const safeFile = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
  doc.save(safeFile);
}
