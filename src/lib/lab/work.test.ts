import { describe, expect, it } from 'vitest';
import { LAB_EXAMPLES } from '@/data/lab-examples';
import { robotFloor, robotPath } from './robot';
import { scratchSteps } from './scratch-steps';
import { byTerm, codeHandedIn, codeIn, handInText, PLAY_LANGUAGES, termOf, whereWeAre, type Term } from './work';

const T = (id: string, label: string, year: string, from: string, to: string): Term => ({ id, term_label: label, academic_year: year, start_date: from, end_date: to });
const terms = [T('a', 'Third Term', '2025/2026', '2026-04-30', '2026-08-05'), T('b', 'First Term', '2026/2027', '2026-09-01', '2026-12-20'), T('c', 'Second Term', '2026/2027', '2027-01-08', '2027-04-15')];

describe('work by term', () => {
  it('counts a holiday with the term that ended', () => {
    expect(termOf('2026-11-22T08:44:43Z', terms)?.id).toBe('b');
    expect(termOf('2026-12-31', terms)?.id).toBe('b');
    expect(termOf('2020-01-01', terms)).toBeNull();
  });
  it('says the term and week, or when school begins again', () => {
    expect(whereWeAre('2026-09-15', terms).says).toBe('First Term 2026/2027, week 3');
    expect(whereWeAre('2026-12-31', terms).says).toBe('Holiday. Second Term 2026/2027 begins on 8 January');
    expect(whereWeAre('2027-05-01', terms).says).toBe('Second Term 2026/2027 has ended');
  });
  it('puts this term first and never mixes terms', () => {
    const groups = byTerm([{ created_at: '2026-06-16T10:00:00Z' }, { created_at: '2026-11-22T10:00:00Z' }], terms);
    expect(groups.map((group) => group.name)).toEqual(['First Term 2026/2027', 'Third Term 2025/2026']);
  });
});

describe('code from the lesson', () => {
  it('reads the pages and the notes, once each', () => {
    const code = 'print("Hello from class")';
    expect(codeIn({ content_layout: [{ type: 'code', language: 'python', content: code }, { type: 'scratch', blocks: ['when green flag clicked', 'move (10) steps'] }, { type: 'quiz' }], lesson_notes: `Try it\n\`\`\`python\n${code}\n\`\`\`` }))
      .toEqual([{ language: 'python', code }, { language: 'scratch', code: 'when green flag clicked\nmove (10) steps' }]);
    expect(codeIn({ content_layout: null, lesson_notes: null })).toEqual([]);
  });
});

describe('handing in', () => {
  it('is read back by the hand-in page', () => {
    const text = handInText('print(1)\n', '1\n');
    expect(/^```\n([\s\S]*?)\n```\n\n(?:Output:\n([\s\S]*?)\n\n)?([\s\S]*)$/.exec(text)?.slice(1, 3)).toEqual(['print(1)', '1']);
    expect(codeHandedIn(text)).toBe('print(1)');
    expect(codeHandedIn('```python\nprint(2)\n```\n\nOutput:\n2')).toBe('print(2)');
  });
});

describe('robot', () => {
  it('drives a square and comes home', () => {
    const square = Array.from({ length: 4 }, () => [{ do: 'move', by: 100 }, { do: 'turn', by: 90 }] as const).flat();
    const spots = robotPath(square);
    expect(spots.at(-1)).toMatchObject({ x: 0, y: 0, angle: 360 });
    expect(spots.filter((spot) => spot.line)).toHaveLength(4);
  });
  it('keeps a long drive in the picture and draws nothing with the pen up', () => {
    const spots = robotPath([{ do: 'pen', by: false }, { do: 'move', by: 2000 }]);
    const floor = robotFloor(spots);
    expect(floor.x + floor.size).toBeGreaterThan(2000);
    expect(spots.some((spot) => spot.line)).toBe(false);
  });
});

describe('ideas', () => {
  it('has some for everything that can be made, and Scratch ones run', () => {
    for (const { id } of PLAY_LANGUAGES) expect(LAB_EXAMPLES[id].length, id).toBeGreaterThanOrEqual(3);
    for (const idea of LAB_EXAMPLES.scratch) expect(scratchSteps(idea.code.split('\n')).length, idea.name).toBeGreaterThanOrEqual(3);
  });
});
