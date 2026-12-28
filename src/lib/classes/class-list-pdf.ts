/** The PDF's built-in letters have no ẹ, ọ or ṣ: print the plain letter, not a wrong symbol. */
const plain = (v: string) => Array.from(v).map((ch) => (ch.charCodeAt(0) < 256 ? ch : ch.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))).join('');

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

  doc.setFont('helvetica', 'bold').setFontSize(15).text(text('h1'), 10, 15);
  doc.setFont('helvetica', 'normal').setFontSize(10).text(doc.splitTextToSize(text('header p'), width - 70), 10, 21);
  const side = Array.from(page.querySelector('header aside')?.childNodes ?? []).map((n) => plain(n.textContent ?? '')).filter(Boolean);
  doc.text(side, width - 10, 15, { align: 'right' });

  autoTable(doc, {
    startY: Math.max(28, 15 + side.length * 4.5), margin: { left: 10, right: 10, bottom: 12 }, theme: 'grid', rowPageBreak: 'avoid', showHead: 'everyPage',
    head: [Array.from(table.querySelectorAll('thead th')).map((th) => plain(th.textContent?.trim() ?? ''))],
    body: Array.from(table.querySelectorAll('tbody tr')).map((tr) => Array.from(tr.children).map((td) => ({
      content: plain(td.textContent?.replace(/\s+/g, ' ').trim() ?? ''),
      colSpan: (td as HTMLTableCellElement).colSpan || 1,
      styles: tr.classList.contains('g')
        ? { fillColor: [229, 231, 235] as [number, number, number], fontStyle: 'bold' as const }
        : { minCellHeight: 7.5, ...(td.classList.contains('c-name') ? { fontStyle: 'bold' as const } : {}) },
    }))),
    styles: { font: 'helvetica', fontSize: 9.5, cellPadding: 1.6, textColor: [17, 24, 39], lineColor: [156, 163, 175], lineWidth: 0.2, valign: 'middle' },
    alternateRowStyles: { fillColor: [248, 249, 251] },
    headStyles: { fillColor: [26, 58, 143], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
    columnStyles: { 0: { cellWidth: 10, halign: 'center' } },
  });
  const sign = Array.from(page.querySelectorAll('footer p')).map((p) => plain(p.textContent ?? ''));
  if (sign.length) {
    let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 24;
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
