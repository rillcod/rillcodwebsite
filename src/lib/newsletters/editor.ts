/**
 * The typing page works on real headings, bold words and lists. What is stored stays the same
 * simple text as before, so older newsletters, email, print and PDF all keep working.
 */
import { renderMarkdown } from '@/lib/newsletter-markdown';

const BLOCKS = 'address,article,blockquote,div,figure,h1,h2,h3,h4,h5,h6,header,footer,hr,li,main,ol,p,pre,section,table,tbody,thead,tfoot,tr,ul';
const isBlock = (node: Node): node is Element => node.nodeType === 1 && (node as Element).matches(BLOCKS);
const tidy = (text: string) => text.replace(/\*{4}/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();

function inline(node: Node, plain = false): string {
  if (node.nodeType === 3) return (node.textContent ?? '').replace(/[\s\u00a0]+/g, ' ').replace(/\u200b/g, '');
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  const tag = el.tagName;
  if (tag === 'BR') return '\n';
  if (['STYLE', 'SCRIPT', 'TITLE', 'META'].includes(tag)) return '';
  const inside = (asPlain: boolean) => Array.from(el.childNodes).map((child) => inline(child, asPlain)).join('');
  const mark = plain ? '' : tag === 'B' || tag === 'STRONG' ? '**' : tag === 'I' || tag === 'EM' ? '*' : '';
  if (mark) {
    // Spaces stay outside the marks, and marks never run across a new line.
    return inside(true).split('\n').map((line) => {
      const [, before, words, after] = line.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
      return words ? `${before}${mark}${words}${mark}${after}` : line;
    }).join('\n');
  }
  const url = tag === 'A' ? el.getAttribute('href') ?? '' : '';
  if (/^(https?:\/\/|mailto:|tel:)/i.test(url)) {
    const label = tidy(inside(true)).replace(/[[\]\n]/g, ' ').trim();
    return label ? `[${label}](${url.replace(/\s/g, '%20').replace(/\)/g, '%29')})` : '';
  }
  return inside(plain);
}

/** Turns what is on the typing page (or was pasted) into the stored text. */
export function pageToText(root: Node): string {
  const parts: Array<{ text: string; list?: string }> = [];
  const line = (text: string, start = '') => {
    for (const row of tidy(text).split('\n')) if (row) parts.push({ text: start + row });
  };

  const walk = (parent: Node) => {
    let loose = '';
    const flush = () => { line(loose); loose = ''; };
    for (const node of Array.from(parent.childNodes)) {
      if (!isBlock(node)) { loose += inline(node); continue; }
      flush();
      const tag = node.tagName;
      if (tag === 'HR') parts.push({ text: '---' });
      else if (tag === 'UL' || tag === 'OL') {
        let number = 0;
        const items = (list: Element) => {
          for (const item of Array.from(list.children)) {
            if (item.matches('ul,ol')) { items(item); continue; }
            const own = item.cloneNode(true) as Element;
            own.querySelectorAll('ul,ol').forEach((nested) => nested.remove());
            const text = tidy(inline(own)).replace(/\n/g, ' ');
            if (text) { number += 1; parts.push({ text: `${tag === 'OL' ? `${number}.` : '-'} ${text}`, list: tag }); }
            item.querySelectorAll(':scope > ul, :scope > ol').forEach(items);
          }
        };
        items(node);
      } else if (/^H[1-6]$/.test(tag)) {
        const level = tag === 'H1' || node.classList.contains('nl-h1') ? '# ' : tag === 'H2' || tag === 'H3' ? '## ' : '### ';
        line(Array.from(node.childNodes).map((child) => inline(child, true)).join('').replace(/\n/g, ' '), level);
      } else if (tag === 'TR') line(Array.from(node.children).map((cell) => tidy(inline(cell)).replace(/\n/g, ' ')).filter(Boolean).join(' · '));
      else if (node.querySelector(BLOCKS)) walk(node);
      else line(inline(node));
    }
    flush();
  };
  walk(root);

  return parts.map((part, index) => {
    const next = parts[index + 1];
    return part.text + (!next ? '' : part.list && part.list === next.list ? '\n' : '\n\n');
  }).join('');
}

/** The stored text as a page to type on. */
export function textToPage(text: string): string {
  return renderMarkdown(text.split('\n').filter((row) => row.trim()).join('\n')) || '<p><br></p>';
}

/** Makes a typed address usable: a website, an email address or a phone number. */
export function linkAddress(typed: string): string | null {
  const value = typed.trim();
  if (/^(https?:\/\/|mailto:|tel:)\S+$/i.test(value)) return value;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
  if (/^\+?[\d\s()-]{7,20}$/.test(value)) return `tel:${value.replace(/[^\d+]/g, '')}`;
  return /^[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(value) ? `https://${value}` : null;
}
