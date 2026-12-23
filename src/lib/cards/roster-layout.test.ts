import { describe, expect, it } from 'vitest';
import { planRosterPages, ROSTER_BLOCK as B, ROSTER_PAGE as P } from './roster-layout';

const end = (p: ReturnType<typeof planRosterPages>['parts'][number]) =>
  p.y + B.title + B.guide + B.head + p.lines * B.line + (p.last ? B.sign : 0);

describe('class list paper plan', () => {
  it('puts several small classes on one sheet', () => {
    expect(planRosterPages([12, 10, 14, 8]).pages).toBe(1);
  });
  it('fits a class of 70 on one sheet', () => expect(planRosterPages([70]).pages).toBe(1));
  it('never prints an empty page, loses a name or overlaps', () => {
    for (let seed = 1; seed < 300; seed += 1) {
      const counts = Array.from({ length: 1 + (seed % 9) }, (_, i) => 1 + ((seed * 37 + i * 53) % 170));
      const { parts, pages } = planRosterPages(counts);
      expect(new Set(parts.map((p) => p.page)).size).toBe(pages);
      counts.forEach((count, g) => {
        const own = parts.filter((p) => p.group === g);
        expect(own[0].start).toBe(0);
        expect(own[own.length - 1].end).toBe(count);
        own.slice(1).forEach((p, i) => expect(p.start).toBe(own[i].end));
      });
      parts.forEach((p, i) => {
        expect(end(p)).toBeLessThanOrEqual(P.bottom + 0.001);
        expect(p.end - p.start).toBeGreaterThan(0);
        const next = parts[i + 1];
        if (next?.page === p.page) expect(next.y).toBeGreaterThan(end(p));
      });
    }
  });
});
