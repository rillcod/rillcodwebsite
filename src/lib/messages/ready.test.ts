import { describe, expect, it } from 'vitest';
import { fillGaps, gapKind, gapsIn, NEWSLETTER_STARTERS, READY_MESSAGES, sayGap } from './ready';

describe('ready messages', () => {
  it('fills the gaps it knows and leaves the others and the links', () => {
    expect(fillGaps('[school] on [test date], see [here](https://a.com)', { school: 'Regila' })).toBe('Regila on [test date], see [here](https://a.com)');
    expect(gapsIn('[a gap] [a gap] [x](https://a.com)', '[other]')).toEqual(['a gap', 'other']);
  });
  it('never puts an empty value in', () => expect(fillGaps('[school]', { school: ' ' })).toBe('[school]'));
  it('asks for a date with a date box and says it in words', () => {
    expect(['test date', 'first day of next term', 'start time', 'message', 'place'].map(gapKind)).toEqual(['date', 'date', 'time', 'long', 'text']);
    expect(sayGap('test date', '2027-01-11')).toBe('Monday 11 January 2027');
    expect(sayGap('start time', '14:05')).toBe('2:05 pm');
  });
  it('never threatens a family or promises what we do not do', () => {
    const all = [...READY_MESSAGES.map((m) => m.text), ...NEWSLETTER_STARTERS.map((s) => s.content)].join('\n');
    expect(all).not.toMatch(/barred|suspend|penalt|lose \d+%|scholarship|final notice/i);
  });
  it('has its own name for each', () => expect(new Set(READY_MESSAGES.map((m) => m.id)).size).toBe(READY_MESSAGES.length));
});
