import { describe, expect, it } from 'vitest';
import { buildRillcodTransactionalEmailHtml, buildWeekDoneEmail, finishEmailHtml } from './rillcod-transactional-email';

describe('the last step before an email leaves', () => {
  it('puts our design round a bare text, once', () => {
    const html = finishEmailHtml('<p>Hello</p>', { subject: 'A <b>note</b>', automated: false });
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('A &lt;b&gt;note&lt;/b&gt;');
    expect(finishEmailHtml(html, { subject: 'x', automated: false })).toBe(html);
  });
  it('keeps the automatic line inside the page and never twice', () => {
    const page = buildRillcodTransactionalEmailHtml({ title: 'Hi', bodyHtml: 'x' });
    const once = finishEmailHtml(page, { subject: 'Hi', automated: true });
    expect(once.indexOf('automated service message')).toBeLessThan(once.indexOf('</body>'));
    expect(once.trim().endsWith('</html>')).toBe(true);
    expect(finishEmailHtml(once, { subject: 'Hi', automated: true })).toBe(once);
  });
  it('never lets a typed name become a link', () => {
    expect(buildWeekDoneEmail({ parentName: '<a href="http://bad.test">win</a>', childName: 'Ada', part: 'Part 1', week: 2 })).not.toContain('<a href="http://bad.test"');
  });

  it('fits a phone: the page shrinks instead of being cut', () => {
    expect(buildWeekDoneEmail({ part: 'Part 1', week: 3 })).toContain('width:100%;max-width:600px');
  });
});
