import { describe, expect, it } from 'vitest';
import { planRosterPages, ROSTER_BLOCK as B, ROSTER_PAGE as P } from './roster-layout';

describe('class list paper plan', () => {
  it('fits a class of 34 on one sheet, one learner to a line', () => expect(planRosterPages(34).pages).toBe(1));
  it('never prints an empty page, loses a name or runs off the paper', () => {
    for (let count = 1; count < 400; count += 1) {
      const { parts, pages } = planRosterPages(count);
      expect(parts).toHaveLength(pages);
      expect(parts[0].start).toBe(0);
      expect(parts[pages - 1]).toMatchObject({ end: count, last: true });
      parts.forEach((p, i) => {
        if (i) expect(p.start).toBe(parts[i - 1].end);
        expect(p.end - p.start).toBeGreaterThan(i ? 2 : 0);
        expect(P.top + B.title + B.guide + B.head + (p.end - p.start) * B.line + (p.last ? B.sign : 0)).toBeLessThanOrEqual(P.bottom + 0.001);
      });
    }
  });
});
