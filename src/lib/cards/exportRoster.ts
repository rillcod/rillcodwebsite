import { accessCardCodeForStudent, formatAccessCardCodeDisplay } from '@/lib/access-card-code';
import { ROSTER_EMBEDDED_LOGO_DATA_URL, ROSTER_LOGO_ASPECT } from '@/lib/cards/rosterBrandLogo';
import { planRosterPages, ROSTER_BLOCK, ROSTER_PAGE } from '@/lib/cards/roster-layout';
import { parseGrade } from '@/lib/classes/naming';
import type jsPDF from 'jspdf';

export type StudentRosterRow = {
  name: string;
  className: string;
  section: string;
  rcNumber: string;
  rcDisplay: string;
  resultCheckUrl: string;
};

export type StudentRosterInput = {
  id: string;
  name: string;
  gradeLevel?: string | null;
  sectionClass?: string | null;
  roleLabel?: string;
};

/** Shared copy for Card Studio roster UI and exported PDFs. */
export const ROSTER_EDUCATOR_HEADING = 'For educator in charge';
export const ROSTER_PARENT_HEADING = 'For parents / guardians';
export const ROSTER_EDUCATOR_NOTE =
  'For the educator in charge of this class. Share this list with parents — they check results on their own.';

export const ROSTER_EDUCATOR_STEPS = [
  'Share in the class WhatsApp group, or print and send home.',
  'Each parent finds their child\'s RC number in the list below.',
  'Parents open rillcod.com/result-check on their phone to view the coding report.',
] as const;

/** @deprecated Use ROSTER_EDUCATOR_STEPS */
export const ROSTER_TEACHER_STEPS = ROSTER_EDUCATOR_STEPS;

export const ROSTER_PARENT_STEPS = [
  'Open rillcod.com/result-check on your phone.',
  'Enter your child\'s RC number from this school list (8 digits on new cards; letters on older cards).',
  'Enter your name, email, and phone — then the 6-digit code sent to your email.',
  'The coding report opens on the same page. Portal login details are emailed to you.',
] as const;

export const ROSTER_SIGNATURE_LABEL = 'Educator in charge signature';

export const ROSTER_LEGACY_NOTE =
  'Older access cards may show letter codes (e.g. RC-AB12-CD34) or work by QR scan only — all formats are accepted.';

function gradeSortKey(raw: string): number {
  const s = raw.trim();
  if (!s || s.includes('No Class')) return 9999;
  const g = parseGrade(s);
  if (!g) return 8500;
  const lvl = g.lvl === 'JS' ? 'JSS' : g.lvl === 'SSS' ? 'SS' : g.lvl;
  const band: Record<string, number> = { Nursery: 0, Basic: 100, Year: 180, JSS: 200, SS: 300 };
  return (band[lvl] ?? 400) + g.n;
}

/** Sort class names (Nursery → Basic → JSS → SS) with numeric grade order. */
export function compareClassNames(a: string, b: string): number {
  const ra = gradeSortKey(a);
  const rb = gradeSortKey(b);
  if (ra !== rb) return ra - rb;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** Sort section names (A, B, C… or numeric sections) naturally. */
export function compareSectionNames(a: string, b: string): number {
  const rank = (raw: string) => {
    const s = raw.trim();
    if (!s || s.includes('No Section')) return 9999;
    const letter = s.match(/^([A-D])$/i) || s.match(/\b([A-D])$/i);
    if (letter) return letter[1].toUpperCase().charCodeAt(0) - 65;
    const num = s.match(/(\d+)/);
    if (num) return 100 + parseInt(num[1], 10);
    return 500;
  };
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** Name, class and RC number, by class and then by name. */
export function buildStudentRosterRows(
  records: StudentRosterInput[],
  origin = 'https://www.rillcod.com',
): StudentRosterRow[] {
  const base = origin.replace(/\/$/, '');
  return records
    .filter((r) => !r.roleLabel || r.roleLabel === 'Student')
    .map((r) => {
      const rc = accessCardCodeForStudent(r.id);
      const display = formatAccessCardCodeDisplay(rc);
      return {
        name: r.name,
        className: r.gradeLevel || '',
        section: r.sectionClass || '',
        rcNumber: rc.replace(/^RC-/, ''),
        rcDisplay: display,
        resultCheckUrl: `${base}/result-check/${encodeURIComponent(rc)}`,
      };
    })
    .filter((r) => r.rcNumber.length === 8)
    .sort((a, b) => {
      const classCmp = compareClassNames(a.className || 'zzz', b.className || 'zzz');
      if (classCmp !== 0) return classCmp;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
}

export type StudentRosterPdfOptions = {
  /** Whose list it is: the school. Classes are a column, never the heading. */
  title: string;
  filename?: string;
  /** The term, printed under CLASS LIST. */
  subtitle?: string;
  /** save = download file; print = open PDF in new tab for printing */
  mode?: 'save' | 'print';
  orgName?: string;
  orgWebsite?: string;
  accentColor?: string;
  /** Site origin for logo fetch (browser PDF export). */
  origin?: string;
};

const DEFAULT_ACCENT = '#1A3A8F';
const RESULT_CHECK_URL = 'www.rillcod.com/result-check';
type Rgb = [number, number, number];
const INK: Rgb = [17, 24, 39];
const MUTED: Rgb = [75, 85, 99];
const RULE: Rgb = [156, 163, 175];
const SHADE: Rgb = [243, 244, 246];
const STRIPE: Rgb = [248, 249, 251];

/** Clean website / URL for display on printed rosters. */
function formatWebsiteDisplay(raw: string | undefined | null): string {
  const s = String(raw || 'rillcod.com').trim()
    .replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '');
  if (!s) return 'rillcod.com';
  return s.includes('/') ? s : `www.${s}`;
}

function formatOrgDisplay(raw: string | undefined | null): string {
  return String(raw || 'Rillcod Technologies').trim() || 'Rillcod Technologies';
}

function hexToRgb(hex: string | undefined): Rgb {
  const h = String(hex || DEFAULT_ACCENT).replace('#', '').trim();
  if (h.length !== 6) return [26, 58, 143];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Letters on the brand colour: white, or black when a school picked a light colour. */
function inkOn([r, g, b]: Rgb): Rgb {
  const part = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b) > 0.3 ? INK : [255, 255, 255];
}

/** The PDF's built-in fonts have no dotted letters (ẹ, ọ, ṣ): print the plain letter, not a wrong symbol. */
function printable(value: string): string {
  return Array.from(String(value ?? '')).map((ch) => (ch.charCodeAt(0) < 256 || '–—…’‘“”•'.includes(ch)
    ? ch : ch.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))).join('');
}

/** Shrinks long text to fit, and only then shortens it. */
function drawFitted(doc: jsPDF, value: string, x: number, y: number, width: number, size: number, min: number) {
  let text = printable(value);
  let fontSize = size;
  doc.setFontSize(fontSize);
  while (fontSize > min && doc.getTextWidth(text) > width) { fontSize -= 0.5; doc.setFontSize(fontSize); }
  while (text.length > 3 && doc.getTextWidth(text) > width) text = `${text.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
  doc.text(text, x, y);
}

/** Branded A4 class list: one ruled table with the class beside each name. */
export async function downloadStudentRosterPdf(
  rows: StudentRosterRow[],
  options: StudentRosterPdfOptions,
): Promise<boolean> {
  if (!rows.length) return false;

  // Phones without a PDF viewer show a blank tab, so they get the file instead.
  const canShowPdf = typeof navigator === 'undefined' || navigator.pdfViewerEnabled !== false;
  // Open during the tap: opening after the imports below is blocked on phones.
  const preview = options.mode === 'print' && canShowPdf ? window.open('', '_blank') : null;
  if (preview) preview.document.body.textContent = 'Preparing your class list…';
  try {
    const { default: JsPDF } = await import('jspdf');
    const doc = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    const org = formatOrgDisplay(options.orgName);
    const site = formatWebsiteDisplay(options.orgWebsite);
    const accent = hexToRgb(options.accentColor);
    const dateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const { width: W, margin: M } = ROSTER_PAGE;
    const contentW = W - M * 2;

    doc.setProperties({ title: options.title || 'Class list', subject: 'Result access codes', author: org, creator: 'Rillcod Technologies' });

    const { parts, pages } = planRosterPages(rows.length);

    const drawPageFrame = (page: number) => {
      const logoH = 13;
      // Ships with the app: printing must not wait for a network image.
      try { doc.addImage(ROSTER_EMBEDDED_LOGO_DATA_URL, 'PNG', M, 8, logoH * ROSTER_LOGO_ASPECT, logoH); } catch { /* text below is enough */ }
      const textX = M + logoH * ROSTER_LOGO_ASPECT + 4;
      const half = W - M - textX;
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...INK);
      drawFitted(doc, org, textX, 13.5, half * 0.45, 13, 9);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...MUTED);
      drawFitted(doc, site, textX, 18.5, half * 0.45, 9, 7);
      const right = (value: string, y: number, size: number, min: number) => {
        const text = printable(value);
        let s = size;
        doc.setFontSize(s);
        while (s > min && doc.getTextWidth(text) > half * 0.55) { s -= 0.5; doc.setFontSize(s); }
        const lines = doc.splitTextToSize(text, half * 0.55) as string[];
        doc.text(lines.length > 1 ? `${lines[0].trimEnd()}…` : text, W - M, y, { align: 'right' });
      };
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...INK);
      right('CLASS LIST', 13.5, 14, 9);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...MUTED);
      right(options.subtitle || dateStr, 18.5, 9, 7);
      doc.setFillColor(...accent);
      doc.rect(M, 23.5, contentW, 1.2, 'F');
      doc.setFontSize(7.5);
      doc.text(ROSTER_LEGACY_NOTE, M, 291);
      doc.text(`Printed ${dateStr} · Page ${page} of ${pages}`, W - M, 291, { align: 'right' });
    };

    // No, name, class, card number, and a place for whoever collected it to sign.
    const cols = [10, 74, 32, 36, contentW - 152];
    const edges = cols.reduce<number[]>((all, w) => [...all, all[all.length - 1] + w], [M]);
    const middle = (i: number) => (edges[i] + edges[i + 1]) / 2;
    const onAccent = inkOn(accent);
    parts.forEach((part) => {
      if (part.page > 1) doc.addPage();
      drawPageFrame(part.page);
      let y: number = ROSTER_PAGE.top;

      doc.setFillColor(...accent);
      doc.rect(M, y, contentW, ROSTER_BLOCK.title, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...onAccent);
      drawFitted(doc, `${options.title || 'Class list'}${part.page > 1 ? ' (continued)' : ''}`, M + 3, y + 5.5, contentW - 40, 12, 9);
      doc.setFontSize(10);
      doc.text(`${rows.length} student${rows.length === 1 ? '' : 's'}`, W - M - 3, y + 5.5, { align: 'right' });
      y += ROSTER_BLOCK.title;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...MUTED);
      doc.text(`Parents: open ${RESULT_CHECK_URL}, enter your child's RC number, then the 6-digit code sent to your email.`, M, y + 3.8);
      y += ROSTER_BLOCK.guide;

      const tableTop = y;
      doc.setFillColor(...SHADE);
      doc.rect(M, y, contentW, ROSTER_BLOCK.head, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...INK);
      const headBase = y + 4.4;
      doc.text('No', middle(0), headBase, { align: 'center' });
      doc.text('Student name', edges[1] + 2, headBase);
      doc.text('Class', edges[2] + 2, headBase);
      doc.text('RC number', middle(3), headBase, { align: 'center' });
      doc.text('Collected by', edges[4] + 2, headBase);
      y += ROSTER_BLOCK.head;

      doc.setDrawColor(...RULE);
      doc.setLineWidth(0.2);
      const columnLines = (from: number, to: number) => { for (const x of edges.slice(1, -1)) doc.line(x, from, x, to); };
      columnLines(tableTop, y);
      rows.slice(part.start, part.end).forEach((row, i) => {
        const number = part.start + i + 1;
        const top = y + i * ROSTER_BLOCK.line;
        const base = top + 4.5;
        doc.line(M, top, W - M, top);
        if (number % 2 === 0) {
          doc.setFillColor(...STRIPE);
          doc.rect(M, top, contentW, ROSTER_BLOCK.line, 'FD');
        }
        columnLines(top, top + ROSTER_BLOCK.line);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(...MUTED);
        doc.text(String(number), middle(0), base, { align: 'center' });
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...INK);
        drawFitted(doc, row.name, edges[1] + 2, base, cols[1] - 4, 10, 7);
        doc.setFont('helvetica', 'normal');
        drawFitted(doc, row.className || row.section || '', edges[2] + 2, base, cols[2] - 4, 9.5, 6.5);
        doc.setFont('courier', 'bold');
        doc.setFontSize(11);
        doc.text(row.rcDisplay, middle(3), base, { align: 'center' });
      });
      const tableEnd = y + (part.end - part.start) * ROSTER_BLOCK.line;
      doc.setLineWidth(0.3);
      doc.rect(M, tableTop, contentW, tableEnd - tableTop);

      if (part.last) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(...INK);
        doc.text(`${ROSTER_SIGNATURE_LABEL}: ______________________________    Date: ______________`, M, tableEnd + 9);
      }
    });

    const slug = options.title.replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'roster';
    const filename = options.filename || `${slug}-${new Date().toISOString().slice(0, 10)}.pdf`;
    if (preview && !preview.closed) {
      doc.autoPrint();
      const blobUrl = URL.createObjectURL(doc.output('blob'));
      preview.location.replace(blobUrl);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 300_000);
      return true;
    }
    doc.save(filename);
    return true;
  } catch (error) {
    preview?.close();
    throw error;
  }
}
