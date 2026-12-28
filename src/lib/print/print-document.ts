/**
 * The one way to print a page we build ourselves.
 *
 * Printing after a guessed delay is what gave blank sheets and missing logos or QR
 * codes: on a slow phone the page was not drawn yet. This waits until it is.
 */

import { fitOnePage, SMALLEST_FIT } from './fit-one-page';

const PRINT_FRAME_ID = 'rillcod-print-frame';
/** A picture that never arrives must not stop the rest of the page from printing. */
const MAX_WAIT_MS = 10_000;

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** Removes the page's own scripts, so it cannot also print itself. Buttons keep working. */
export function withoutScripts(html: string): string {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '');
}

async function pageIsDrawn(win: Window): Promise<void> {
  while (win.document.readyState !== 'complete') await pause(50);
  await Promise.all([
    win.document.fonts?.ready,
    ...Array.from(win.document.images).map((img) => img.decode().catch(() => undefined)),
  ]);
}

/** Opens the print box once styles, fonts and pictures are in place. */
export async function printWhenReady(win: Window): Promise<void> {
  try {
    await Promise.race([pageIsDrawn(win), pause(MAX_WAIT_MS)]);
    await pause(150);
    if (win.closed) return;
    fitOnePage(win.document, SMALLEST_FIT);
    win.focus();
    win.print();
  } catch {
    // The person closed the window, or moved it on, before it was ready.
  }
}

/**
 * Prints without a new tab, for phones, installed apps and blocked pop-ups.
 * The frame is a real A4-wide page kept off screen: a zero-size frame has nothing
 * to draw, and removing it while the preview is still reading it prints blank.
 */
export function printInFrame(html: string): void {
  document.getElementById(PRINT_FRAME_ID)?.remove();
  const frame = document.createElement('iframe');
  frame.id = PRINT_FRAME_ID;
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;pointer-events:none;';
  frame.onload = () => {
    // Left in place afterwards on purpose: phones return from print() before they have
    // read the page. The next print replaces it.
    if (frame.contentWindow) void printWhenReady(frame.contentWindow);
  };
  frame.srcdoc = withoutScripts(html);
  document.body.appendChild(frame);
}

/**
 * Shows the page in a new tab and prints it, or prints it in place when tabs are
 * blocked. Pass a window opened during the tap if the page takes time to prepare.
 */
export function printHtml(html: string, options: { win?: Window | null; features?: string } = {}): void {
  const win = options.win && !options.win.closed ? options.win : window.open('', '_blank', options.features);
  if (!win) {
    printInFrame(html);
    return;
  }
  win.document.open();
  win.document.write(withoutScripts(html));
  win.document.close();
  void printWhenReady(win);
}

/** Prints only the certificate on screen, on landscape A4. */
export function printCertificate(): void {
  document.getElementById('__cert-landscape-print')?.remove();
  const style = document.createElement('style');
  style.id = '__cert-landscape-print';
  style.textContent = '@page { size: A4 landscape; margin: 0; }';
  document.head.appendChild(style);
  document.body.setAttribute('data-printing', 'certificate');
  // Undone when printing ends, not after a fixed time: phones may still be reading the page.
  window.addEventListener('afterprint', () => {
    style.remove();
    document.body.removeAttribute('data-printing');
  }, { once: true });
  window.print();
}
