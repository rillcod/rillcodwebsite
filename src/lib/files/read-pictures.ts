/**
 * The words in pictures of pages: a scan, a phone photo, a picture inside a Word file.
 *
 * An AI that can see reads them first, because it keeps tables, columns and handwriting. When it is
 * busy or there is no internet, the reader in the browser takes over, so a page is never lost for that.
 */
async function askReader(image: string): Promise<string | null> {
  try {
    const res = await fetch('/api/ai/read-page', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image }), signal: AbortSignal.timeout(170_000) });
    if (!res.ok) return null;
    return String((await res.json()).data?.text ?? '').trim() || null;
  } catch {
    return null;
  }
}

/** Lines stay lines: a list or a table read as one long line is no use. */
export const tidyLines = (words: string) => words.replace(/\r/g, '').split('\n').map((line) => line.replace(/ {2,}/g, ' ').trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();

/** `picture(at)` gives one page as a data address, or null when it is empty. Pages come back in order, '' when nothing was read. */
export async function readPictures(count: number, picture: (at: number) => Promise<string | null>): Promise<string[]> {
  const words: string[] = Array(count).fill('');
  const missed: Array<{ at: number; image: string }> = [];
  let next = 0, failures = 0;
  // Three at a time. After three failures in a row the AI is not there, so the rest go straight to the browser.
  await Promise.all(Array.from({ length: Math.min(3, count) }, async () => {
    while (next < count) {
      const at = next++;
      const image = await picture(at).catch(() => null);
      if (!image) continue;
      const read = failures < 3 ? await askReader(image) : null;
      failures = read ? 0 : failures + 1;
      if (read) words[at] = tidyLines(read);
      else missed.push({ at, image });
    }
  }));
  if (missed.length) {
    try {
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng');
      try {
        for (const { at, image } of missed) words[at] = tidyLines((await worker.recognize(image)).data?.text ?? '');
      } finally {
        await worker.terminate();
      }
    } catch {
      /* What was read is still given back. */
    }
  }
  return words;
}
