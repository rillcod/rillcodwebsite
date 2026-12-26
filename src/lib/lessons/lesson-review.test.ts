import { describe, expect, it } from 'vitest';
import { askToFix, lessonReviewPrompt, mend, readFindings, recentRules, rulesToRemember } from './lesson-review';

const finding = { quote: 'Python prints "2" here', wrong: 'It prints 3.', fix: 'Say 3.', rule: 'Work out every result by hand before writing it.' };
const lesson = JSON.stringify({ content: 'Run it.\nPython prints "2" here, so count again.' });

describe('the second reader', () => {
  it('keeps a finding that points at real words, once', () => {
    expect(readFindings({ findings: [finding, finding] }, lesson)).toEqual([finding]);
    expect(askToFix([finding])[0]).toContain('It prints 3. Say 3.');
  });
  it('drops guesses, empty ones and nonsense', () => {
    expect(readFindings({ findings: [{ ...finding, quote: 'The robot flies away' }, { ...finding, fix: '' }, null, 'x'] }, lesson)).toEqual([]);
    expect(readFindings(null, lesson)).toEqual([]);
  });
  it('reads with doubt, and with what went wrong before', () => {
    const prompt = lessonReviewPrompt({ topic: 'Lists', grade: 'JSS 1', lesson, learnt: ['Never invent how a machine did something.'] });
    expect(prompt).toContain('Never invent how a machine did something.');
    expect(prompt).toContain('do not stop at them');
  });
});

describe('small mistakes', () => {
  const layout = [{ type: 'callout', content: 'Hint: use repeat 40.', about: { title: 'repeat 40' } }, { type: 'text', content: 'Turn it. Turn it.' }];
  it('are put right in place, and the news keeps its own words', () => {
    const { written, left } = mend(layout, [{ ...finding, quote: 'repeat 40', better: 'repeat $& 100' }]);
    expect(written[0]).toEqual({ type: 'callout', content: 'Hint: use repeat $& 100.', about: { title: 'repeat 40' } });
    expect(left).toEqual([]);
  });
  it('are left for a person when it is not certain which words are meant', () => {
    const twice = { ...finding, quote: 'Turn it.', better: 'Spin it.' };
    expect(mend(layout, [twice, finding])).toEqual({ written: layout, left: [twice, finding] });
  });
});

describe('what is remembered', () => {
  it('puts the mistake that keeps coming back first', () => {
    const rules = rulesToRemember([{ metadata: { learnt: ['Explain every new word before using it.'] } }, { metadata: { learnt: [finding.rule] } }, { metadata: { learnt: [finding.rule, 'x'] } }, { metadata: null }]);
    expect(rules).toEqual([finding.rule, 'Explain every new word before using it.']);
  });
  it('never stops a lesson when the memory cannot be read', async () => {
    expect(await recentRules({ from: () => { throw new Error('down'); } })).toEqual([]);
  });
});
