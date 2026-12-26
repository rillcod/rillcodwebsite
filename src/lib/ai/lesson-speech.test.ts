import { describe, expect, it } from 'vitest';
import { lessonSpeech, speechPieces } from './lesson-speech';
import { toSpeechText } from './speech-text';

describe('reading a lesson aloud', () => {
  it('says what a teacher would say, in the order of the page, without code or signs', () => {
    const said = lessonSpeech({ blocks: [
      { type: 'text', content: '“You dropped a name,” says Mr Obi. 🎉\n\n**What just happened**\n1. `print(friends[0])` shows Ada.\n```python\nfor x in y:\n```' },
      { type: 'code', content: 'print(1)' }, { type: 'callout', style: 'warning', content: 'Lists start at 0.' },
      { type: 'quiz', question: 'What shows?', options: ['Ada', 'Tobi'] }, { type: 'lottie' },
    ] }).map((part) => part.words).join(' ');
    expect(said).not.toMatch(/[`*#[\]_{}🎉]|for x in y/u);
    expect(said).toMatch(/You dropped a name/);
    expect(said).toMatch(/Watch out\. Lists start at 0\..*What shows\? A\. Ada\. B\. Tobi\./);
  });
  it('speaks code words, blanks, money and classes the way people do', () => {
    expect(toSpeechText('Use `friends.append("Musa")` now.')).toBe('Use friends append Musa now.');
    expect(toSpeechText('Write ____ in the gap.')).toBe('Write blank in the gap.');
    expect(toSpeechText('It costs ₦500 for JSS 2 and SS1.')).toBe('It costs 500 naira for J S S 2 and S S 1.');
  });
  it('stops only at the end of a sentence', () => {
    const pieces = speechPieces('This is one sentence. '.repeat(100));
    expect(pieces.every((piece) => piece.length <= 600 && piece.endsWith('.'))).toBe(true);
  });
});
