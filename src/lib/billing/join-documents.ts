/**
 * Applied to every saved document when it is shown again: the on-screen button bar does
 * nothing in a saved copy, and a hair of side padding stops printers shaving the right border.
 */
const SAVED_VIEW_CSS = '.toolbar{display:none !important}@media print{.doc-page{padding-left:1px !important;padding-right:1px !important}}';

/** A4 on screen is 794px wide upright and 1123px on its side. Null when the page does not say. */
export function paperWidthPx(html: string): number | null {
  const sizes = Array.from(html.matchAll(/@page\b[^{]*\{[^{}]*?size:\s*A4\s*(portrait|landscape)?/gi)).map((m) => (m[1] || 'portrait').toLowerCase());
  if (!sizes.length) return null;
  return sizes.includes('landscape') ? 1123 : 794;
}

export function prepareSavedDocument(html: string): string {
  const style = `<style>${SAVED_VIEW_CSS}</style>`;
  return /<\/head>/i.test(html) ? html.replace(/<\/head>/i, () => `${style}</head>`) : style + html;
}

/**
 * "View all as one": join several saved printable documents into one printable page
 * set, on demand. Nothing is stored — each term's own document stays the record.
 *
 * Each document keeps its own look: its CSS is limited to its own wrapper with @scope,
 * and its paper size/orientation is kept with a named @page.
 */
export function joinPrintableDocuments(title: string, htmls: string[]): string {
  const styles: string[] = [];
  const bodies: string[] = [];
  htmls.forEach((html, i) => {
    const cls = `joined-doc-${i + 1}`;
    let css = Array.from(html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)).map((m) => m[1]).join('\n');
    css = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const pages: string[] = [];
    css = css.replace(/@page\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g, (_m, rules: string) => {
      pages.push(`@page ${cls} {${rules}}`);
      return '';
    });
    // The document's <html>/<body> rules now belong to its wrapper.
    css = css.replace(/(?<![\w.#-])(?:html|body)(?![\w-])/g, ':scope');
    styles.push(`${pages.join('\n')}\n@scope (.${cls}) {\n${css}\n}`);
    // On screen each paper keeps its own width. Without this a portrait statement is
    // stretched to the width of the landscape settlement it is shown with.
    const landscape = pages.some((p) => /size:\s*[^;}]*landscape/i.test(p));
    const margin = pages.join(' ').match(/(?:^|[;{\s])margin:\s*([^;}]+)/i)?.[1]?.trim();
    const ownSheet = /class="doc-page/.test(html);
    styles.push(`@media screen{.${cls}{box-sizing:border-box !important;width:${landscape ? '297mm' : '210mm'} !important;margin:0 auto 14px !important;${ownSheet ? '' : `background:#fff !important;padding:${margin || '9mm'} !important;`}}}`);
    const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? html;
    bodies.push(`<div class="${cls}" style="page:${cls};${i > 0 ? 'break-before:page;' : ''}">${body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')}</div>`);
  });
  const safeTitle = title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title><style>
html,body{margin:0;padding:0;background:#fff}
@media screen{html,body{background:#e2e8f0}}
${styles.join('\n')}
${SAVED_VIEW_CSS}
</style></head><body>${bodies.join('\n')}</body></html>`;
}
