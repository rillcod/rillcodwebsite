import { describe, expect, it } from 'vitest';
import { closeLooks, notesParts, keepCode } from './notes-parts';

const notes = '## Ada and her list\n\nThe wind took it.\n\nLook closely: counting starts at 0.\n\n## The mistake to watch for\n\nWrong:\n```python\n# Answer: 3\n\nprint(x)\n```\n\n## Three questions\n\n1. What does it print?\nAnswer: 4, because there are four.\n\n**Question 2:** Which line is wrong?\n**Answer:** The first.\n\nQuestion asked: Why?\n\nAnswer: Counting starts at 0.';

describe('notes a learner can use', () => {
  const parts = notesParts(notes);
  it('finds each part and what kind it is', () => {
    expect(parts.map((part) => [part.title, part.kind])).toEqual([['Ada and her list', 'part'], ['The mistake to watch for', 'mistake'], ['Three questions', 'questions']]);
    expect(parts[1].text).toContain('# Answer: 3\n\nprint(x)');
  });
  it('keeps every answer behind its own question', () => {
    expect(parts[2].questions).toEqual([{ ask: 'What does it print?', answer: '4, because there are four.' }, { ask: 'Which line is wrong?', answer: 'The first.' }, { ask: 'Why?', answer: 'Counting starts at 0.' }]);
  });
  it('lifts out the fine detail', () => {
    expect(closeLooks(parts[0].text)).toEqual([{ close: false, text: 'The wind took it.' }, { close: true, text: 'Counting starts at 0.' }]);
    expect(closeLooks('```\na\n\nLook closely\n```')).toHaveLength(1);
  });
  it('still shows old notes with no headings', () => {
    expect(notesParts('Just words.')).toEqual([{ title: '', kind: 'part', text: 'Just words.', questions: [] }]);
  });
});

describe('code inside a question', () => {
  it('keeps every line and every space', () => {
    expect(keepCode('What must you change?\nfor friend in friends:\n    print(friend)\nprint(len(friends))')).toBe('What must you change?\n\n```\nfor friend in friends:\n    print(friend)\nprint(len(friends))\n```');
  });
  it('parts a label from its code', () => {
    expect(keepCode('Wrong line: print(x[9])  # no ninth item\nRight line: print(x[1])')).toBe('Wrong line:\n\n```\nprint(x[9])  # no ninth item\n```\n\nRight line:\n\n```\nprint(x[1])\n```');
  });
  it('leaves ordinary writing and finished boxes alone', () => {
    for (const words of ['Ada has a list.\nIf it rains: stay in.\nFor example, two songs.', '1. Plan it\n2. Draw it (on paper)', 'Run this:\n```python\nx = 1\n```', 'x = 1']) expect(keepCode(words)).toBe(words);
  });
});
