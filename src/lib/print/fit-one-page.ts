/** The smallest a paper may be drawn, so the words stay easy to read. */
export const SMALLEST_FIT = 0.8;

/** Goes on <body> of a paper meant for one A4 page: its top and bottom margin and its side margin, in mm, as in its @page rule. */
export const onePage = (topBottomMm: number, sidesMm: number) => `data-one-page="${topBottomMm} ${sidesMm}"`;

/**
 * Draws a paper a little smaller when it would only just run onto a second page. A paper that is really long
 * keeps its full size and uses as many pages as it needs. Papers without the mark are left alone.
 *
 * This is also written into the invoice itself as a script, so it must not use anything outside its own body.
 */
export function fitOnePage(doc: Document, smallest: number): number {
  const body = doc.body;
  const [topBottom, sides] = (body?.getAttribute('data-one-page') ?? '').split(' ').map(Number);
  if (!body || !(topBottom >= 0) || !(sides >= 0)) return 1;
  const mm = 96 / 25.4;
  const width = (210 - sides * 2) * mm;
  // A little is kept back, because printers do not all measure a page alike.
  const room = (297 - topBottom * 2) * mm * 0.98;
  const screenOnly = Array.from(doc.querySelectorAll<HTMLElement>('.no-print')).map((el) => ({ el, was: el.style.display }));
  const was = { width: body.style.width, padding: body.style.padding, height: body.style.height };
  screenOnly.forEach(({ el }) => { el.style.display = 'none'; });
  body.style.setProperty('zoom', '1');
  body.style.padding = '0';
  body.style.height = 'auto';
  let size = 1;
  let fits = false;
  for (let percent = 100; percent >= Math.round(smallest * 100) && !fits; percent -= 2) {
    size = percent / 100;
    // Smaller words also mean wider lines, so the height is measured again at each size.
    body.style.width = `${width / size}px`;
    fits = body.getBoundingClientRect().height * size <= room;
  }
  if (!fits) size = 1;
  body.style.width = was.width;
  body.style.padding = was.padding;
  body.style.height = was.height;
  screenOnly.forEach(({ el, was: display }) => { el.style.display = display; });
  body.style.setProperty('zoom', String(size));
  return size;
}

/** For a paper opened straight from its own address, where its own Print button is used. */
export const FIT_ONE_PAGE_SCRIPT = `<script>window.addEventListener('beforeprint',function(){(${fitOnePage.toString()})(document,${SMALLEST_FIT})});window.addEventListener('afterprint',function(){document.body.style.zoom=''});</script>`;
