/**
 * Paper plan for the class list PDF, in millimetres on A4.
 * One full-width table, one learner to a line, the same on every page.
 */
export const ROSTER_PAGE = { width: 210, height: 297, margin: 10, top: 31, bottom: 285 } as const;
export const ROSTER_BLOCK = { title: 8, guide: 5.5, head: 6.5, line: 6.4, sign: 11 } as const;

/** The rows of the list on one page. */
export type RosterPart = { page: number; start: number; end: number; last: boolean };

const HEAD = ROSTER_BLOCK.title + ROSTER_BLOCK.guide + ROSTER_BLOCK.head;
const ROOM = ROSTER_PAGE.bottom - ROSTER_PAGE.top - HEAD;
const FULL = Math.floor(ROOM / ROSTER_BLOCK.line);
const WITH_SIGN = Math.floor((ROOM - ROSTER_BLOCK.sign) / ROSTER_BLOCK.line);

export function planRosterPages(count: number): { parts: RosterPart[]; pages: number } {
  const parts: RosterPart[] = [];
  let start = 0;
  while (start < count) {
    const left = count - start;
    // Never leave a page holding only one or two names and the signature line.
    const take = left <= WITH_SIGN ? left : Math.min(FULL, Math.max(1, left - 3));
    parts.push({ page: parts.length + 1, start, end: start + take, last: start + take === count });
    start += take;
  }
  return { parts, pages: parts.length };
}
