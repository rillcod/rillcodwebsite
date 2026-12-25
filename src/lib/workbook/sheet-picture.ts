/**
 * A practice sheet as a picture for WhatsApp.
 *
 * Most homes have no printer. A picture opens on any phone, needs no login, and the learner
 * works from it in an exercise book.
 */
import { withoutScripts } from '@/lib/print/print-document';

/** A4 at 96dpi, the size the sheet is laid out at. */
const WIDTH = 794;

export async function sheetPicture(html: string, name: string): Promise<File> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${WIDTH}px;height:1123px;border:0;pointer-events:none;`;
  try {
    await new Promise<void>((resolve) => {
      frame.onload = () => resolve();
      frame.srcdoc = withoutScripts(html);
      document.body.appendChild(frame);
    });
    const doc = frame.contentDocument;
    const page = doc?.querySelector<HTMLElement>('.page');
    if (!doc || !page) throw new Error('The sheet could not be drawn.');
    await doc.fonts?.ready;
    const { toCanvas } = await import('html-to-image');
    const canvas = await toCanvas(page, { width: WIDTH, height: page.scrollHeight, pixelRatio: 1.6, backgroundColor: '#ffffff', skipFonts: true });
    const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.86); });
    if (!blob) throw new Error('The sheet could not be drawn.');
    return new File([blob], `${name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'practice-sheet'}.jpg`, { type: 'image/jpeg' });
  } finally {
    frame.remove();
  }
}

export type SendResult = 'shared' | 'words' | 'saved' | 'cancelled';

/**
 * Sends the words and the picture together where the phone allows it.
 * Elsewhere WhatsApp opens with the words, and the picture is saved to attach.
 */
export async function sendSheet(words: string, picture: File | null): Promise<SendResult> {
  const phone = window.matchMedia?.('(pointer: coarse)').matches;
  if (picture && phone && navigator.canShare?.({ files: [picture] })) {
    try {
      await navigator.share({ files: [picture], text: words });
      return 'shared';
    } catch (error) {
      if ((error as Error).name === 'AbortError') return 'cancelled';
    }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(words)}`, '_blank', 'noopener');
  if (!picture) return 'words';
  const link = document.createElement('a');
  link.href = URL.createObjectURL(picture);
  link.download = picture.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return 'saved';
}
