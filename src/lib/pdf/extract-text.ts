/**
 * Extract readable text from a PDF in the browser, using the same self-hosted
 * pdf.js (legacy build) as the slide viewer. Used to "ground" AI course/lesson
 * generation in a teacher's actual material so the output aligns with their slides.
 *
 * Two passes:
 *  1. Embedded text (fast) — works for normal, text-based PDFs.
 *  2. OCR fallback (Tesseract.js, client-side) — for SCANNED PDFs that have no
 *     embedded text. Each page is rendered to a canvas and recognised. This is
 *     slower and bandwidth-heavy (the OCR engine + language data load on first
 *     use), so it only runs when pass 1 finds essentially nothing.
 *
 * Returns plain text capped at `maxChars`. `onProgress` reports stage/page so the
 * UI can show a live label during the (slow) OCR pass.
 */
export async function extractPdfText(
  file: File,
  maxChars = 28_000,
  onProgress?: (msg: string) => void,
  options?: { ocr?: boolean },
): Promise<string> {
  const buf = await file.arrayBuffer();
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: buf }).promise;

  // ── Pass 1: parallel batched layout-aware embedded text (4-6x faster on multi-page PDFs) ──
  const extractSinglePage = async (p: number): Promise<string> => {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items = (content.items as any[]).filter((it) => typeof it?.str === 'string');

    const lines: string[] = [];
    let currentLine = '';
    let lastY: number | null = null;
    let lastHeight = 12;

    for (const it of items) {
      const str = String(it.str ?? '');
      const y: number | null = Array.isArray(it.transform) && typeof it.transform[5] === 'number' ? it.transform[5] : lastY;
      const h: number = Array.isArray(it.transform) && typeof it.transform[0] === 'number'
        ? Math.max(8, Math.abs(it.transform[0]))
        : lastHeight;

      if (lastY !== null && y !== null && Math.abs(y - lastY) > Math.max(3, lastHeight * 0.45)) {
        const trimmedLine = currentLine.replace(/[ \t]{2,}/g, ' ').trim();
        if (trimmedLine) lines.push(trimmedLine);
        if (Math.abs(y - lastY) > lastHeight * 1.6 && lines.length > 0 && lines[lines.length - 1] !== '') {
          lines.push('');
        }
        currentLine = str;
      } else {
        if (currentLine && str && !currentLine.endsWith(' ') && !str.startsWith(' ')) {
          currentLine += ' ' + str;
        } else {
          currentLine += str;
        }
      }

      if (it.hasEOL) {
        const trimmedLine = currentLine.replace(/[ \t]{2,}/g, ' ').trim();
        if (trimmedLine) lines.push(trimmedLine);
        currentLine = '';
        lastY = null;
      } else {
        lastY = y;
        lastHeight = h;
      }
    }
    const tail = currentLine.replace(/[ \t]{2,}/g, ' ').trim();
    if (tail) lines.push(tail);

    const pageText = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    return pageText ? `[Page ${p}]\n${pageText}` : '';
  };

  const pagesOut: string[] = [];
  let totalLen = 0;
  const BATCH_SIZE = 6;

  for (let start = 1; start <= doc.numPages; start += BATCH_SIZE) {
    if (totalLen >= maxChars) break;
    const end = Math.min(doc.numPages, start + BATCH_SIZE - 1);
    onProgress?.(`Reading PDF pages ${start}–${end} of ${doc.numPages}…`);
    const batchNums: number[] = [];
    for (let p = start; p <= end; p++) batchNums.push(p);
    const batchResults = await Promise.all(batchNums.map((p) => extractSinglePage(p)));
    for (const block of batchResults) {
      if (!block) continue;
      pagesOut.push(block);
      totalLen += block.length;
      if (totalLen >= maxChars) break;
    }
  }

  const text = pagesOut.join('\n\n').trim();

  // Enough embedded text? Done — no OCR needed.
  if (text.length >= 80 || options?.ocr === false) {
    try { doc.destroy?.(); } catch { /* ignore */ }
    return text.slice(0, maxChars).trim();
  }

  // ── Pass 2: OCR fallback (scanned PDF) ──
  onProgress?.('Scanned PDF — running OCR (this can take a moment)…');
  let ocr = '';
  try {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('eng');
    try {
      const pages = Math.min(doc.numPages, 15); // cap for performance
      for (let p = 1; p <= pages; p++) {
        if (ocr.length >= maxChars) break;
        onProgress?.(`OCR page ${p} of ${pages}…`);
        const page = await doc.getPage(p);
        const viewport = page.getViewport({ scale: 2 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        await page.render({ canvasContext: ctx, viewport }).promise;
        const { data } = await worker.recognize(canvas);
        const pageText = (data?.text ?? '').replace(/\s+/g, ' ').trim();
        if (pageText) ocr += `\n[Slide ${p}] ${pageText}`;
      }
    } finally {
      await worker.terminate();
    }
  } catch {
    /* OCR unavailable — fall through with whatever embedded text we had */
  } finally {
    try { doc.destroy?.(); } catch { /* ignore */ }
  }

  return `${text}${ocr}`.slice(0, maxChars).trim();
}

/** Pages of a scanned PDF as pictures, for a reader that can see rows and columns. */
export async function renderPdfPages(
  file: File,
  maxPages = 12,
  onProgress?: (msg: string) => void,
): Promise<string[]> {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages: string[] = [];
  try {
    const count = Math.min(doc.numPages, maxPages);
    if (doc.numPages > maxPages) onProgress?.(`Only the first ${maxPages} of ${doc.numPages} pages will be read.`);
    for (let p = 1; p <= count; p++) {
      onProgress?.(`Preparing page ${p} of ${count}…`);
      const page = await doc.getPage(p);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 1700 / Math.max(base.width, base.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      pages.push(canvas.toDataURL('image/jpeg', 0.85));
    }
  } finally {
    try { doc.destroy?.(); } catch { /* ignore */ }
  }
  return pages;
}
