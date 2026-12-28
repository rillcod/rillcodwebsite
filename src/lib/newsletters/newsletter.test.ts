// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { newsletterPlainText, renderMarkdown } from '@/lib/newsletter-markdown';
import { newsletterFileName, newsletterHtml, pageCuts, unfilledGaps } from './document';
import { linkAddress, pageToText, textToPage } from './editor';
import { NEWSLETTER_STARTERS } from '@/lib/messages/ready';

describe('newsletter text', () => {
  it('makes safe links only, and keeps typed markup as text', () => {
    expect(renderMarkdown('See [our site](https://a.com/x*y*z?a=1&b=2).')).toContain('<a href="https://a.com/x*y*z?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">our site</a>');
    expect(renderMarkdown('[bad](javascript:alert(1))')).not.toContain('<a ');
    expect(renderMarkdown('[x](https://a.com/"onmouseover="y)')).not.toContain('"onmouseover');
    expect(renderMarkdown('<img src=x onerror=alert(1)>')).not.toContain('<img');
  });

  it('reads as plain words in lists', () => {
    expect(newsletterPlainText('## Dates\n- **Monday** at [school](https://a.com)')).toBe('Dates\n• Monday at school');
  });

  it('finds gaps nobody filled in, but not links', () => {
    expect(unfilledGaps('News for [month]', 'Starts [date], see [here](https://a.com), again [date].')).toEqual(['month', 'date']);
    for (const starter of NEWSLETTER_STARTERS) expect(unfilledGaps(starter.title, starter.content).length).toBeGreaterThan(0);
  });
});

describe('newsletter page', () => {
  it('prints the real phone number, escapes the title and carries no empty stamp', () => {
    const html = newsletterHtml({ title: 'Fun <b>day</b>', content: 'Hello', issue: '5', date: '2026-12-01T10:00:00Z' });
    expect(html).toContain('0811 660 0091');
    expect(html).not.toMatch(/\{brandContact|Stamp|<b>day/);
    expect(html).toContain('Issue 5');
    expect(html).toContain('1 December 2026');
  });

  it('ends PDF pages between lines, and only splits what is taller than a page', () => {
    const lines = Array.from({ length: 30 }, (_, i) => ({ top: i * 70, bottom: i * 70 + 60 }));
    const pages = pageCuts(lines, 2100, 1000);
    expect(pages[0].end).toBe(980);
    for (const { start, end } of pages) {
      expect(end - start).toBeLessThanOrEqual(1000);
      expect(lines.every((l) => l.bottom <= end || l.top >= end)).toBe(true);
    }
    expect(pages.at(-1)!.end).toBe(2100);
    expect(pageCuts([{ top: 0, bottom: 2500 }], 2500, 1000).map((p) => p.end)).toEqual([1000, 2000, 2500]);
    expect(pageCuts([], 400, 1000)).toEqual([{ start: 0, end: 400 }]);
  });

  it('names the file safely', () => {
    expect(newsletterFileName('Term / dates: 2026?')).toBe('Term_dates_2026.pdf');
    expect(newsletterFileName('///')).toBe('Newsletter.pdf');
  });
});

describe('typing page', () => {
  const page = (html: string) => { const el = document.createElement('div'); el.innerHTML = html; return pageToText(el); };

  it('gives back the same words it was given', () => {
    const text = 'Dear Parents,\n\n## Dates\n\n- **Monday** 11 January\n- Call [the office](tel:0811)\n\n1. First\n2. Second\n\n---\n\nThank *you*.';
    expect(page(textToPage(text))).toBe(text);
    for (const starter of NEWSLETTER_STARTERS) expect(page(textToPage(starter.content))).toBe(starter.content);
  });

  it('keeps the sense of pasted pages and drops the rest', () => {
    expect(page('<style>x</style><h2 style="color:red">News</h2><div>One <b>two </b>three</div><script>bad()</script><p>a<br>b</p>')).toBe('## News\n\nOne **two** three\n\na\n\nb');
    expect(page('<ul><li>A<ul><li>B</li></ul></li><li><p>C</p></li></ul><table><tr><td>Test</td><td>5 May</td></tr></table>')).toBe('- A\n- B\n- C\n\nTest · 5 May');
    expect(page('<a href="javascript:alert(1)">x</a> <b>a</b><b>b</b>')).toBe('x **ab**');
  });

  it('understands websites, email and phone numbers', () => {
    expect(['rillcod.com', 'a@b.com', '0811 660 0091', 'https://x.com/a', 'hello there'].map(linkAddress)).toEqual(['https://rillcod.com', 'mailto:a@b.com', 'tel:08116600091', 'https://x.com/a', null]);
  });
});
