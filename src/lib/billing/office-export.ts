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
}

export async function downloadStructuredPdf(
  filename: string,
  pages: PdfTableSection[],
  orientation: 'landscape' | 'portrait' = 'landscape',
): Promise<void> {
  const { default: jsPDF } = await import('jspdf');
  const { default: autoTable } = await import('jspdf-autotable');

  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  pages.forEach((page, idx) => {
    if (idx > 0) doc.addPage('a4', orientation);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(15, 23, 42);
    doc.text(page.title, 14, 16);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(51, 65, 85);
    doc.text(page.subtitle, 14, 23);

    autoTable(doc, {
      startY: 28,
      head: [page.head],
      body: page.body.map((r) => r.map((c) => String(c ?? ''))),
      theme: 'grid',
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 10,
        cellPadding: 3.5,
      },
      styles: {
        fontSize: 10.5,
        fontStyle: 'bold',
        cellPadding: 3.5,
        textColor: [15, 23, 42],
        lineColor: [100, 116, 139],
        lineWidth: 0.35,
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
    });

    if (page.signatories && page.signatories.length > 0) {
      const finalY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 135) + 14;
      let y = Math.min(finalY, orientation === 'landscape' ? 164 : 246);
      doc.setFontSize(11);
      for (const sig of page.signatories) {
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(30, 41, 59);
        doc.text(`${sig.role}:`, 14, y);
        doc.setTextColor(15, 23, 42);
        doc.text(sig.name || '____________________________', 50, y);
        doc.setDrawColor(15, 23, 42);
        const lineX = orientation === 'landscape' ? 210 : 135;
        doc.line(lineX, y, lineX + 66, y);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.text('Sign/Date', lineX + 24, y + 4.5);
        doc.setFontSize(11);
        y += 13;
      }
    }
  });

  const safeFile = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
  doc.save(safeFile);
}
