import { describe, expect, it } from 'vitest';
import { readPastedCards } from './paste';
import { cardSheetHtml } from './card-sheet';

const pairs = (value: unknown) => readPastedCards(value).map((c) => [c.front, c.back]);

describe('cards a teacher pastes', () => {
  it('keeps commas, quotes and new lines inside an answer', () => {
    expect(pairs('front,back\n"What is a loop?","A repeat, again and again"\n"Say ""Hi""","Line one\nline two"')).toEqual([
      ['What is a loop?', 'A repeat, again and again'], ['Say "Hi"', 'Line one\nline two'],
    ]);
  });
  it('reads two columns copied from a sheet, and simple lines', () => {
    expect(pairs('Question\tAnswer\nWhat is a sprite?\tA character, or a thing')).toEqual([['What is a sprite?', 'A character, or a thing']]);
    expect(pairs('Sprite = a character\nLoop = a repeat')).toEqual([['Sprite', 'a character'], ['Loop', 'a repeat']]);
  });
  it('takes back the copy it saved', () => {
    expect(pairs(JSON.stringify({ deck: { title: 'x' }, cards: [{ front: 'a', back: 'b' }] }))).toEqual([['a', 'b']]);
    expect(pairs([{ question: 'a', answer: 'b' }])).toEqual([['a', 'b']]);
  });
  it('leaves out half cards', () => expect(pairs('only a question,')).toEqual([]));
});

describe('cards on paper', () => {
  it('prints code as it was typed and never as part of the page', () => {
    const html = cardSheetHtml({ title: 'Tags & more', cards: [{ front: 'What does `<h1>` do?', back: '**Big** heading' }] }, 'https://x');
    expect(html).toContain('<code>&lt;h1&gt;</code>');
    expect(html).toContain('<b>Big</b> heading');
    expect(html).toContain('Tags &amp; more');
  });
});
