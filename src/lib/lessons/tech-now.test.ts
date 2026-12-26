import { describe, expect, it } from 'vitest';
import { readFeed, storiesFor } from './tech-now';

const now = Date.parse('2026-12-26');
const item = (title: string, date = 'Thu, 17 Dec 2026 11:30:00 +0000', link = 'https://example.org/a') => `<item><title>${title}</title><link>${link}</link><pubDate>${date}</pubDate><description><![CDATA[<p>Coders use a new <b>app</b> &#8211; it&#8217;s quick.</p>]]></description></item>`;

describe('true stories for a lesson', () => {
  it('reads the words, the link and the date', () => {
    expect(readFeed(item('Robots learn to fold &amp; pack'), 'MIT News', now)).toEqual([{ title: 'Robots learn to fold & pack', about: 'Coders use a new app – it’s quick.', url: 'https://example.org/a', source: 'MIT News', date: '2026-12-17' }]);
  });
  it('leaves out what is old, not for children, or has no safe link', () => {
    for (const bad of [item('Old', 'Thu, 17 Dec 2025 11:30:00 +0000'), item('Drones go to war'), item('App for betting on games'), item('Code', undefined, 'javascript:alert(1)')]) expect(readFeed(bad, 'x', now)).toEqual([]);
  });
  it('picks one that fits the topic, or none', () => {
    const stories = readFeed(item('A robot that climbs') + item('How coders check AI programs'), 'IEEE Spectrum', now);
    expect(storiesFor('Sensors on a robot', stories)[0].title).toBe('A robot that climbs');
    expect(storiesFor('Python lists', stories)[0].title).toBe('How coders check AI programs');
    expect(storiesFor('Our school song', stories)).toEqual([]);
  });
});
