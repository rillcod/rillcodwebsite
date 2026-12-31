import { escapeHtml } from '@/lib/email/rillcod-transactional-email';

const words = (value: string) => escapeHtml(value)
  .replace(/```\w*\n?([\s\S]*?)```/g, '<pre>$1</pre>')
  .replace(/`([^`\n]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/\n(?![^<]*<\/pre>)/g, '<br>');

const picture = (url?: string | null) => (url ? `<img src="${escapeHtml(url)}" alt="">` : '');

/** Practice cards on paper: cut along the lines, fold in the middle, and the answer is on the back. */
export function cardSheetHtml(set: { title: string; about?: string; cards: Array<{ front: string; back: string; front_image_url?: string | null; back_image_url?: string | null }> }, origin: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(set.title)}</title><style>
@page{size:A4;margin:12mm}*{box-sizing:border-box}body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#111}
header{display:flex;align-items:center;gap:10px;margin-bottom:8px}header img{height:34px}h1{font-size:15pt;margin:0}p{margin:2px 0 0;font-size:10pt}
.card{display:grid;grid-template-columns:1fr 1fr;min-height:48mm;border:1px dashed #555;margin-top:-1px;break-inside:avoid}
.side{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:6mm;text-align:center;font-size:13pt;line-height:1.35;overflow-wrap:anywhere}
.side+.side{border-left:1px dotted #999}.front{font-weight:700}.side img{max-height:26mm;max-width:100%}
code,pre{font-family:Consolas,monospace;font-size:11.5pt}pre{text-align:left;white-space:pre-wrap;margin:4px 0}
</style></head><body><header><img src="${origin}/logo.png" alt=""><div><h1>${escapeHtml(set.title)}</h1><p>${set.about ? `${escapeHtml(set.about)}. ` : ''}Cut along the lines, then fold each card in the middle.</p></div></header>
${set.cards.map((card) => `<div class="card"><div class="side front">${picture(card.front_image_url)}<div>${words(card.front)}</div></div><div class="side">${picture(card.back_image_url)}<div>${words(card.back)}</div></div></div>`).join('\n')}
</body></html>`;
}
