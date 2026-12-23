import { describe, expect, it } from 'vitest';
import { enlargeBody, fillPages } from './page-fill';

const drawn = (pagesAt: Record<number, number>) => {
  const tried: number[] = [];
  return {
    tried,
    render: async (scale: number) => {
      tried.push(scale);
      return { buffer: Buffer.from(String(scale)), pages: pagesAt[scale] };
    },
  };
};

describe('filling report pages', () => {
  it('uses the largest type that adds no page', async () => {
    expect((await fillPages(drawn({ 1: 4, 1.15: 5, 1.07: 4 }).render)).toString()).toBe('1.07');
    expect((await fillPages(drawn({ 1: 4, 1.15: 4, 1.07: 4 }).render)).toString()).toBe('1.15');
  });

  it('keeps the normal size when the pages are already full', async () => {
    expect((await fillPages(drawn({ 1: 4, 1.15: 5, 1.07: 5 }).render)).toString()).toBe('1');
  });

  it('still prints when a larger size cannot be drawn', async () => {
    const render = async (scale: number) => {
      if (scale > 1) throw new Error('too big');
      return { buffer: Buffer.from('normal'), pages: 3 };
    };
    expect((await fillPages(render)).toString()).toBe('normal');
  });

  it('leaves the blank cells of a merged row blank', () => {
    const [table] = enlargeBody([{ table: { body: [[{ text: 'None', colSpan: 2 }, {}]] } }], 1.15, {}, 8.5) as any[];
    expect(table.table.body[0][1]).toEqual({});
  });

  it('enlarges styled and nested type once, and leaves appendices alone', () => {
    const [body, appendix] = enlargeBody(
      [{ stack: [{ text: 'Heading', style: 'section' }, { text: 'Words', fontSize: 8, margin: [1, 2, 3, 4] }] },
        { stack: [{ text: 'Roster', fontSize: 8 }], pageBreak: 'before' }],
      1.5, { section: { fontSize: 10 } }, 8.5,
    ) as any[];
    expect(body.stack[0].fontSize).toBe(15);
    expect(body.stack[1]).toMatchObject({ fontSize: 12, margin: [1, 3, 3, 6] });
    expect(appendix.stack[0].fontSize).toBe(8);
  });
});
