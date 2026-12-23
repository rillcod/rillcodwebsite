/**
 * The one newsletter page. Print, PDF, the preview and the pop-up families see all use it,
 * so what staff check is what is handed out.
 */
import { brandContact } from '@/config/brand';
import { renderMarkdown } from '@/lib/newsletter-markdown';

export type NewsletterTextSize = 'small' | 'normal' | 'large';

export interface NewsletterPage {
  title: string;
  content: string;
  /** Partner school name, when the school is the one writing. */
  schoolName?: string | null;
  date?: string | Date | null;
  issue?: string;
  textSize?: NewsletterTextSize;
  twoColumns?: boolean;
  /** Where the logo and signature are served from. */
  assetBase?: string;
}

const TEXT_PT: Record<NewsletterTextSize, number> = { small: 10, normal: 11.5, large: 13 };
export const PAGE_WIDTH = 794;
export const PAGE_HEIGHT = 1123;

const esc = (value: unknown) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function newsletterHtml(page: NewsletterPage): string {
  const pt = TEXT_PT[page.textSize ?? 'normal'];
  const base = page.assetBase ?? '';
  const parsed = page.date ? new Date(page.date) : new Date();
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const title = page.title.trim() || 'Untitled newsletter';
  const name = page.schoolName?.trim() || brandContact.displayName;

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=${PAGE_WIDTH}"/>
<title>${esc(title)}</title><style>
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
@page{size:A4 portrait;margin:16mm 17mm}
html,body{background:#fff}
body{width:${PAGE_WIDTH}px;padding:60px 64px;font-family:Georgia,'Times New Roman',serif;font-size:${pt}pt;line-height:1.6;color:#1f2937;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sans{font-family:'Segoe UI',Arial,sans-serif}
.nl-header{display:flex;align-items:center;gap:14px;border-bottom:2px solid #111827;padding-bottom:12px;margin-bottom:20px}
.nl-header img{width:52px;height:52px;object-fit:contain;flex:none}
.nl-org{flex:1;min-width:0}
.nl-org b{display:block;font-size:14pt;line-height:1.2;color:#111827}
.nl-org span,.nl-date{font-size:9pt;color:#4b5563;line-height:1.4}
.nl-date{text-align:right;flex:none}
.nl-title{font-size:${Math.round(pt * 1.95)}pt;line-height:1.18;font-weight:800;color:#111827;margin-bottom:16px;overflow-wrap:break-word}
.nl-body{overflow-wrap:break-word;${page.twoColumns ? 'column-count:2;column-gap:28px;column-rule:1px solid #d1d5db;' : ''}}
.nl-h1,.nl-h2,.nl-h3{font-family:'Segoe UI',Arial,sans-serif;color:#111827;line-height:1.3;margin:1em 0 .35em;break-after:avoid}
.nl-h1{font-size:1.3em}.nl-h2{font-size:1.14em}.nl-h3{font-size:1em}
.nl-body>:first-child{margin-top:0}
.nl-p{margin-bottom:.7em;orphans:3;widows:3}
.nl-ul,.nl-ol{margin:.2em 0 .8em 1.4em}.nl-ul{list-style:disc}.nl-ol{list-style:decimal}
.nl-ul li,.nl-ol li{margin:.2em 0;break-inside:avoid}
.nl-hr{border:0;border-top:1px solid #d1d5db;margin:1em 0}
.nl-gap{height:.25em}
a{color:#1d4ed8;text-decoration:underline}
code{background:#f3f4f6;padding:.1em .3em;font-size:.9em}
.nl-footer{margin-top:28px;break-inside:avoid}
.nl-footer img{height:44px;display:block;mix-blend-mode:multiply}
.nl-footer b{display:block;font-size:10.5pt;color:#111827}
.nl-footer span{font-size:9pt;color:#4b5563}
@media print{body{width:auto;padding:0}}
</style></head><body>
<header class="nl-header sans"><img src="${esc(base)}/logo.png" alt=""/><div class="nl-org"><b>${esc(name)}</b><span>${esc(brandContact.addressShort)}<br/>${esc(brandContact.phoneShort)} · ${esc(brandContact.email)}</span></div>
<div class="nl-date">${esc(date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))}${page.issue?.trim() ? `<br/>Issue ${esc(page.issue.trim())}` : ''}</div></header>
<h1 class="nl-title sans">${esc(title)}</h1>
<main class="nl-body">${renderMarkdown(page.content)}</main>
<footer class="nl-footer sans"><img src="${esc(base)}${esc(brandContact.signatureImage)}" alt=""/><b>${esc(brandContact.signatory)}</b><span>${esc(brandContact.signatoryRole)}</span></footer>
</body></html>`;
}

/** Words left in square brackets, such as [date], that still have to be filled in. */
export function unfilledGaps(title: string, content: string): string[] {
  const text = `${title}\n${content}`;
  return [...new Set([...text.matchAll(/\[([^\]\n]{2,60})\](?!\()/g)].map((match) => match[1].trim()))];
}

/**
 * Where to end each PDF page so a line, list item or signature is never cut in half.
 * Blocks are in reading order. A block taller than a page is the only thing ever split.
 */
export function pageCuts(
  blocks: ReadonlyArray<{ top: number; bottom: number }>,
  total: number,
  room: number,
): Array<{ start: number; end: number }> {
  const pages: Array<{ start: number; end: number }> = [];
  let start = 0;
  while (total - start > room) {
    const limit = start + room;
    const crossing = blocks.find((block) => block.top < limit && block.bottom > limit);
    const end = crossing && crossing.top > start + 1 ? crossing.top : limit;
    pages.push({ start, end });
    start = end;
  }
  pages.push({ start, end: total });
  return pages;
}

export function newsletterFileName(title: string): string {
  return `${title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '_').slice(0, 80) || 'Newsletter'}.pdf`;
}
