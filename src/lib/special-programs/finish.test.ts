import { describe, expect, it } from 'vitest';
import { finishWords } from './finish-words';

describe('finishing a programme', () => {
  it('says what closes and who has no result', () => {
    expect(finishWords('Summer', { classes: 2, learners: 13, without_result: 13 })).toContain('2 classes with 13 learners. None of them has a published result yet.');
    expect(finishWords('Summer', { classes: 1, learners: 5, without_result: 1 })).toContain('1 of them does not have');
    expect(finishWords('Summer', { classes: 1, learners: 1, without_result: 0 })).not.toContain('result');
  });
});
