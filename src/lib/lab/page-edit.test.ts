import { describe, expect, it } from 'vitest';
import { LAB_EXAMPLES } from '@/data/lab-examples';
import { addPiece, copyPart, movePart, pageInFrame, partsOf, setAttribute, setStyle, setWords, takeAway, withNumbers } from './page-edit';

const page = '<!DOCTYPE html>\n<html>\n<head><title>Hi</title><style>h1 > a { color: red }</style></head>\n<body>\n  <h1 class="big">Hello</h1>\n  <!-- <p>not here</p> -->\n  <div>\n    <p>One<br>two</p>\n    <img src="a.png" alt="x > y">\n  </div>\n  <script>if (1 < 2) document.write("<b>no</b>")</script>\n</body>\n</html>';
const at = (tag: string, html = page) => partsOf(html).findIndex((one) => one.tag === tag);

describe('changing a page by pressing on it', () => {
  it('numbers only what is on the page', () => {
    expect(partsOf(page).map((one) => one.tag)).toEqual(['h1', 'div', 'p', 'img']);
    expect(partsOf(page).map((one) => one.words)).toEqual([true, false, true, false]);
    expect(withNumbers(page)).toContain('<h1 data-rc="0" data-rcw class="big">');
    expect(withNumbers(page).split('\n')).toHaveLength(page.split('\n').length);
  });
  it('writes words back safely, and touches nothing else', () => {
    expect(setWords(page, at('h1'), 'Ada & <Tobi>')).toBe(page.replace('Hello', 'Ada &amp; &lt;Tobi&gt;'));
    expect(setWords(page, at('p'), 'One\nthree\n')).toContain('<p>One<br>three</p>');
    expect(setWords(page, at('div'), 'gone')).toBe(page);
  });
  it('changes colours, pictures and links in place', () => {
    const red = setStyle(page, at('h1'), 'color', '#ff0000');
    expect(red).toContain('<h1 style="color: #ff0000" class="big">');
    expect(setStyle(red, at('h1'), 'color', '#00ff00')).toContain('style="color: #00ff00"');
    expect(setStyle(setStyle(red, 0, 'font-size', '40px'), 0, 'color', '')).toContain('style="font-size: 40px"');
    expect(setAttribute(page, at('img'), 'src', 'b.png')).toContain('<img src="b.png" alt="x > y">');
  });
  it('copies, moves and takes away whole parts', () => {
    expect(copyPart(page, at('h1')).match(/<h1/g)).toHaveLength(2);
    expect(takeAway(page, at('div'))).not.toMatch(/<div|<img/);
    const moved = movePart(page, at('div'), -1)!;
    expect(moved.html.indexOf('<div>')).toBeLessThan(moved.html.indexOf('<h1'));
    expect(partsOf(moved.html)[moved.at].tag).toBe('div');
    expect(movePart(moved.html, moved.at, 1)!.html).toBe(page);
    expect(movePart(page, at('h1'), -1)).toBeNull();
    expect(addPiece(page, '<hr>', at('h1'))).toContain('Hello</h1>\n<hr>');
    expect(addPiece('<p>a', '<hr>', null)).toBe('<p>a\n<hr>\n');
  });
  it('keeps the learner’s line numbers, and reads every example', () => {
    expect(pageInFrame(page, true, 0).split('\n')).toHaveLength(page.split('\n').length);
    for (const idea of LAB_EXAMPLES.html) expect(partsOf(idea.code).filter((one) => one.words).length, idea.name).toBeGreaterThan(1);
  });
});
