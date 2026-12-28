import { NARROW } from './class-list';

/** The PDF's built-in letters have no ẹ, ọ or ṣ: print the plain letter, not a wrong symbol. */
const plain = (v: string) => Array.from(v).map((ch) => (ch.charCodeAt(0) < 256 ? ch : ch.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))).join('');

/** The logo, small enough for a PDF that goes on WhatsApp. No logo is better than no list. */
async function smallLogo(): Promise<string> {
  try {
    const img = new Image();
    img.src = '/images/logo.png';
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.height = 220; canvas.width = Math.round((220 * img.naturalWidth) / img.naturalHeight);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } catch { return ''; }
}

/** Real text PDF (small, sharp, searchable) made from the same page that is printed. */
export async function downloadListPdf(html: string, filename: string): Promise<void> {
  const [{ default: JsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const page = new DOMParser().parseFromString(html, 'text/html');
  const table = page.querySelector('table');
  if (!table) throw new Error('This list is empty.');
  const landscape = /size:\s*A4 landscape/.test(html);
  const doc = new JsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const text = (selector: string) => plain(page.querySelector(selector)?.textContent?.trim() ?? '');

  const logo = await smallLogo();
  const left = logo ? 21 : 10;
  if (logo) doc.addImage(logo, 'PNG', 10, 8, 8.5, 13);
  doc.setTextColor(17, 24, 39).setFont('helvetica', 'bold').setFontSize(15).text(text('h1'), left, 13);
  let y = 18.5;
  for (const p of Array.from(page.querySelectorAll('header p'))) {
    const bold = p.classList.contains('school');
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(bold ? 11 : 10);
    const lines = doc.splitTextToSize(plain(p.textContent?.trim() ?? ''), width - left - 55) as string[];
    doc.text(lines, left, y);
    y += lines.length * 4.6;
  }
  doc.setFont('helvetica', 'normal').setFontSize(10);
  const side = Array.from(page.querySelector('header aside')?.childNodes ?? []).map((n) => plain(n.textContent ?? '')).filter(Boolean);
  doc.text(side, width - 10, 13, { align: 'right' });
  const rule = Math.max(23, y - 1.5, 13 + side.length * 4.2);
  doc.setDrawColor(26, 58, 143).setLineWidth(0.9).line(10, rule, width - 10, rule).setLineWidth(0.2);

  const heads = Array.from(table.querySelectorAll('thead th'));
  const narrow = heads.flatMap((th, i) => NARROW.filter(([c]) => th.classList.contains(`c-${c}`)).map(([, mm]) => [i, mm] as const));
  // Short columns keep their room only while the names still have enough.
  const room = narrow.reduce((n, [, mm]) => n + mm, 10) + (heads.length - narrow.length - 1) * 24 <= width - 20;
  autoTable(doc, {
    startY: rule + 3, margin: { left: 10, right: 10, top: 10, bottom: 12 }, theme: 'grid', rowPageBreak: 'avoid', showHead: 'everyPage',
    head: [heads.map((th) => plain(th.textContent?.trim() ?? ''))],
    body: Array.from(table.querySelectorAll('tbody tr')).map((tr) => Array.from(tr.children).map((td) => ({
      content: plain(td.textContent?.replace(/\s+/g, ' ').trim() ?? ''),
      colSpan: (td as HTMLTableCellElement).colSpan || 1,
      styles: tr.classList.contains('g')
        ? { fillColor: [229, 231, 235] as [number, number, number], fontStyle: 'bold' as const, halign: 'left' as const }
        : { minCellHeight: 7.5, ...(td.classList.contains('c-name') ? { fontStyle: 'bold' as const } : {}) },
    }))),
    styles: { font: 'helvetica', fontSize: 9.5, cellPadding: 1.6, textColor: [17, 24, 39], lineColor: [156, 163, 175], lineWidth: 0.2, valign: 'middle' },
    alternateRowStyles: { fillColor: [248, 249, 251] },
    headStyles: { fillColor: [26, 58, 143], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
    columnStyles: { ...(room ? Object.fromEntries(narrow.map(([i, mm]) => [i, { cellWidth: mm }])) : {}), 0: { cellWidth: 10, halign: 'center' } },
  });
  const sign = Array.from(page.querySelectorAll('footer p')).map((p) => plain(p.textContent ?? ''));
  if (sign.length) {
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 24;
    if (y > height - 14) { doc.addPage(); y = 40; }
    const each = (width - 20) / sign.length;
    doc.setFont('helvetica', 'normal').setFontSize(10).setDrawColor(17, 24, 39);
    sign.forEach((label, i) => { doc.line(10 + i * each, y, 10 + (i + 1) * each - 8, y); doc.text(label, 10 + i * each, y + 5); });
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i).setFontSize(8.5).text(`Page ${i} of ${pages}`, width - 10, height - 5, { align: 'right' });
  }
  doc.save(filename);
}
