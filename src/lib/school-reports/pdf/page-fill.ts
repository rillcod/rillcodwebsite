/**
 * Fills the pages of the main report with readable type instead of white space.
 *
 * The report is laid out at its normal size to learn how many pages it needs, then
 * the largest type that needs no more pages is used. Type is only ever made bigger.
 * Appendices are datasheets with fixed columns and keep their own size.
 */
export const TYPE_SCALES = [1.15, 1.07] as const;

type Node = Record<string, any>;
type Styles = Record<string, { fontSize?: number }>;

function children(node: Node): unknown[] {
  return [node.stack, node.columns, node.ul, node.ol, node.table?.body?.flat(), Array.isArray(node.text) ? node.text : null]
    .flatMap((list) => (Array.isArray(list) ? list : []));
}

function startsAppendix(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false;
  return (node as Node).pageBreak === 'before' || children(node as Node).some(startsAppendix);
}

/** Enlarges type and the space above and below it, up to the first appendix. */
export function enlargeBody(sections: object[], scale: number, styles: Styles, baseSize: number): object[] {
  if (scale === 1) return sections;
  const seen = new WeakSet<object>();
  const grow = (node: unknown, inherited: number) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    // A blank cell under a merged one must stay blank, or pdfmake refuses the table.
    if (!Object.keys(node).length) return;
    const item = node as Node;
    const own = item.fontSize ?? styles[item.style]?.fontSize ?? inherited;
    item.fontSize = own * scale;
    const margin = item.margin ?? (styles[item.style] as Node | undefined)?.margin;
    if (Array.isArray(margin) && margin.length === 4) {
      item.margin = [margin[0], margin[1] * scale, margin[2], margin[3] * scale];
    }
    if (item.headlineLevel) item.headlineLevel *= scale;
    children(item).forEach((child) => grow(child, own));
  };
  const appendix = sections.findIndex(startsAppendix);
  sections.slice(0, appendix < 0 ? undefined : appendix).forEach((section) => grow(section, baseSize));
  return sections;
}

/** The largest type that takes no more pages than the normal size. */
export async function fillPages(render: (scale: number) => Promise<{ buffer: Buffer; pages: number }>): Promise<Buffer> {
  const normal = await render(1);
  for (const scale of TYPE_SCALES) {
    // Bigger type is a nicety: a report that will not take it still prints at the normal size.
    const larger = await render(scale).catch(() => null);
    if (larger && larger.pages <= normal.pages) return larger.buffer;
  }
  return normal.buffer;
}
