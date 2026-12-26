import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LearnerBar, LearnerComments, LearnerMarks } from './LearnerScreen';
import { ClassBoard, type LearnerRow } from './ResultScreens';

const nothing = () => {};
const rows: LearnerRow[] = [
  { id: 'a', name: 'Ada Obi', note: 'JSS 1', state: 'out' },
  { id: 'b', name: 'Bola Ahmed', note: 'JSS 1', state: 'draft' },
  { id: 'c', name: 'Chidi Nwosu', note: 'JSS 1', state: 'none' },
];
const bar = { name: 'Bola Ahmed · JSS 1', at: 1, list: rows, others: [], back: 'JSS 1', onBack: nothing, onJump: nothing, onOther: nothing, message: null, last: false, busy: false, publishing: false, published: false, onSave: nothing, onPublish: nothing };
const button = (html: string, name: string) => html.match(new RegExp(`<button[^>]*aria-label="${name}"[^>]*>`))?.[0] ?? '';

describe('result screens', () => {
  it('shows who is open in the one bar, and where in the class', () => {
    const html = renderToStaticMarkup(<LearnerBar {...bar} issue={null} />);
    expect(html).toContain('placeholder="Bola Ahmed · JSS 1"');
    expect(html).toContain('2/3');
    expect(button(html, 'Publish and next')).not.toMatch(/ disabled=/);
  });

  it('says what is missing and will not publish until it is there', () => {
    const html = renderToStaticMarkup(<LearnerBar {...bar} issue="add at least one mark." />);
    expect(html).toContain('Before you publish: add at least one mark.');
    expect(button(html, 'Publish and next')).toMatch(/ disabled=/);
    expect(button(html, 'Save and next')).not.toMatch(/ disabled=/);
  });

  it('never offers to publish a published result again', () => {
    expect(renderToStaticMarkup(<LearnerBar {...bar} issue={null} published />)).not.toContain('Publish and next');
  });

  it('takes typed marks for tests and exam, and a slider only for class work', () => {
    const html = renderToStaticMarkup(<LearnerMarks papers={[{ key: 'first_test', label: 'First Test', earned: '15', max: 20, onEarned: nothing, onMax: nothing }]}
      habits={[{ key: 'attendance', label: 'Attendance', value: '', marked: '80', onValue: nothing }]} total="75%" verdict="A1 · Excellent result" splits={[]} onFill={nothing} disabled />);
    expect(html.match(/type="range"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Attendance slider"');
    expect(html).toContain('Use 80% from the records');
    expect(html).toMatch(/^<fieldset disabled/);
  });

  it('marks each comment as written or needed and offers undo', () => {
    const box = { hint: '', about: '', quick: [{ label: 'Check work', text: 'Should check work.' }], seen: [], ideas: [], onValue: nothing, onQuick: nothing, onIdea: nothing, onClear: nothing, onWrite: nothing };
    const html = renderToStaticMarkup(<LearnerComments boxes={[{ ...box, key: 'key_strengths', label: 'Key Strengths', value: 'Works well.' }, { ...box, key: 'areas_for_growth', label: 'Areas for Growth', value: '' }]}
      limit={300} max={600} writing={false} canWrite onWrite={nothing} onQuickComments={nothing} undo={nothing} undoWords="Your earlier words were replaced by the new draft." disabled={false} />);
    expect(html).toContain('Written');
    expect(html).toContain('Needed');
    expect(html).toContain('>Undo</button>');
  });

  it('asks for a missing course before any marks can be typed', () => {
    const board = { name: 'JSS 1', course: '', classes: [], classId: 'x', onClass: nothing, terms: [], term: '', onTerm: nothing, onBack: nothing, rows, others: [], onOpen: nothing, onOpenOther: nothing, sheet: <p>THE SHEET</p>, whole: true, onWhole: nothing, parentsHref: null };
    expect(renderToStaticMarkup(<ClassBoard {...board} ask={<p>Which course?</p>} />)).not.toContain('THE SHEET');
    const html = renderToStaticMarkup(<ClassBoard {...board} />);
    expect(html).toContain('THE SHEET');
    expect(html).toContain('1 of 3 published · 1 draft · 1 to start');
  });
});
