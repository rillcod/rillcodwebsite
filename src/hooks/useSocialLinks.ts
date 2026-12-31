'use client';

import { useEffect, useState } from 'react';
import { socialLinks, type SocialLink } from '@/lib/social/links';

type Answer = { data: SocialLink[] | null; articles: boolean };
let asked: Promise<Answer | null> | null = null;
const ask = () => (asked ??= fetch('/api/social-links').then(async (res) => (res.ok ? (await res.json()) as Answer : null)).catch(() => null));

/** Our social media pages. The usual ones show at once; what the office saved in Settings follows. */
export function useSocialLinks(): SocialLink[] {
  const [links, setLinks] = useState<SocialLink[]>(() => socialLinks());
  useEffect(() => {
    let gone = false;
    void ask().then((saved) => { if (saved?.data && !gone) setLinks(saved.data); });
    return () => { gone = true; };
  }, []);
  return links;
}

/** The link to our articles shows only once there is one to read. */
export function useHasArticles(): boolean {
  const [any, setAny] = useState(false);
  useEffect(() => {
    let gone = false;
    void ask().then((saved) => { if (!gone) setAny(!!saved?.articles); });
    return () => { gone = true; };
  }, []);
  return any;
}
