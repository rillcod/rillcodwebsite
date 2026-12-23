/**
 * Paper plan for the class list PDF, in millimetres on A4.
 *
 * Names run in two columns and short classes share a sheet with a cut line
 * between them, instead of every class starting a new page.
 */
export const ROSTER_PAGE = { width: 210, height: 297, margin: 10, top: 23, bottom: 286 } as const;
export const ROSTER_BLOCK = { title: 7.5, guide: 5, head: 5, line: 6, sign: 9, gap: 7 } as const;

/** Part of one class on one page. Entries fill the left column, then the right. */
export type RosterPart = { group: number; page: number; y: number; start: number; end: number; lines: number; last: boolean };

const HEAD = ROSTER_BLOCK.title + ROSTER_BLOCK.guide + ROSTER_BLOCK.head;
const PAGE_ROOM = ROSTER_PAGE.bottom - ROSTER_PAGE.top;
/** Leave this much empty at most before breaking a class across two sheets. */
const MAX_EMPTY = 110;

export function planRosterPages(entryCounts: readonly number[]): { parts: RosterPart[]; pages: number } {
  const parts: RosterPart[] = [];
  let page = 1;
  let y: number = ROSTER_PAGE.top;
  const newPage = () => { page += 1; y = ROSTER_PAGE.top; };

  entryCounts.forEach((count, group) => {
    let start = 0;
    while (start < count) {
      const room = ROSTER_PAGE.bottom - y;
      const lines = Math.ceil((count - start) / 2);
      const whole = HEAD + lines * ROSTER_BLOCK.line + ROSTER_BLOCK.sign;
      if (whole <= room) {
        parts.push({ group, page, y, start, end: count, lines, last: true });
        y += whole + ROSTER_BLOCK.gap;
        break;
      }
      const fit = Math.floor((room - HEAD) / ROSTER_BLOCK.line);
      const onFreshPage = y === ROSTER_PAGE.top;
      if (!onFreshPage && (fit < 5 || (whole <= PAGE_ROOM && room <= MAX_EMPTY))) { newPage(); continue; }
      // Never leave a page holding only a signature line.
      const take = Math.min(fit, Math.max(1, lines - 2));
      parts.push({ group, page, y, start, end: start + take * 2, lines: take, last: false });
      start += take * 2;
      newPage();
    }
  });
  return { parts, pages: parts.length ? parts[parts.length - 1].page : 0 };
}
