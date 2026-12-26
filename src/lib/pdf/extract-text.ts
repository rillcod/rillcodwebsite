import { readPictures } from '@/lib/files/read-pictures';

/**
 * Extract readable text from a PDF in the browser, using the same self-hosted
 * pdf.js (legacy build) as the slide viewer. Used to "ground" AI course/lesson
 * generation in a teacher's actual material so the output aligns with their slides.
 *
 * Two passes:
 *  1. Embedded text (fast) — works for normal, text-based PDFs.
 *  2. Scanned pages, one by one, including those between typed pages: drawn as a
 *     picture and read by readPictures (AI that can see, then OCR in the browser).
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

  // Page by page, so a scanned page between typed ones is not lost.
  const pages: string[] = [];
  let totalLen = 0;
  const BATCH_SIZE = 6;
  for (let start = 1; start <= doc.numPages && totalLen < maxChars; start += BATCH_SIZE) {
    const end = Math.min(doc.numPages, start + BATCH_SIZE - 1);
    onProgress?.(`Reading pages ${start} to ${end} of ${doc.numPages}…`);
    const batch = await Promise.all(Array.from({ length: end - start + 1 }, (_, at) => extractSinglePage(start + at)));
    for (const block of batch) { pages.push(block); totalLen += block.length; }
  }

  try {
    const typed = pages.join('').length;
    // A page number or a footer is not the page. When the whole file is short, it is as it should be.
    const blank = options?.ocr === false ? [] : pages.flatMap((block, at) => (block.replace(/^\[Page \d+\]\s*/, '').length < 40 ? [at] : []));
    if (blank.length && (typed < 80 || blank.length < pages.length)) {
      let done = 0;
      const readable = blank.slice(0, MOST_SCANNED);
      const read = await readPictures(readable.length, async (at) => {
        const picture = await pageAsPicture(doc, readable[at] + 1);
        done += 1;
        onProgress?.(`Reading scanned page ${done} of ${readable.length}…`);
        return picture;
      });
      read.forEach((words, at) => { if (words) pages[readable[at]] = `[Page ${readable[at] + 1}]\n${words}`; });
      if (blank.length > readable.length) onProgress?.(`Only the first ${MOST_SCANNED} scanned pages were read.`);
    }
  } finally {
    try { doc.destroy?.(); } catch { /* ignore */ }
  }
  return pages.filter(Boolean).join('\n\n').slice(0, maxChars).trim();
}

const MOST_SCANNED = 40;

/** One page as a picture that is sharp enough to read and small enough to send. Null for a page with nothing on it. */
async function pageAsPicture(doc: any, number: number): Promise<string | null> {
  const page = await doc.getPage(number);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: 1700 / Math.max(base.width, base.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  // An empty page is left alone: there is nothing to read, and nothing to pay for.
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let ink = 0;
  for (let at = 0; at < data.length; at += 4 * 37) if (data[at] + data[at + 1] + data[at + 2] < 600) ink += 1;
  return ink < 25 ? null : canvas.toDataURL('image/jpeg', 0.85);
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
      const picture = await pageAsPicture(doc, p);
      if (picture) pages.push(picture);
    }
  } finally {
    try { doc.destroy?.(); } catch { /* ignore */ }
  }
  return pages;
}
