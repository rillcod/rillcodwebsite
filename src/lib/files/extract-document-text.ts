/**
 * Universal client-side document text extractor for CBT & exam authoring.
 * Supports:
 *  - .pdf  (via existing pdf.js + Tesseract OCR fallback)
 *  - .pptx (PowerPoint slides + speaker notes, pure-TS ZIP + DecompressionStream)
 *  - .docx (Word document paragraphs & tables, pure-TS ZIP + DecompressionStream)
 *  - .txt, .md, .csv, .rtf
 *  - .doc, .ppt (legacy binary Office best-effort UTF-16LE / ASCII text recovery)
 */

import { spreadsDown } from '@/lib/finance/table-text';
import { extractPdfText, renderPdfPages } from '@/lib/pdf/extract-text';
import { readPictures } from './read-pictures';

export type SupportedDocumentKind = 'pdf' | 'pptx' | 'docx' | 'xlsx' | 'doc' | 'ppt' | 'txt' | 'image';
export type DocumentContentRole = 'study_material' | 'question_paper' | 'answer_key';

export interface ExtractedSourceDocument {
  id: string;
  name: string;
  kind: SupportedDocumentKind;
  role: DocumentContentRole;
  text: string;
  charCount: number;
  wordCount: number;
  sectionCount: number;
  detectedTopics: string[];
  hasCode: boolean;
  detectedQuestionCount?: number;
  qualityLevel?: 'high' | 'medium' | 'low';
  selected: boolean;
}

/**
 * Extracts key structural metadata (slide/page count, headings/topics, code presence,
 * detected questions, and extraction quality) so teachers see a live analysis before generating.
 */
export function analyzeExtractedDocument(text: string): {
  sectionCount: number;
  detectedTopics: string[];
  hasCode: boolean;
  detectedQuestionCount: number;
  qualityLevel: 'high' | 'medium' | 'low';
} {
  const slideOrPageMarkers = text.match(/^\[(?:Slide|Page)\s+\d+\]/gim) ?? [];
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const topics: string[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    if (topics.length >= 6) break;
    const cleaned = line
      .replace(/^\[(?:Slide|Page)\s+\d+\]\s*/i, '')
      .replace(/^#{1,3}\s*/, '')
      .replace(/^\d+[\.\)]\s*/, '')
      .trim();
    if (
      cleaned.length >= 4
      && cleaned.length <= 68
      && !cleaned.endsWith('.')
      && !/^(?:http|www\.|page\s+\d+|slide\s+\d+|table\s+of\s+contents)/i.test(cleaned)
      && (
        /^#{1,3}\s/.test(line)
        || /^\[(?:Slide|Page)\s+\d+\]/i.test(line)
        || /^[A-Z][A-Za-z0-9\s:&/\-]{3,55}$/.test(cleaned)
      )
    ) {
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        topics.push(cleaned);
      }
    }
  }

  const hasCode = /(?:```|\b(?:def|function|const|let|var|class|import|SELECT|CREATE TABLE|for\s*\(|while\s*\(|if\s*\(|print\s*\(|console\.log|<html|<div)\b)/i.test(text);
  const numberedQs = (text.match(/(?:^|\n)\s*(?:Q(?:uestion)?\s*\d+[\.\):]?|\d+[\.\)])\s+\S/gi) ?? []).length;
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const alphaChars = (text.match(/[A-Za-z]/g) ?? []).length;
  const alphaRatio = text.length > 0 ? alphaChars / text.length : 0;
  const qualityLevel: 'high' | 'medium' | 'low' =
    wordCount >= 80 && alphaRatio >= 0.45
      ? 'high'
      : wordCount >= 25 && alphaRatio >= 0.3
        ? 'medium'
        : 'low';

  return {
    sectionCount: Math.max(1, slideOrPageMarkers.length),
    detectedTopics: topics,
    hasCode,
    detectedQuestionCount: numberedQs,
    qualityLevel,
  };
}

/**
 * Automatically classifies an uploaded file as Study Material (slides/notes),
 * a Question Paper (numbered exam questions), or an Answer Key / Marking Scheme
 * so multiple uploaded files can be combined intelligently.
 */
export function classifyDocumentRole(fileName: string, text: string): DocumentContentRole {
  const lowerName = fileName.toLowerCase();
  if (/(answer[\s_-]?key|marking[\s_-]?(?:scheme|guide)|solutions?|rubric|answers?\b)/i.test(lowerName)) {
    return 'answer_key';
  }
  const head = text.slice(0, 1200);
  const answerPairs = (text.match(/(?:^|\n)\s*(?:Q(?:uestion)?\s*)?\d+[\.\)\:\-]\s*(?:[A-Da-d]\b|True|False|Award\s+\d+)/gi) ?? []).length;
  if (/(?:^|\n)\s*(?:ANSWER\s+KEY|MARKING\s+(?:GUIDE|SCHEME)|SOLUTIONS)\b/i.test(head) && answerPairs >= 3) {
    return 'answer_key';
  }

  // Only classify as a ready-to-import Question Paper when there is strong structural evidence
  // of real exam questions (multiple A-D option blocks OR multiple genuine interrogative/command
  // exam questions) — NEVER misclassify numbered lesson notes or slide decks!
  const isSlideDeck = (text.match(/^\[Slide\s+\d+\]/gim) ?? []).length >= 2;
  const optionLines = (text.match(/(?:^|\n|\s)(?:\([A-Da-d]\)|[A-Da-d][\.\)])\s+\S/g) ?? []).length;
  const interrogativeNumberedQs = (
    text.match(
      /(?:^|\n)\s*(?:Q(?:uestion)?\s*\d+[\.\):]?|\d+[\.\)])\s+(?:[^\n]*\?|(?:what|which|who|when|where|why|how|define|explain|list|state|describe|calculate|compare|differentiate|write\s+a|outline|mention|identify|convert|evaluate|solve)\b[^\n]{8,})/gi,
    ) ?? []
  ).length;

  if (optionLines >= 6 && interrogativeNumberedQs >= 2) {
    return 'question_paper';
  }
  if (!isSlideDeck && interrogativeNumberedQs >= 4 && /(?:section\s+[ab]|answer\s+all|marks?\]|\(\d+\s*marks?\)|exam|test\s+paper|question\s+paper)/i.test(text.slice(0, 2000) + ' ' + lowerName)) {
    return 'question_paper';
  }
  return 'study_material';
}

export const ACCEPTED_DOCUMENT_EXTENSIONS =
  '.pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.txt,.md,.csv,.rtf,.png,.jpg,.jpeg,.webp,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/msword,image/png,image/jpeg,image/webp';

export function detectDocumentKind(file: File): SupportedDocumentKind {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf') || file.type === 'application/pdf') return 'pdf';
  if (lower.endsWith('.pptx')) return 'pptx';
  if (lower.endsWith('.ppt')) return 'ppt';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.xlsx') || file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'xlsx';
  if (lower.endsWith('.doc')) return 'doc';
  if (/\.(png|jpe?g|webp)$/i.test(lower) || file.type.startsWith('image/')) return 'image';
  return 'txt';
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = parseInt(num, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support built-in Office file decompression.');
  }
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const safeBytes = new Uint8Array(compressed.byteLength);
  safeBytes.set(compressed);
  void writer.write(safeBytes).then(() => writer.close());

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      totalLength += value.byteLength;
    }
  }
  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Parses ZIP Central Directory entries (works reliably even when ZIP entries use
 * streaming data descriptors, as PowerPoint & Word routinely do).
 */
async function readZipEntries(buffer: ArrayBuffer, filter: (path: string) => boolean): Promise<Map<string, string>> {
  const decoder = new TextDecoder('utf-8', { fatal: false });
  return new Map([...(await readZipFiles(buffer, filter))].map(([path, bytes]) => [path, decoder.decode(bytes)]));
}

async function readZipFiles(
  buffer: ArrayBuffer,
  filter: (path: string) => boolean,
): Promise<Map<string, Uint8Array>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const results = new Map<string, Uint8Array>();

  // Locate End of Central Directory record (0x06054b50) scanning backwards
  const minEocdOffset = Math.max(0, bytes.length - 65_557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minEocdOffset; i--) {
    if (
      bytes[i] === 0x50
      && bytes[i + 1] === 0x4b
      && bytes[i + 2] === 0x05
      && bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Not a valid Office Open XML (.docx / .pptx) archive.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);

  let ptr = centralDirOffset;
  for (let entryIdx = 0; entryIdx < totalEntries && ptr + 46 <= bytes.length; entryIdx++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;

    const compressionMethod = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const nameBytes = bytes.subarray(ptr + 46, ptr + 46 + nameLen);
    const filePath = decoder.decode(nameBytes);
    ptr += 46 + nameLen + extraLen + commentLen;

    if (!filter(filePath)) continue;
    if (localHeaderOffset + 30 > bytes.length) continue;
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) continue;

    const rawSlice = bytes.subarray(dataStart, dataEnd);
    try {
      if (compressionMethod === 0) {
        results.set(filePath, rawSlice);
      } else if (compressionMethod === 8) {
        results.set(filePath, await inflateRawBytes(rawSlice));
      }
    } catch {
      // Skip corrupted individual XML part and continue extracting remaining parts
    }
  }

  return results;
}

/**
 * Paragraph- and table-aware OOXML text extractor.
 * Concatenates runs inside the SAME paragraph directly (so words split across XML runs like "Py"+"thon" stay "Python"),
 * separates table cells with " | ", and preserves paragraph breaks cleanly.
 */
function extractXmlTextRuns(xml: string, textTag: 'a:t' | 'w:t', paraTag: 'a:p' | 'w:p'): string {
  const cellTag = textTag === 'a:t' ? 'a:tc' : 'w:tc';
  const rowTag = textTag === 'a:t' ? 'a:tr' : 'w:tr';

  // Preserve table row/cell structure cleanly before paragraph parsing
  const withTables = xml
    .replace(new RegExp(`</${cellTag}>`, 'g'), `</${paraTag}><${paraTag}><${textTag}> | </${textTag}></${paraTag}>`)
    .replace(new RegExp(`</${rowTag}>`, 'g'), `</${paraTag}>`);

  const paraRegex = new RegExp(`<${paraTag}(?:\\s[^>]*)?>([\\s\\S]*?)</${paraTag}>`, 'g');
  const runRegex = new RegExp(`<${textTag}(?:\\s[^>]*)?>([\\s\\S]*?)</${textTag}>|<a:br\\s*/>|<w:br(?:\\s[^>]*)?/>|<w:tab\\s*/>`, 'g');

  const lines: string[] = [];
  let pMatch: RegExpExecArray | null;
  while ((pMatch = paraRegex.exec(withTables)) !== null) {
    const inner = pMatch[1];
    let line = '';
    let rMatch: RegExpExecArray | null;
    runRegex.lastIndex = 0;
    while ((rMatch = runRegex.exec(inner)) !== null) {
      if (rMatch[1] !== undefined) {
        line += decodeXmlEntities(rMatch[1]);
      } else if (/tab/i.test(rMatch[0])) {
        line += ' ';
      } else {
        line += '\n';
      }
    }
    const cleaned = line
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s*\|\s*/g, ' | ')
      .replace(/^\|\s*|\s*\|$/g, '')
      .trim();
    if (cleaned) lines.push(cleaned);
  }

  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function extractPptxText(file: File, maxChars: number): Promise<string> {
  const buf = await file.arrayBuffer();
  const entries = await readZipEntries(
    buf,
    (p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p) || /^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(p),
  );

  const slideNums = Array.from(entries.keys())
    .map((p) => {
      const m = p.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return m ? parseInt(m[1], 10) : null;
    })
    .filter((n): n is number => n !== null)
    .sort((a, b) => a - b);

  const sections: string[] = [];
  let totalLen = 0;

  for (const num of slideNums) {
    if (totalLen >= maxChars) break;
    const slideXml = entries.get(`ppt/slides/slide${num}.xml`) ?? '';
    const notesXml = entries.get(`ppt/notesSlides/notesSlide${num}.xml`) ?? '';
    const slideText = extractXmlTextRuns(slideXml, 'a:t', 'a:p');
    const notesText = notesXml ? extractXmlTextRuns(notesXml, 'a:t', 'a:p') : '';

    const combined = [
      slideText ? `[Slide ${num}]\n${slideText}` : '',
      notesText && notesText.length > 5 ? `[Slide ${num} Notes] ${notesText}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    if (combined) {
      sections.push(combined);
      totalLen += combined.length;
    }
  }

  return sections.join('\n\n').slice(0, maxChars).trim();
}

/** Word keeps "Heading 2" as a style on the paragraph. As text it becomes "## ", so the chapters can still be seen. */
const markHeadings = (xml: string) => xml.replace(/<w:p\b[^>]*>(?:(?!<\/w:p>)[\s\S])*?<w:pStyle w:val="(?:Heading|Title)\s?(\d?)"\s*\/>(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/gi,
  (para, level: string) => para.replace(/<w:t(\s[^>]*)?>/, (tag) => `${tag}${'#'.repeat(Math.min(3, Number(level) || 1))} `));

async function extractDocxText(file: File, maxChars: number, preserveTables = false, headings = false): Promise<string> {
  const buf = await file.arrayBuffer();
  const entries = await readZipEntries(
    buf,
    (p) => p === 'word/document.xml' || /^word\/header\d*\.xml$/i.test(p),
  );

  const found = entries.get('word/document.xml') ?? '';
  if (!found) return '';
  const mainXml = headings ? markHeadings(found) : found;

  if (preserveTables) {
    // Keep every Word table row (<w:tr>) on ONE tab-separated line so tabular registers stay intact
    // A merged cell takes up all its columns, and a class merged down belongs to every row beside it
    let above: string[] = [];
    const withTableRows = mainXml.replace(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/gi, (_, rowXml: string) => {
      const cells: string[] = [];
      const cellRegex = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/gi;
      let cm: RegExpExecArray | null;
      while ((cm = cellRegex.exec(rowXml)) !== null) {
        const down = cm[1].match(/<w:vMerge\b([^>]*)\/?>/i);
        const goesOn = down && !/restart/i.test(down[1]) && spreadsDown(above[cells.length] ?? '');
        const cellText = goesOn ? above[cells.length] : extractXmlTextRuns(cm[1], 'w:t', 'w:p').replace(/\s+/g, ' ').trim();
        // Blank cells keep their place, or the values after them slide into the wrong column
        cells.push(cellText || '—');
        const wide = Math.min(50, Number(cm[1].match(/<w:gridSpan\b[^>]*w:val="(\d+)"/i)?.[1]) || 1);
        for (let i = 1; i < wide; i += 1) cells.push('—');
      }
      above = cells;
      if (cells.length === 0) return '';
      return `<w:p><w:r><w:t>${cells.join('\t').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</w:t></w:r></w:p>`;
    });
    return extractXmlTextRuns(withTableRows, 'w:t', 'w:p').slice(0, maxChars).trim();
  }

  return extractXmlTextRuns(mainXml, 'w:t', 'w:p').slice(0, maxChars).trim();
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

async function extractXlsxText(file: File, maxChars: number): Promise<string> {
  const buf = await file.arrayBuffer();
  const entries = await readZipEntries(
    buf,
    (p) =>
      p === 'xl/sharedStrings.xml' ||
      p === 'xl/workbook.xml' ||
      p === 'xl/_rels/workbook.xml.rels' ||
      p === 'xl/styles.xml' ||
      /^xl\/worksheets\/sheet\d+\.xml$/i.test(p),
  );

  // Parse shared strings table
  const sharedStrings: string[] = [];
  const ssXml = entries.get('xl/sharedStrings.xml') ?? '';
  if (ssXml) {
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
    let m: RegExpExecArray | null;
    while ((m = siRegex.exec(ssXml)) !== null) {
      const tMatches = m[1].match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi) ?? [];
      const combined = tMatches
        .map((t) => decodeXmlEntities(t.replace(/^<t(?:\s[^>]*)?>/i, '').replace(/<\/t>$/i, '')))
        .join('');
      sharedStrings.push(combined);
    }
  }

  // Sheets in the order the workbook shows them, each matched to its own file; hidden ones are skipped
  const attr = (tag: string, name: string) => decodeXmlEntities(tag.match(new RegExp(`\\s${name}="([^"]*)"`, 'i'))?.[1] ?? '');
  const wbXml = entries.get('xl/workbook.xml') ?? '';
  const relTargets = new Map<string, string>();
  for (const m of (entries.get('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\b[^>]*>/gi)) {
    relTargets.set(attr(m[0], 'Id'), `xl/${attr(m[0], 'Target').replace(/^\/?xl\//, '')}`);
  }
  let sheets = Array.from(wbXml.matchAll(/<sheet\b[^>]*>/gi))
    .map((m) => ({ name: attr(m[0], 'name'), path: relTargets.get(attr(m[0], 'r:id')) ?? '', state: attr(m[0], 'state') }))
    .filter((s) => entries.has(s.path) && !/hidden/i.test(s.state));
  if (sheets.length === 0) {
    sheets = Array.from(entries.keys())
      .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((path, i) => ({ name: `Sheet ${i + 1}`, path, state: '' }));
  }

  // Excel keeps a date as a day count; the cell's style is what says it is a date
  const stylesXml = entries.get('xl/styles.xml') ?? '';
  const dateFormats = new Set(['14', '15', '16', '17', '22']);
  for (const m of stylesXml.matchAll(/<numFmt\b[^>]*>/gi)) {
    const code = attr(m[0], 'formatCode').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
    if (/[dy]/i.test(code)) dateFormats.add(attr(m[0], 'numFmtId'));
  }
  const cellXfs = stylesXml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/i)?.[1] ?? '';
  const isDateStyle = Array.from(cellXfs.matchAll(/<xf\b[^>]*>/gi)).map((m) => dateFormats.has(attr(m[0], 'numFmtId')));
  const uses1904 = /<workbookPr\b[^>]*date1904="(?:1|true)"/i.test(wbXml);

  const sections: string[] = [];
  let totalLen = 0;

  for (const sheet of sheets) {
    if (totalLen >= maxChars) break;
    const xml = entries.get(sheet.path) ?? '';
    const sheetTitle = sheet.name;
    const rowLines: string[] = [];
    // A class merged down several rows is stored only in the first of them
    const merged = Array.from(xml.matchAll(/<mergeCell\b[^>]*ref="([A-Z]+)(\d+):[A-Z]+(\d+)"/gi)).map((m) => ({ col: colRefToIndex(m[1]), from: Number(m[2]), to: Number(m[3]), value: '' })).filter((m) => m.to > m.from);

    // An empty row or cell closes itself (<c r="B2"/>) and must not swallow the one after it
    const rowRegex = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/gi;
    let rm: RegExpExecArray | null;
    while ((rm = rowRegex.exec(xml)) !== null) {
      const cellsMap: string[] = [];
      const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi;
      let cm: RegExpExecArray | null;
      while ((cm = cellRegex.exec(rm[1] ?? '')) !== null) {
        const attrs = cm[1];
        const inner = cm[2] ?? '';
        const refMatch = attrs.match(/\br="([A-Z]+\d+)"/i);
        const typeMatch = attrs.match(/\bt="([^"]+)"/i);
        const colIdx = refMatch ? colRefToIndex(refMatch[1]) : cellsMap.length;
        const cType = typeMatch ? typeMatch[1] : '';

        let val = '';
        if (cType === 's') {
          const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/i);
          const ssIdx = vMatch ? parseInt(vMatch[1].trim(), 10) : -1;
          val = ssIdx >= 0 && ssIdx < sharedStrings.length ? sharedStrings[ssIdx] : '';
        } else if (cType === 'inlineStr') {
          const tMatches = inner.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi) ?? [];
          val = tMatches
            .map((t) => decodeXmlEntities(t.replace(/^<t(?:\s[^>]*)?>/i, '').replace(/<\/t>$/i, '')))
            .join('');
        } else {
          const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/i);
          val = vMatch ? decodeXmlEntities(vMatch[1].trim()) : '';
          const day = Number(val);
          if (!cType && val && isDateStyle[Number(attrs.match(/\bs="(\d+)"/)?.[1] ?? -1)] && day > 20_000 && day < 80_000) {
            val = new Date((Math.floor(day) + (uses1904 ? 1462 : 0) - 25_569) * 86_400_000).toISOString().slice(0, 10);
          }
        }

        while (cellsMap.length < colIdx) cellsMap.push('');
        cellsMap[colIdx] = val.replace(/\s+/g, ' ').trim();
      }

      const rowNumber = Number(rm[0].match(/^<row\b[^>]*\br="(\d+)"/i)?.[1]);
      if (cellsMap.some((c) => c.length > 0)) for (const cell of merged) {
        if (rowNumber === cell.from && spreadsDown(cellsMap[cell.col] ?? '')) cell.value = cellsMap[cell.col];
        else if (cell.value && rowNumber > cell.from && rowNumber <= cell.to && !cellsMap[cell.col]) {
          while (cellsMap.length < cell.col) cellsMap.push('');
          cellsMap[cell.col] = cell.value;
        }
      }

      if (cellsMap.some((c) => c.length > 0)) {
        rowLines.push(cellsMap.join('\t'));
      }
    }

    if (rowLines.length > 0) {
      const block = `[Sheet: ${sheetTitle}]\n${rowLines.join('\n')}`;
      sections.push(block);
      totalLen += block.length;
    }
  }

  return sections.join('\n\n').slice(0, maxChars).trim();
}

function stripRtf(raw: string): string {
  return raw
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\tab/g, ' ')
    // Curly quotes and accents are kept as numbers in this kind of file.
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, code: string) => new TextDecoder('windows-1252').decode(new Uint8Array([parseInt(code, 16)])))
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripHtmlToStructuredText(html: string): string {
  return decodeXmlEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, ' ')
      .replace(/<xml\b[^>]*>[\s\S]*?<\/xml>/gi, ' ')
      .replace(/<\/(?:td|th)>/gi, '\t')
      .replace(/<\/(?:tr|p|div|li|h[1-6])>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Best-effort readable text recovery for legacy binary .doc / .ppt files (OLE2).
 * Also cleanly handles HTML-based Word (.doc) files by stripping <style>/<head> and converting tables to TSV.
 */
async function extractLegacyOfficeBinaryText(file: File, maxChars: number): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);

  // First check if the file is actually an HTML-based Word (.doc) document (very common from web exports)
  const headProbe = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, Math.min(bytes.length, 2048)));
  if (/(?:<!doctype\s+html|<html\b|<table\b|<style\b|urn:schemas-microsoft-com:office:word)/i.test(headProbe)) {
    const fullHtml = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const cleaned = stripHtmlToStructuredText(fullHtml);
    if (cleaned.length >= 20) return cleaned.slice(0, maxChars).trim();
  }

  // Next check if the file is actually an OOXML zip renamed as .doc/.ppt
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const kind = detectDocumentKind(file);
    try {
      const zipText = kind === 'ppt'
        ? await extractPptxText(file, maxChars)
        : await extractDocxText(file, maxChars);
      if (zipText.length >= 40) return zipText;
    } catch {
      // Fall through to binary recovery
    }
  }

  // Pass 1: UTF-16LE runs (PowerPoint & Word binary text streams)
  const utf16Chunks: string[] = [];
  let current = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const lo = bytes[i];
    const hi = bytes[i + 1];
    const code = lo | (hi << 8);
    if ((code >= 32 && code <= 126) || code === 10 || code === 13 || code === 9) {
      current += code === 13 ? '\n' : String.fromCharCode(code);
    } else {
      if (current.trim().length >= 20 && /[a-zA-Z]{3,}/.test(current)) {
        utf16Chunks.push(current.trim());
      }
      current = '';
    }
  }
  if (current.trim().length >= 20 && /[a-zA-Z]{3,}/.test(current)) {
    utf16Chunks.push(current.trim());
  }

  const filterNoise = (lines: string[]) =>
    lines
      .filter((s) => !/^(Root Entry|WordDocument|PowerPoint Document|Current User|SummaryInformation|Microsoft|Times New Roman|Calibri|Arial|Normal|Heading \d)$/i.test(s))
      .filter((s) => (s.match(/[a-zA-Z0-9\s.,?!:;'"()\-/%]/g)?.length ?? 0) / Math.max(1, s.length) > 0.85);

  const cleanUtf16 = filterNoise(utf16Chunks).join('\n').trim();
  if (cleanUtf16.length >= 120) {
    return cleanUtf16.slice(0, maxChars).trim();
  }

  // Pass 2: ASCII printable runs
  const asciiChunks: string[] = [];
  let asc = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if ((b >= 32 && b <= 126) || b === 10 || b === 13 || b === 9) {
      asc += b === 13 ? '\n' : String.fromCharCode(b);
    } else {
      if (asc.trim().length >= 24 && /[a-zA-Z]{3,}\s+[a-zA-Z]{2,}/.test(asc)) {
        asciiChunks.push(asc.trim());
      }
      asc = '';
    }
  }
  if (asc.trim().length >= 24 && /[a-zA-Z]{3,}\s+[a-zA-Z]{2,}/.test(asc)) {
    asciiChunks.push(asc.trim());
  }

  return filterNoise(asciiChunks).join('\n').slice(0, maxChars).trim();
}

/**
 * Normalizes raw PDF / PPTX / DOCX / OCR extracted text into clean, formal academic prose:
 * - Rejoins hyphenated words split across PDF lines ("pro-\ngramming" -> "programming")
 * - Replaces stray PDF/Word bullet glyphs with formal Markdown bullets ("- ")
 * - Strips noisy standalone page-number footers ("Page 2 of 10", "- 4 -")
 * - Rejoins broken mid-sentence line wraps while preserving headings, [Page]/[Slide] markers,
 *   numbered questions, options (A.-D.), sub-parts ((a)-(d)), bullets, and code lines.
 */
export function normalizeExtractedAcademicText(raw: string): string {
  if (!raw) return '';
  const text = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    // Rejoin words broken by PDF line-end hyphens
    .replace(/([A-Za-z])-\n([a-z])/g, '$1$2')
    // Normalize stray Office/PDF bullet symbols to formal "- "
    .replace(/^[ \t]*[•▪➢➤●◦‣⁃]\s*/gm, '- ')
    // Collapse runs of spaces/tabs inside lines (keep leading indentation for code)
    .replace(/([^\s])[ \t]{2,}/g, '$1 ');

  const rawLines = text.split('\n');
  const out: string[] = [];

  const isStructuralLine = (line: string): boolean => {
    const t = line.trim();
    if (!t) return true;
    return (
      /^\[(?:Page|Slide)\s+\d+\]/i.test(t)
      || /^(?:SECTION|PART|CHAPTER|UNIT|TOPIC|MODULE|WEEK)\b/i.test(t)
      || /^(?:ANSWER\s+KEY|MARKING\s+(?:GUIDE|SCHEME)|SOLUTIONS)\b/i.test(t)
      || /^(?:Q(?:uestion)?\s*\d+|(?:\(\d+\)|\d+[\.\)\-])\s+)/i.test(t)
      || /^(?:\*?(?:\([A-Fa-f]\)|[A-Fa-f][\.\)\:])\s+)/.test(t)
      || /^(?:\([a-z]|[ivx]+\)|[ivx]+\.)\s+/i.test(t)
      || /^[-*#>`]/.test(t)
      || /^\s{2,}\S/.test(line)
      || /(?:def\s+\w+|function\s+\w+|const\s+\w+|let\s+\w+|var\s+\w+|class\s+\w+|SELECT\s+|CREATE\s+TABLE|print\s*\(|console\.log|<\/?[a-z])/i.test(t)
    );
  };

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    // Skip standalone noisy page-number footers
    if (/^(?:page\s+\d+(?:\s*(?:of|\/)\s*\d+)?|[-–—]\s*\d+\s*[-–—])$/i.test(trimmed)) {
      continue;
    }
    if (!trimmed) {
      if (out.length > 0 && out[out.length - 1] !== '') out.push('');
      continue;
    }

    const prev = out.length > 0 ? out[out.length - 1] : '';
    const canJoinToPrev =
      prev !== ''
      && !isStructuralLine(rawLine)
      && !isStructuralLine(prev)
      && !/[.!?:;)\]"]$/.test(prev.trim())
      && prev.trim().length < 140;

    if (canJoinToPrev) {
      out[out.length - 1] = `${prev.trim()} ${trimmed}`;
    } else {
      out.push(trimmed);
    }
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function extractDocumentText(
  file: File,
  maxChars = 28_000,
  onProgress?: (msg: string) => void,
  options?: { preserveLines?: boolean; /** Mark the headings of a Word file with #, so its chapters can be told apart. */ headings?: boolean },
): Promise<{ kind: SupportedDocumentKind; text: string }> {
  const kind = detectDocumentKind(file);
  const lower = file.name.toLowerCase();
  const preserveLines = Boolean(options?.preserveLines);
  const finalize = (raw: string) =>
    (preserveLines ? raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim() : normalizeExtractedAcademicText(raw)).slice(0, maxChars);

  if (kind === 'txt') {
    onProgress?.(`Reading ${file.name}…`);
    const raw = await file.text();
    const cleaned = finalize(lower.endsWith('.rtf') ? stripRtf(raw) : raw);
    return { kind, text: cleaned.trim() };
  }

  if (kind === 'xlsx') {
    onProgress?.(`Reading Excel workbook ${file.name}…`);
    const rawText = await extractXlsxText(file, maxChars);
    return { kind, text: rawText.slice(0, maxChars) };
  }

  if (kind === 'pdf') {
    onProgress?.(`Extracting text from ${file.name}…`);
    const rawText = await extractPdfText(file, maxChars, onProgress);
    return { kind, text: finalize(rawText) };
  }

  if (kind === 'pptx') {
    onProgress?.(`Reading slides from ${file.name}…`);
    const rawText = await withPictures(file, await extractPptxText(file, maxChars), 'ppt/media/', onProgress);
    return { kind, text: finalize(rawText) };
  }

  if (kind === 'image') {
    onProgress?.(`Reading the picture ${file.name}…`);
    const [words] = await readPictures(1, () => compressImageToDataUrl(file, 1900).then((image) => image || null));
    const text = finalize(words);
    return { kind, text: text ? `[Page 1]\n${text}` : '' };
  }

  if (kind === 'docx') {
    onProgress?.(`Reading Word document ${file.name}…`);
    const rawText = await withPictures(file, await extractDocxText(file, maxChars, preserveLines, Boolean(options?.headings)), 'word/media/', onProgress);
    return { kind, text: finalize(rawText) };
  }

  // Legacy .doc / .ppt
  onProgress?.(`Extracting text from ${file.name}…`);
  const rawText = await extractLegacyOfficeBinaryText(file, maxChars);
  return { kind, text: finalize(rawText) };
}

/** A Word or PowerPoint file made of scanned pages has hardly any words of its own. Its pictures are read instead. */
async function withPictures(file: File, words: string, folder: string, onProgress?: (msg: string) => void): Promise<string> {
  if (words.replace(/\[Slide \d+\]/g, '').trim().length >= 200) return words;
  const pictures = await readZipFiles(await file.arrayBuffer(), (path) => path.startsWith(folder) && /\.(png|jpe?g|webp)$/i.test(path)).catch(() => new Map<string, Uint8Array>());
  // A logo or an icon is small. A page is not.
  const pages = [...pictures].filter(([, bytes]) => bytes.length > 25_000).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).slice(0, 30);
  if (!pages.length) return words;
  let done = 0;
  const read = await readPictures(pages.length, async (at) => {
    onProgress?.(`Reading picture ${done += 1} of ${pages.length}…`);
    const [path, bytes] = pages[at];
    const type = /png$/i.test(path) ? 'image/png' : /webp$/i.test(path) ? 'image/webp' : 'image/jpeg';
    return (await compressImageToDataUrl(new File([new Uint8Array(bytes)], path, { type }), 1900)) || null;
  });
  return [words, ...read.map((text, at) => text && `[Page ${at + 1}]\n${text}`)].filter(Boolean).join('\n\n');
}

async function compressImageToDataUrl(file: File, maxDim = 1600): Promise<string> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return '';
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve('');
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        resolve('');
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(src);
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        } catch {
          resolve(src);
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Prepares any uploaded school finance file (Excel .xlsx, Word .docx, PDF, CSV, TXT,
 * or phone photo JPG/PNG/WEBP) for `/api/ai/finance-extract` with full table row
 * preservation and Vision AI image support.
 */
export async function prepareFinanceFilePayload(
  file: File,
  onProgress?: (msg: string) => void,
): Promise<{ name: string; text: string; imageDataUrl?: string; pageImages?: string[] }> {
  const kind = detectDocumentKind(file);
  const lower = file.name.toLowerCase();

  if (kind === 'image') {
    onProgress?.(`Preparing photo ${file.name} for Vision AI…`);
    const imageDataUrl = await compressImageToDataUrl(file, 1600);
    return { name: file.name, text: '', imageDataUrl: imageDataUrl || undefined };
  }

  const LIMIT = 200_000; // several thousand rows; the lists are read directly, not by AI

  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
    onProgress?.(`Reading ${file.name}…`);
    return { name: file.name, text: (await file.text()).trim().slice(0, LIMIT) };
  }

  if (lower.endsWith('.xls')) {
    onProgress?.(`Reading ${file.name}…`);
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (head[0] === 0x50 && head[1] === 0x4b) {
      // A new-style workbook with an old name
      return { name: file.name, text: await extractXlsxText(file, LIMIT) };
    }
    if (head[0] === 0xd0 && head[1] === 0xcf) {
      throw new Error('This is the old Excel format. Open it in Excel, choose Save As, pick .xlsx, and upload that.');
    }
    // Many school systems export a web table and call it .xls
    return { name: file.name, text: (await file.text()).trim().slice(0, LIMIT) };
  }

  if (kind === 'pdf') {
    onProgress?.(`Reading ${file.name}…`);
    const text = await extractPdfText(file, LIMIT, onProgress, { ocr: false });
    if (text.length >= 80) return { name: file.name, text };
    // Scanned: send each page as a picture, so rows stay rows
    const pageImages = await renderPdfPages(file, 12, onProgress);
    return { name: file.name, text: '', pageImages };
  }

  const extracted = await extractDocumentText(file, LIMIT, onProgress, { preserveLines: true });
  return { name: file.name, text: (extracted.text || '').trim() };
}

/**
 * Combines 1 or more selected source documents into a single clearly delimited
 * prompt payload with fair per-file character budgeting so no single file crowds out the rest.
 */
export function buildCombinedSourceMaterial(
  docs: ExtractedSourceDocument[],
  extraNotes?: string,
  maxTotalChars = 28_000,
): { combinedText: string; summaryLabel: string; selectedCount: number } {
  const active = docs.filter((d) => d.selected && d.text.trim().length > 0);
  const extra = (extraNotes ?? '').trim();

  if (active.length === 0) {
    return {
      combinedText: extra.slice(0, maxTotalChars),
      summaryLabel: extra ? 'Pasted Notes' : '',
      selectedCount: 0,
    };
  }

  const extraReserve = extra ? Math.min(4_000, extra.length) : 0;
  const budgetForDocs = Math.max(4_000, maxTotalChars - extraReserve);

  // Order files smartly: Question Papers first, Study Material next, Answer Keys last
  // (so trailing answer keys automatically pair with preceding question papers!)
  const roleOrder: Record<DocumentContentRole, number> = {
    question_paper: 0,
    study_material: 1,
    answer_key: 2,
  };
  const ordered = [...active].sort((a, b) => roleOrder[a.role] - roleOrder[b.role]);
  const perDocBudget = Math.floor(budgetForDocs / ordered.length);

  const sections = ordered.map((doc, idx) => {
    const snippet = doc.text.slice(0, perDocBudget).trim();
    if (doc.role === 'answer_key') {
      return `=== ANSWER KEY (${doc.kind.toUpperCase()}): ${doc.name} ===\nANSWER KEY:\n${snippet}`;
    }
    const roleTag = doc.role === 'question_paper' ? 'QUESTION PAPER' : 'STUDY MATERIAL';
    return `=== SOURCE FILE ${idx + 1} [${roleTag} · ${doc.kind.toUpperCase()}]: ${doc.name} ===\n${snippet}`;
  });

  if (extra) {
    sections.push(`=== ADDITIONAL TEACHER NOTES ===\n${extra.slice(0, extraReserve)}`);
  }

  const summaryLabel = active.length === 1
    ? active[0].name
    : `${active.length} combined files (${active.map((d) => d.name).join(', ').slice(0, 80)})`;

  return {
    combinedText: sections.join('\n\n'),
    summaryLabel,
    selectedCount: active.length,
  };
}
