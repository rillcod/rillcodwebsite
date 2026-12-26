/**
 * Makes any copied list plain before it is read: no tags, no markdown marks, and one learner's one
 * payment on each line. A column never moves: merged cells keep their place, two lists side by side
 * become one after the other, and a column for each term becomes a list for each term.
 */
const ENTITY: Record<string, string> = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', ndash: '-', mdash: '-', rsquo: '’', lsquo: '‘' };
const readEntities = (text: string) => text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
  return code ? (code === 160 ? ' ' : code < 0x110000 ? String.fromCodePoint(code) : ' ') : ENTITY[String(name).toLowerCase()] ?? all;
});
const TAG = /<\/?[a-z][a-z\d:-]*(?:\s[^<>]*)?\/?>/gi;

/** One value without tags or marks: "**Ada Obi**<br>" is "Ada Obi". "RC_001" and "#2500" stay as they are. */
export function plainCell(value: string): string {
  return readEntities(value.replace(TAG, ' '))
    .replace(/\\([\\`*_{}[\]()#+.!|~-])/g, '$1')
    .replace(/\[([^\]]+)\]\((?:https?:|mailto:)[^)]*\)/g, '$1')
    .replace(/\*{1,3}|~~|`+/g, '')
    .replace(/(^|[^\p{L}\p{N}])_{1,3}(?=\S)([^_]*?\S)_{1,3}(?![\p{L}\p{N}])/gu, '$1$2')
    .replace(/ {2,}/g, ' ').trim();
}

/** A class or a term: written once in a merged cell, it belongs to every row beside it. */
const SPREADS = /^\s*(?:class\b.*|(?:jss?|sss?|basic|primary|pry|grade|nursery|kg|year)\W*\d.*|(?:first|second|third|1st|2nd|3rd)\s+term.*)$/i;
export const spreadsDown = (value: string): boolean => SPREADS.test(value);
/** Table rows with every merged cell put back in its own column. */
function htmlTable(table: string): string {
  const open: Array<{ left: number; value: string }> = [];
  return [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)(?=<\/tr>|<tr\b|$)/gi)].map(([, row]) => {
    const line: string[] = [];
    const above = () => { while (open[line.length]?.left > 0) { const cell = open[line.length]; cell.left -= 1; line.push(cell.value); } };
    for (const [, attributes, inside] of row.matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)(?=<\/t[dh]>|<t[dh]\b|$)/gi)) {
      above();
      const span = (name: string) => Math.min(50, Math.max(1, Number(attributes.match(new RegExp(`${name}\\s*=\\s*["']?(\\d+)`, 'i'))?.[1]) || 1));
      const value = plainCell(inside.replace(/\s+/g, ' ')), down = span('rowspan') - 1;
      for (let i = 0, wide = span('colspan'); i < wide; i += 1) {
        // A class or term written once belongs to every row beside it. Money written once is one payment.
        open[line.length] = { left: down, value: i === 0 && spreadsDown(value) ? value : '' };
        line.push(i === 0 ? value : '');
      }
    }
    above();
    return line.join('\t');
  }).join('\n');
}

export function plainText(raw: string): string {
  let text = String(raw || '').replace(/^\uFEFF/, '').replace(/\u00a0/g, ' ').replace(/[\u200b-\u200d\u2060]/g, '').replace(/\r\n?/g, '\n');
  text = text.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(style|script|head)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<table\b[^>]*>([\s\S]*?)(?:<\/table>|$)/gi, (_all, inside) => `\n${htmlTable(inside)}\n`)
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n').replace(/<\/(?:td|th)>[ \t]*/gi, '\t');
  return text.split('\n').flatMap((line) => {
    // The line of dashes under a markdown heading, or a drawn rule.
    if (/^[\s|:+=_-]+$/.test(line) && /-{2,}|={2,}|_{2,}/.test(line)) return [];
    const isTable = /\t|\|/.test(line);
    const pieces = isTable ? [line.replace(/<br\s*\/?>/gi, ' ')] : line.split(/<br\s*\/?>/i);
    return pieces.map((piece) => {
      // In a table "#" is the heading of the number column, not a mark.
      const bare = isTable ? piece : piece.replace(/^ {0,3}#{1,6}\s+/, '').replace(/^\s*>\s?/, '').replace(/^ *(?:[*•▪●-]) +(?=[\p{L}\p{N}*_])/u, '');
      if (bare.includes('\t')) return bare.split('\t').map(plainCell).join('\t');
      if (bare.includes('|')) return bare.split(/(?<!\\)\|/).map(plainCell).join(' | ');
      // Two spaces or more can be the gap between two columns, so they stay.
      return bare.split(/( {2,})/).map((part) => (/^ +$/.test(part) ? part : plainCell(part))).join('');
    });
  }).join('\n');
}

const TERM_IN_HEAD = /\b(?:(1st|first)|(2nd|second)|(3rd|third))\s*term\b|\bterm\s*(?:([1])|([2])|([3]))\b/i;
const termOf = (head: string): '1' | '2' | '3' | null => { const m = head.match(TERM_IN_HEAD); return m ? (m[1] || m[4] ? '1' : m[2] || m[5] ? '2' : '3') : null; };
const low = (cell: string) => cell.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const HEAD_WORD = /^(?:(?:amount|amt|fees?|money|total)? ?(?:due|paid|billed|expected|balance|owing)|amount|receipt(?: no| number)?|teller(?: no)?|date(?: paid)?|(?:1st|2nd|3rd|first|second|third) term|term [123]|no|number|n|naira|k)$/;

/** Starts a line that says "from here, this term", and "\u0002-" says "back to how it was". */
export const TERM_COLUMN = '\u0002';

/**
 * Puts one learner and one payment on each line. `isHeader` is the reader's own test, so both always
 * agree on what a heading is.
 */
export function onePaymentALine(lines: readonly string[], isHeader: (cells: string[]) => boolean): string[] {
  const cut = (line: string, by: string) => line.split(by).map((cell) => cell.trim().replace(/^[—–-]+$/, ''));
  const splitter = (line: string) => ['\t', '|'].find((by) => line.includes(by) && isHeader(cut(line, by)));
  const out: string[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const by = splitter(lines[at]);
    if (!by) { out.push(lines[at]); continue; }
    let head = cut(lines[at], by);
    let next = at + 1;
    // A heading on two lines: "Amount" above "Due" and "Paid".
    const under = next < lines.length && lines[next].includes(by) ? cut(lines[next], by) : [];
    if (under.some(Boolean) && under.every((cell, i) => !cell || cell === head[i] || HEAD_WORD.test(low(cell)))) {
      let over = '';
      head = Array.from({ length: Math.max(head.length, under.length) }, (_, i) => {
        if (head[i]) over = head[i];
        return under[i] && under[i] !== head[i] ? `${head[i] || over} ${under[i]}`.trim() : head[i] ?? '';
      });
      next += 1;
    }
    const names = head.map(low);
    // Two lists side by side: the headings start again part of the way across.
    const first = names.findIndex(Boolean);
    const again = names.indexOf(names[first], first + 1);
    const width = again - first;
    const beside = again > 0 && isHeader(head.slice(first, again)) && isHeader(head.slice(again, again + width))
      ? Array.from({ length: Math.ceil((head.length - first) / width) }, (_, i) => first + i * width).filter((start) => names[start] === names[first]) : [];
    const terms = head.map(termOf);
    const found = [...new Set(terms.filter(Boolean))] as Array<'1' | '2' | '3'>;
    if (beside.length < 2 && found.length < 2) { out.push(head.join(by === '|' ? ' | ' : by)); at = next - 1; continue; }

    let end = next;
    while (end < lines.length && !splitter(lines[end]) && !/^\[Sheet:/i.test(lines[end])
      && !(cut(lines[end], by).filter(Boolean).length <= 2 && TERM_IN_HEAD.test(lines[end]))) end += 1;
    const body = lines.slice(next, end);
    const join = (cells: string[]) => cells.join(by === '|' ? ' | ' : by);
    if (beside.length > 1) {
      for (const start of beside) {
        const part = [join(head.slice(start, start + width)), ...body.map((line) => (line.includes(by) ? join(cut(line, by).slice(start, start + width)) : line)).filter((line) => /[\p{L}\p{N}]/u.test(line))];
        // Each side may still have a column for each term.
        out.push(...onePaymentALine(part, isHeader));
      }
    } else {
      const none = (cell: string | undefined) => !cell || /^(?:[-–—.]+|0+(?:\.0+)?|nil|none|[₦n]?\s*0+)$/i.test(cell);
      const paidIn = (cells: string[], term: string) => cells.some((cell, i) => terms[i] === term && !none(cell));
      for (const term of [...found].sort()) {
        out.push(`${TERM_COLUMN}${term}`, join(head.map((cell, i) => (terms[i] === term ? cell.replace(TERM_IN_HEAD, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || 'Amount paid' : terms[i] ? '' : cell))));
        for (const line of body) {
          if (!line.includes(by)) { out.push(line); continue; }
          const cells = cut(line, by);
          // Someone who paid in no term is still on the list, once.
          const unpaid = !found.some((one) => paidIn(cells, one));
          if (cells.filter(Boolean).length <= 1 || paidIn(cells, term) || (unpaid && term === [...found].sort()[0])) out.push(join(cells.map((cell, i) => (terms[i] && terms[i] !== term ? '' : cell))));
        }
      }
      out.push(`${TERM_COLUMN}-`);
    }
    at = end - 1;
  }
  return out;
}
