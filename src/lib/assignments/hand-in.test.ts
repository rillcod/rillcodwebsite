import { describe, expect, it } from 'vitest';
import { answeredOnPaper, answersOf, extrasOf, filesOf, handInState } from './hand-in';

describe('handing in work', () => {
  const none = { questions: 0, answered: 0, files: 0, text: '', code: '' };
  it('lets a photo alone be handed in, for any kind of work', () => {
    expect(handInState({ ...none, files: 1 })).toEqual({ ready: true, line: '1 file added' });
    expect(handInState({ ...none, questions: 5, files: 2 })).toEqual({ ready: true, line: '2 files added' });
  });
  it('says what is missing instead of only turning the button grey', () => {
    expect(handInState(none).ready).toBe(false);
    expect(handInState({ ...none, text: '   ' }).line).toContain('Add a photo or write');
    expect(handInState({ ...none, questions: 3 }).line).toContain('Answer a question');
  });
  it('counts answers and files together', () => {
    expect(handInState({ ...none, questions: 5, answered: 3, files: 1 }).line).toBe('3 of 5 questions answered, 1 file added');
    expect(handInState({ ...none, code: 'print(1)' })).toEqual({ ready: true, line: 'Ready to hand in' });
  });
  it('finds every file once, from the new list, the old single file and the old step photos', () => {
    const work = { file_url: 'a', attachments: [{ url: 'a', name: 'A' }, { url: 'b', name: 'B' }], answers: { 0: 'x', snapshots: [{ url: 'c', name: 'C', caption: 'Step 1' }, { url: 'b' }] } };
    expect(filesOf(work).map((f) => f.url)).toEqual(['a', 'b', 'c']);
    expect(filesOf({ file_url: 'z' }).map((f) => f.url)).toEqual(['z']);
    expect(filesOf({ attachments: [null, {}, { url: 5 }] })).toEqual([]);
    expect(filesOf(null)).toEqual([]);
  });
  it('reads typed answers without the step photos', () => {
    expect(answersOf({ 0: 'x', 2: null, snapshots: [] })).toEqual({ 0: 'x', 2: '' });
    expect(answersOf(null)).toEqual({});
  });
});

describe('work done on paper', () => {
  it('is not scored 0 by the answer key', () => {
    const photo = { attachments: [{ url: 'a.jpg', name: 'a' }], answers: null };
    expect(answeredOnPaper(photo, 2)).toBe(true);
    expect(answeredOnPaper({ ...photo, answers: { 0: 'Hi' } }, 2)).toBe(true);
    expect(answeredOnPaper({ ...photo, answers: { 0: 'Hi', 1: 'True' } }, 2)).toBe(false);
    expect(answeredOnPaper({ answers: { 0: 'Hi' } }, 2)).toBe(false);
  });

  it('shows project links, code and screenshots too', () => {
    const work = { answers: { links: ['https://a.ng', 'javascript:x'], code: 'print(1)', screenshot_url: 's.png' } };
    expect(extrasOf(work)).toEqual({ links: ['https://a.ng'], code: 'print(1)', explanation: '' });
    expect(filesOf(work).map((file) => file.url)).toEqual(['s.png']);
  });
});
