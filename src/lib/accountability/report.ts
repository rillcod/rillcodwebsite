import { expected, inGroup, isLearner, shareOf } from './figures';
import type { ClassFigures, DraftPile, Figures, Person, SchoolFigures } from './types';
import { FLAG_LABEL, normalizeRole } from './types';

export type AccountabilityReportInput = {
  term: string;
  people: Person[];
  totals: Figures;
  schools: SchoolFigures[];
  classes: ClassFigures[];
  drafts: DraftPile[] | null;
  generatedBy?: string;
};

async function loadLogoDataUrl(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch('/images/logo.png', { cache: 'force-cache' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** The full report on paper. It is given the same counts the page shows and works out none of its own. */
export async function generateAccountabilityPdf(input: AccountabilityReportInput) {
  const [{ jsPDF }, autoTableMod, logoDataUrl] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    loadLogoDataUrl(),
  ]);
  const autoTable = autoTableMod.default;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;

  const f = input.totals;
  const here = inGroup(input.people, 'here');
  const teachers = input.people.filter((p) => normalizeRole(p.role) === 'teacher' && p.group === 'here');
  const reachPct = shareOf(f.reach, f);
  const publishedPct = expected(f) ? Math.round((f.published / expected(f)) * 100) : 0;

  const today = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  // Helper: Draw clean horizontal vector bar chart inside a bordered card
  const drawHorizontalBarChart = (
    title: string,
    bars: Array<{ label: string; pct: number; detail: string; rgb: [number, number, number] }>,
    startY: number,
  ): number => {
    const rowH = 9;
    const boxH = 12 + bars.length * rowH + 3;
    doc.setFillColor(249, 250, 251);
    doc.setDrawColor(229, 231, 235);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, startY, contentW, boxH, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(17, 24, 39);
    doc.text(title, margin + 4, startY + 6.5);

    const labelW = 46;
    const detailW = 34;
    const trackX = margin + 4 + labelW;
    const trackW = contentW - 8 - labelW - detailW - 2;

    bars.forEach((b, i) => {
      const ry = startY + 13 + i * rowH;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(55, 65, 81);
      const shortLabel = b.label.length > 26 ? `${b.label.slice(0, 25)}…` : b.label;
      doc.text(shortLabel, margin + 4, ry);

      // Background track
      doc.setFillColor(229, 231, 235);
      doc.roundedRect(trackX, ry - 3.2, trackW, 4, 1.2, 1.2, 'F');

      // Value bar
      const fillW = Math.max(1.5, (Math.min(100, Math.max(0, b.pct)) / 100) * trackW);
      doc.setFillColor(b.rgb[0], b.rgb[1], b.rgb[2]);
      doc.roundedRect(trackX, ry - 3.2, fillW, 4, 1.2, 1.2, 'F');

      // Right label
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(17, 24, 39);
      doc.text(b.detail, pageW - margin - 4, ry, { align: 'right' });
    });

    return startY + boxH + 6;
  };

  // ── PAGE 1: OFFICIAL RILLCOD TECHNOLOGIES LETTERHEAD & EXECUTIVE BRIEF ──
  doc.setFillColor(17, 24, 39);
  doc.roundedRect(margin, 10, contentW, 28, 2.5, 2.5, 'F');
  doc.setFillColor(249, 115, 22);
  doc.rect(margin, 10, contentW, 1.8, 'F');
  doc.setFillColor(220, 38, 38);
  doc.rect(margin, 36.8, contentW, 1.2, 'F');

  const textX = logoDataUrl ? margin + 20 : margin + 5;
  if (logoDataUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(margin + 4, 15.5, 13, 13, 2, 2, 'F');
    try {
      doc.addImage(logoDataUrl, 'PNG', margin + 5.2, 16.7, 10.6, 10.6);
    } catch {
      // Ignore image decode error
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(251, 146, 60);
  doc.text('Rillcod Technologies', textX, 17.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text('Accountability report', textX, 24.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(209, 213, 219);
  doc.text(`${input.term || 'This term'}, printed ${today}${input.generatedBy ? ` by ${input.generatedBy}` : ''}`, textX, 31.2);

  // Executive KPI Strip (4 cards)
  let y = 43;
  const kpiW = (contentW - 9) / 4;
  const kpis: Array<{ label: string; value: string; sub: string; rgb: [number, number, number] }> = [
    { label: 'Learners here', value: String(f.here), sub: `${f.check} not checked, ${f.left} left`, rgb: [17, 24, 39] },
    { label: 'Results published', value: `${f.published} of ${expected(f)}`, sub: `${f.waiting} not published, ${f.none} not written`, rgb: [17, 24, 39] },
    { label: 'Parents we can reach', value: `${f.reach} of ${f.here}`, sub: `${f.phone} phones, ${f.email} emails`, rgb: [17, 24, 39] },
    { label: 'Score', value: f.score === null ? 'None yet' : `${f.score}`, sub: 'Out of 100', rgb: f.score === null ? [17, 24, 39] : f.score >= 80 ? [4, 120, 87] : f.score >= 50 ? [180, 83, 9] : [185, 28, 28] },
  ];
  kpis.forEach((k, idx) => {
    const x = margin + idx * (kpiW + 3);
    doc.setFillColor(249, 250, 251);
    doc.setDrawColor(229, 231, 235);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, kpiW, 20, 2, 2, 'FD');
    doc.setFillColor(k.rgb[0], k.rgb[1], k.rgb[2]);
    doc.rect(x, y, kpiW, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(107, 114, 128);
    doc.text(k.label, x + 3, y + 6.2);
    doc.setFontSize(13.5);
    doc.setTextColor(k.rgb[0], k.rgb[1], k.rgb[2]);
    doc.text(k.value, x + 3, y + 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(107, 114, 128);
    doc.text(k.sub, x + 3, y + 17.5);
  });
  y += 25;

  // Embedded Vector Chart 1: Operational Health Pillars
  const barTone = (pct: number): [number, number, number] =>
    pct >= 80 ? [16, 185, 129] : pct >= 50 ? [245, 158, 11] : [220, 38, 38];
  y = drawHorizontalBarChart(
    `How the ${f.here} learners here this session stand`,
    [
      { label: 'In a class', pct: shareOf(f.placed, f), detail: `${f.placed} of ${f.here}`, rgb: barTone(shareOf(f.placed, f)) },
      { label: 'Result published', pct: publishedPct, detail: `${f.published} of ${expected(f)}`, rgb: barTone(publishedPct) },
      { label: 'Parent we can reach', pct: reachPct, detail: `${f.reach} of ${f.here}`, rgb: barTone(reachPct) },
    ],
    y,
  );

  const recommendations: string[] = [];
  if (f.check) recommendations.push(`Teachers to say which of ${f.check} learners from last session are still here.`);
  if (f.here > f.placed) recommendations.push(`Put ${f.here - f.placed} learners in a class.`);
  if (f.waiting) recommendations.push(`Publish ${f.waiting} results that are already written.`);
  if (f.none) recommendations.push(`Write results for ${f.none} learners who have none this term.`);
  if (f.here > f.reach) recommendations.push(`Get a phone number or email for the parents of ${f.here - f.reach} learners.`);
  if (recommendations.length === 0) recommendations.push('Nothing is waiting.');

  const recBoxH = 10 + recommendations.length * 5.2;
  doc.setFillColor(255, 247, 237);
  doc.setDrawColor(254, 215, 170);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y, contentW, recBoxH, 2, 2, 'FD');
  doc.setFillColor(249, 115, 22);
  doc.rect(margin, y, 2, recBoxH, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(154, 52, 18);
  doc.text('What to do next', margin + 5, y + 5.8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(31, 41, 55);
  recommendations.forEach((rec, idx) => {
    doc.text(`•  ${rec}`, margin + 5, y + 11 + idx * 5);
  });
  y += recBoxH + 7;

  const sectionHeading = (title: string) => {
    if (y > 245) {
      doc.addPage();
      y = 18;
    }
    doc.setFillColor(249, 115, 22);
    doc.rect(margin, y - 3.8, 2, 4.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(17, 24, 39);
    doc.text(title, margin + 4.5, y);
    y += 3;
  };

  const brandHeadStyles = { fillColor: [17, 24, 39] as [number, number, number], textColor: 255 };
  const accentHeadStyles = { fillColor: [194, 65, 12] as [number, number, number], textColor: 255 };

  const table = (title: string, head: string[], body: string[][], headStyles = brandHeadStyles) => {
    if (!body.length) return;
    sectionHeading(title);
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin, bottom: 16 },
      showHead: 'everyPage',
      head: [head],
      body,
      styles: { fontSize: 8.5, cellPadding: 1.9, textColor: [31, 41, 55] },
      headStyles,
      alternateRowStyles: { fillColor: [249, 250, 251] },
      rowPageBreak: 'avoid',
    });
    y = (doc as any).lastAutoTable.finalY + 9;
  };

  const partners = input.schools.filter((s) => s.kind !== 'prospect');
  table(`Schools (${partners.length})`, ['School', 'Here', 'Not checked', 'Left', 'Published', 'Not published', 'No result', 'Parents', 'Score'],
    partners.map((s) => [s.name, s.here, s.check, s.left, s.published, s.waiting, s.none, s.reach, s.score ?? '-'].map(String)));
  table(`Classes (${input.classes.length})`, ['Class', 'School', 'Teacher', 'Here', 'Not checked', 'Published', 'Not published', 'No result'],
    input.classes.map((c) => [c.name, c.school ?? '-', c.teacher ?? 'No teacher', c.here, c.check, c.published, c.waiting, c.none].map(String)));
  table(`Teachers (${teachers.length})`, ['Teacher', 'Email', 'Open classes', 'Learners here', 'Published', 'Not published', 'No result'],
    teachers.map((t) => {
      const own = input.classes.filter((c) => c.teacher === (t.full_name || t.email));
      const sum = (key: 'here' | 'published' | 'waiting' | 'none') => own.reduce((total, c) => total + c[key], 0);
      return [t.full_name ?? 'No name', t.email ?? '-', own.filter((c) => c.open).length, sum('here'), sum('published'), sum('waiting'), sum('none')].map(String);
    }));
  table('Results written but not published', ['Teacher', 'Term', 'Results', 'For learners not here now', 'Oldest, days'],
    (input.drafts ?? []).map((d) => [d.teacher, d.term, d.results, d.not_here, d.oldest_days ?? '-'].map(String)), accentHeadStyles);
  const wanting = here.filter((p) => (p.flags ?? []).length > 0)
    .sort((a, b) => (a.school_name ?? '').localeCompare(b.school_name ?? '') || (a.class_from_roster ?? '').localeCompare(b.class_from_roster ?? '') || (a.full_name ?? '').localeCompare(b.full_name ?? ''));
  table(`Learners with something missing (${wanting.length})`, ['Learner', 'School', 'Class', 'Missing'],
    wanting.map((p) => [p.full_name ?? 'No name', p.school_name ?? '-', p.class_from_roster ?? 'No class', (p.flags ?? []).map((flag) => FLAG_LABEL[flag] ?? flag).join(', ')]), accentHeadStyles);

  // Consistent Rillcod Technologies Footer across every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(229, 231, 235);
    doc.setLineWidth(0.25);
    doc.line(margin, pageH - 11, pageW - margin, pageH - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(107, 114, 128);
    doc.text(`Rillcod Technologies, accountability report, ${input.term || 'this term'}`, margin, pageH - 7);
    doc.text(`Page ${i} of ${pages}`, pageW - margin, pageH - 7, { align: 'right' });
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`rillcod-accountability-report-${stamp}.pdf`);
}
