import { describe, expect, it } from 'vitest';
import { barChartBlock, pieChartBlock } from './charts';
import { startsTooLow, withMinPresence } from './text';

const at = (verticalRatio: number, node: object) =>
  startsTooLow({ ...node, startPosition: { verticalRatio, pageInnerHeight: 750 } } as Parameters<typeof startsTooLow>[0]);

describe('report page fit', () => {
  it('moves a heading on when too little room is left, and leaves everything else alone', () => {
    expect(at(0.95, withMinPresence({ text: 'Heading' }, 84))).toBe(true);
    expect(at(0.5, withMinPresence({ text: 'Heading' }, 84))).toBe(false);
    expect(at(0.99, { text: 'Body' })).toBe(false);
  });

  it('never pushes a block that already starts a page', () => {
    expect(at(0, withMinPresence({ text: 'Tall' }, 2000))).toBe(false);
  });

  it('draws pies as svg, because pdfmake shifts a polyline when pages are laid out again', () => {
    const pie = JSON.stringify(pieChartBlock('Scores', [{ label: 'A', count: 2, color: '#000' }]));
    expect(pie).toContain('<polygon');
    expect(pie).not.toContain('polyline');
  });

  it('draws a percentage against 100', () => {
    const bars = JSON.parse(JSON.stringify(barChartBlock('Scores', [{ label: 'A', value: 50, color: '#000' }])));
    const [track, bar] = bars.stack[1].columns[1].canvas;
    expect(bar.w / track.w).toBeCloseTo(0.5, 1);
  });
});
