import { printHtml } from './print-document';

/**
 * Prints parts of this page that are already drawn, as a paper of their own. The whole page is never
 * handed to the printer, which is what made phones stop: it had to lay out every list and menu again.
 * Call it straight from a tap, so the phone allows the new tab.
 */
export function printElements(sheets: readonly HTMLElement[], options: { title: string; /** A report card is exactly one A4 page. */ card?: boolean }): void {
  printHtml(sheetsHtml(sheets.map((sheet) => sheet.innerHTML), options));
}

const plain = (words: string) => words.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function sheetsHtml(sheets: readonly string[], { title, card = false }: { title: string; card?: boolean }): string {
  const styles = [...document.querySelectorAll('link[rel="stylesheet"], style')].map((one) => one.outerHTML).join('');
  const root = document.documentElement.className.split(/\s+/).filter((name) => name !== 'dark').join(' ');
  // A picture that waits to be scrolled to would be missing on paper.
  const body = sheets.map((sheet) => `<div class="rc-sheet">${sheet.replace(/ loading="lazy"/g, '')}</div>`).join('');
  return `<!doctype html><html lang="en" data-theme="light" class="${plain(root)}"><head><meta charset="utf-8"><meta name="viewport" content="width=820"><title>${plain(title)}</title>${styles}
<style>@page{size:A4;margin:0}html,body{background:#fff!important;color:#111827;color-scheme:light;margin:0;padding:0;height:auto!important;overflow:visible!important}
.rc-sheet{${card ? 'width:794px;' : 'max-width:794px;'}margin:0 auto;break-after:page}.rc-sheet:last-child{break-after:auto}
.rc-bar{position:sticky;top:0;z-index:99;padding:14px;text-align:center;background:#fff;border-bottom:1px solid #cbd5e1}.rc-bar button{min-height:52px;padding:0 28px;border:0;border-radius:12px;background:#1d4ed8;color:#fff;font:700 20px system-ui,sans-serif}
@media print{.rc-bar{display:none!important}}</style></head><body class="${plain(document.body.className)}"><div class="rc-bar"><button type="button" onclick="window.print()">Print or save as PDF</button></div>${body}</body></html>`;
}
