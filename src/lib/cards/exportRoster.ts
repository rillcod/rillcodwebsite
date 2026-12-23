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

export type RosterClassGroup = {
  className: string;
  rows: StudentRosterRow[];
};

export type RosterSectionGroup = {
  sectionName: string;
  className: string;
  rows: StudentRosterRow[];
};

export type RosterPdfGroup = {
  label: string;
  subtitle?: string;
  rows: StudentRosterRow[];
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

/** Short section label for compact roster table cells (single line). */
export function formatRosterSectionDisplay(raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s || s.includes('No Section')) return '—';
  if (s.includes(' · ')) {
    const parts = s.split(' · ').map((p) => p.trim()).filter(Boolean);
    const last = parts[parts.length - 1] || s;
    const letter = last.match(/^([A-D])$/i) || last.match(/Section\s*([A-D0-9]+)/i) || last.match(/\b([A-D])\b/i);
    if (letter) return letter[1].toUpperCase();
    if (last.length <= 10) return last;
    return `${last.slice(0, 9)}…`;
  }
  const compact = s.match(/^(?:Section\s*)?([A-D0-9]+)$/i);
  if (compact) return compact[1].toUpperCase();
  if (s.length > 12) return `${s.slice(0, 11)}…`;
  return s;
}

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

/** Name + class + RC number rows for teachers / parent distribution. */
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
      const sectionCmp = compareSectionNames(a.section || 'zzz', b.section || 'zzz');
      if (sectionCmp !== 0) return sectionCmp;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
}

export function groupRosterRowsByClass(rows: StudentRosterRow[]): Map<string, StudentRosterRow[]> {
  const map = new Map<string, StudentRosterRow[]>();
  rows.forEach((row) => {
    const key = row.className || '— No Class —';
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(row);
  });
  return map;
}

/** One group per class (grade) — used for roster PDFs and Card Studio roster view. */
export function buildRosterClassGroups(rows: StudentRosterRow[]): RosterClassGroup[] {
  return Array.from(groupRosterRowsByClass(rows).entries())
    .sort(([a], [b]) => compareClassNames(a, b))
    .map(([className, classRows]) => ({ className, rows: classRows }));
}

/** Section groups within each class — for section-specific teacher handouts. */
export function buildRosterSectionGroups(rows: StudentRosterRow[]): RosterSectionGroup[] {
  const map = new Map<string, StudentRosterRow[]>();
  rows.forEach((row) => {
    const key = `${row.className || '— No Class —'}\0${row.section || '— No Section —'}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(row);
  });
  return Array.from(map.entries())
    .map(([key, sectionRows]) => {
      const [className, sectionName] = key.split('\0');
      return { className, sectionName, rows: sectionRows };
    })
    .sort((a, b) => {
      const cc = compareClassNames(a.className, b.className);
      if (cc !== 0) return cc;
      return compareSectionNames(a.sectionName, b.sectionName);
    });
}

export function buildRosterPdfGroups(
  rows: StudentRosterRow[],
  mode: 'class' | 'section' = 'class',
): RosterPdfGroup[] {
  if (mode === 'section') {
    return buildRosterSectionGroups(rows).map((g) => ({
      label: g.sectionName,
      subtitle: g.className,
      rows: g.rows,
    }));
  }
  return buildRosterClassGroups(rows).map((g) => ({
    label: g.className,
    rows: g.rows,
  }));
}

export type StudentRosterPdfOptions = {
  title: string;
  filename?: string;
  /** save = download file; print = open PDF in new tab for printing */
  mode?: 'save' | 'print';
  orgName?: string;
  orgWebsite?: string;
  accentColor?: string;
  /** Site origin for logo fetch (browser PDF export). */
  origin?: string;
  /** @deprecated Prefer pdfGroups */
  classGroups?: RosterClassGroup[];
  pdfGroups?: RosterPdfGroup[];
  /** How to split pages when pdfGroups/classGroups not provided. */
  groupMode?: 'class' | 'section';
};

const DEFAULT_ACCENT = '#1A3A8F';
const RESULT_CHECK_URL = 'www.rillcod.com/result-check';
type Rgb = [number, number, number];
const INK: Rgb = [17, 24, 39];
const MUTED: Rgb = [75, 85, 99];
const RULE: Rgb = [156, 163, 175];
const HAIRLINE: Rgb = [220, 224, 230];
const SHADE: Rgb = [243, 244, 246];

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

type RosterEntry = { section: string } | { row: StudentRosterRow; number: number };

const cleanSection = (raw: string) => (raw && !raw.includes('No Section') ? raw.trim() : '');

/** Names in order, with a small heading wherever a class holds more than one section. */
function rosterEntries(group: RosterPdfGroup): { entries: RosterEntry[]; title: string } {
  const sections = new Set(group.rows.map((r) => cleanSection(r.section)));
  const split = !group.subtitle && sections.size > 1;
  const entries: RosterEntry[] = [];
  let current: string | null = null;
  group.rows.forEach((row, i) => {
    const section = cleanSection(row.section);
    if (split && section !== current) { entries.push({ section: section || 'No class assigned' }); current = section; }
    entries.push({ row, number: i + 1 });
  });
  const only = split ? '' : group.subtitle ? cleanSection(group.label) : [...sections][0] ?? '';
  const main = group.subtitle || group.label;
  const title = !only ? main : only.toLowerCase().includes(main.toLowerCase()) ? only : `${main} · ${only}`;
  return { entries, title };
}

/** Compact A4 class list: name and RC number, two columns, short classes sharing a sheet. */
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

    const groups = options.pdfGroups?.length ? options.pdfGroups
      : options.classGroups?.length ? options.classGroups.map((g) => ({ label: g.className, rows: g.rows }))
        : buildRosterPdfGroups(rows, options.groupMode ?? 'class');
    const lists = groups.filter((g) => g.rows.length > 0).map((group) => ({ group, ...rosterEntries(group) }));
    const { parts, pages } = planRosterPages(lists.map((l) => l.entries.length));

    const drawPageFrame = (page: number) => {
      doc.setFillColor(...accent);
      doc.rect(M, 7, contentW, 0.8, 'F');
      const logoH = 10;
      // Ships with the app: printing must not wait for a network image.
      try { doc.addImage(ROSTER_EMBEDDED_LOGO_DATA_URL, 'PNG', M, 9, logoH * ROSTER_LOGO_ASPECT, logoH); } catch { /* text below is enough */ }
      const textX = M + logoH * ROSTER_LOGO_ASPECT + 3;
      doc.setTextColor(...INK);
      doc.setFont('helvetica', 'bold');
      drawFitted(doc, options.title || 'Class list', textX, 13.5, contentW - 60, 11, 8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...MUTED);
      drawFitted(doc, `${org} · ${site}`, textX, 17.8, contentW - 60, 8, 7);
      doc.setFontSize(8);
      doc.text(dateStr, W - M, 13.5, { align: 'right' });
      doc.text(`Page ${page} of ${pages}`, W - M, 17.8, { align: 'right' });
      doc.setFontSize(7);
      doc.text(ROSTER_LEGACY_NOTE, M, 291);
    };

    const gutter = 6;
    const colW = (contentW - gutter) / 2;
    const numW = 8;
    const codeW = 30;
    let drawn = 0;
    parts.forEach((part, partIndex) => {
      if (part.page > drawn) {
        if (drawn > 0) doc.addPage();
        drawn = part.page;
        drawPageFrame(part.page);
      } else {
        // Same sheet as the class above: mark where to cut.
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.2);
        doc.setLineDashPattern([1.5, 1.5], 0);
        doc.line(M, part.y - ROSTER_BLOCK.gap / 2, W - M, part.y - ROSTER_BLOCK.gap / 2);
        doc.setLineDashPattern([], 0);
      }
      const { group, entries, title } = lists[part.group];
      const continued = partIndex > 0 && parts[partIndex - 1].group === part.group;
      let y = part.y;

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...accent);
      drawFitted(doc, `${title}${continued ? ' (continued)' : ''}`, M, y + 5, contentW - 35, 12, 9);
      doc.setTextColor(...INK);
      doc.setFontSize(9);
      doc.text(`${group.rows.length} student${group.rows.length === 1 ? '' : 's'}`, W - M, y + 5, { align: 'right' });
      y += ROSTER_BLOCK.title;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(`Parents: open ${RESULT_CHECK_URL}, enter your child's RC number, then the 6-digit code sent to your email.`, M, y + 2.8);
      y += ROSTER_BLOCK.guide;

      const slice = entries.slice(part.start, part.end);
      const columns = [slice.slice(0, part.lines), slice.slice(part.lines)];
      columns.forEach((column, c) => {
        if (column.length === 0) return;
        const x = M + c * (colW + gutter);
        doc.setFillColor(...SHADE);
        doc.rect(x, y, colW, ROSTER_BLOCK.head, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(...MUTED);
        doc.text('#', x + numW - 2, y + 3.5, { align: 'right' });
        doc.text('Student', x + numW + 1, y + 3.5);
        doc.text('RC number', x + colW - codeW / 2, y + 3.5, { align: 'center' });

        column.forEach((entry, i) => {
          const top = y + ROSTER_BLOCK.head + i * ROSTER_BLOCK.line;
          const base = top + 4.2;
          if ('section' in entry) {
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(...accent);
            drawFitted(doc, entry.section, x + 1, base, colW - 2, 8.5, 7);
          } else {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            doc.setTextColor(...MUTED);
            doc.text(String(entry.number), x + numW - 2, base, { align: 'right' });
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(...INK);
            drawFitted(doc, entry.row.name, x + numW + 1, base, colW - numW - codeW - 2, 9.5, 7);
            doc.setFont('courier', 'bold');
            doc.setFontSize(10);
            doc.text(entry.row.rcDisplay, x + colW - codeW / 2, base, { align: 'center' });
          }
          doc.setDrawColor(...HAIRLINE);
          doc.setLineWidth(0.15);
          doc.line(x, top + ROSTER_BLOCK.line, x + colW, top + ROSTER_BLOCK.line);
        });
      });

      if (part.last) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(...INK);
        doc.text(`${ROSTER_SIGNATURE_LABEL}: ______________________________    Date: ______________`, M, y + ROSTER_BLOCK.head + part.lines * ROSTER_BLOCK.line + 7.5);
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
