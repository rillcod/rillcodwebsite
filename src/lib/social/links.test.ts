import { describe, expect, it } from 'vitest';
import { readRules } from '@/lib/config/platform-rules';
import { socialLinks } from './links';

const links = (saved: Record<string, string>) => socialLinks(readRules('lms.ops.social', JSON.stringify(saved)));
const none = { social_tiktok: '', social_x: '', social_instagram: '', social_threads: '', social_facebook: '', social_youtube: '', social_linkedin: '' };

describe('social media links', () => {
  it('sends TikTok to the right page, and shows only places that have a name', () => {
    expect(socialLinks()[0]).toEqual({ place: 'tiktok', name: 'TikTok', handle: '@rillcodtech', href: 'https://www.tiktok.com/@rillcodtech' });
    expect(socialLinks().map((link) => link.href)).toEqual(['https://www.tiktok.com/@rillcodtech', 'https://x.com/rillcod_', 'https://www.instagram.com/rillcod', 'https://www.threads.com/@rillcod', 'https://www.facebook.com/rillcodd', 'https://www.youtube.com/@rillcodtech', 'https://www.linkedin.com/company/rillcod']);
    expect(links(none)).toEqual([]);
  });
  it('takes a name or a whole address', () => {
    expect(links({ ...none, social_instagram: '@my.school' })[0].href).toBe('https://www.instagram.com/my.school');
    expect(links({ ...none, social_tiktok: 'https://www.tiktok.com/@abc?lang=en' })[0]).toMatchObject({ handle: '@abc', href: 'https://www.tiktok.com/@abc' });
    expect(links({ ...none, social_x: 'twitter.com/abc' })[0].href).toBe('https://twitter.com/abc');
  });
  it('never links to another website', () => {
    expect(links({ ...none, social_tiktok: 'https://bad.example/@abc', social_x: 'javascript:alert(1)', social_facebook: 'two words' })).toEqual([]);
  });
});
