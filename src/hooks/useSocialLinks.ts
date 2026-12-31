'use client';

import { useEffect, useState } from 'react';
import { socialLinks, type SocialLink } from '@/lib/social/links';

let asked: Promise<SocialLink[] | null> | null = null;

/** Our social media pages. The usual ones show at once; what the office saved in Settings follows. */
export function useSocialLinks(): SocialLink[] {
  const [links, setLinks] = useState<SocialLink[]>(() => socialLinks());
  useEffect(() => {
    let gone = false;
    asked ??= fetch('/api/social-links').then(async (res) => (res.ok ? (await res.json()).data ?? null : null)).catch(() => null);
    void asked.then((saved) => { if (saved && !gone) setLinks(saved); });
    return () => { gone = true; };
  }, []);
  return links;
}
