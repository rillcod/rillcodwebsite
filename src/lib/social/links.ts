import { readRules, type RuleValues } from '@/lib/config/platform-rules';

export type SocialPlace = 'tiktok' | 'x' | 'instagram' | 'threads' | 'facebook' | 'youtube' | 'linkedin';
export type SocialLink = { place: SocialPlace; name: string; handle: string; href: string };

type Names = RuleValues<'lms.ops.social'>;
const PLACES: Array<{ place: SocialPlace; name: string; key: keyof Names; hosts: string[]; link: (handle: string) => string }> = [
  { place: 'tiktok', name: 'TikTok', key: 'social_tiktok', hosts: ['tiktok.com'], link: (h) => `https://www.tiktok.com/@${h}` },
  { place: 'x', name: 'X', key: 'social_x', hosts: ['x.com', 'twitter.com'], link: (h) => `https://x.com/${h}` },
  { place: 'instagram', name: 'Instagram', key: 'social_instagram', hosts: ['instagram.com'], link: (h) => `https://www.instagram.com/${h}` },
  { place: 'threads', name: 'Threads', key: 'social_threads', hosts: ['threads.com', 'threads.net'], link: (h) => `https://www.threads.com/@${h}` },
  { place: 'facebook', name: 'Facebook', key: 'social_facebook', hosts: ['facebook.com', 'fb.com'], link: (h) => `https://www.facebook.com/${h}` },
  { place: 'youtube', name: 'YouTube', key: 'social_youtube', hosts: ['youtube.com'], link: (h) => `https://www.youtube.com/@${h}` },
  { place: 'linkedin', name: 'LinkedIn', key: 'social_linkedin', hosts: ['linkedin.com'], link: (h) => `https://www.linkedin.com/company/${h}` },
];

/** The office may type "@name", "name" or paste the whole address. An empty or wrong one shows nothing. */
export function socialLinks(names: Names = readRules('lms.ops.social', null)): SocialLink[] {
  return PLACES.flatMap(({ place, name, key, hosts, link }) => {
    const typed = String(names[key] ?? '').trim();
    if (!typed) return [];
    if (/[/:]/.test(typed)) {
      try {
        const url = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
        const host = url.hostname.toLowerCase().replace(/^(www|m|web)\./, '');
        const last = url.pathname.split('/').filter(Boolean).pop();
        if (!hosts.includes(host) || !last) return [];
        return [{ place, name, handle: `@${last.replace(/^@/, '')}`, href: `https://${url.host}${url.pathname}${/profile\.php$/.test(url.pathname) ? url.search : ''}` }];
      } catch { return []; }
    }
    const handle = typed.replace(/^@/, '');
    return /^[\w.-]+$/.test(handle) ? [{ place, name, handle: `@${handle}`, href: link(handle) }] : [];
  });
}
