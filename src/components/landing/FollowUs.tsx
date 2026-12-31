'use client';

import { useSocialLinks } from '@/hooks/useSocialLinks';
import { TikTokMark } from './TikTokMark';

/** TikTok, right after the opening screen. It goes away by itself if the office clears the name in Settings. */
export default function FollowUs() {
  const tiktok = useSocialLinks().find((link) => link.place === 'tiktok');
  if (!tiktok) return null;
  return (
    <section aria-label="Rillcod on TikTok" className="bg-background px-4 pb-10 sm:px-8 sm:pb-14 lg:px-20">
      <a href={tiktok.href} target="_blank" rel="noopener noreferrer"
        className="group mx-auto flex max-w-screen-2xl flex-col gap-5 rounded-3xl border border-border bg-card p-5 shadow-lg transition-colors hover:border-primary sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <span className="flex min-w-0 items-center gap-4 sm:gap-6">
          <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-black text-white shadow-[-3px_-2px_0_#25F4EE,3px_2px_0_#FE2C55] sm:h-20 sm:w-20"><TikTokMark className="h-8 w-8 sm:h-10 sm:w-10" /></span>
          <span className="min-w-0">
            <span className="block text-xl font-bold leading-tight text-foreground sm:text-3xl">Watch Rillcod on TikTok</span>
            <span className="mt-1 block break-words text-base text-muted-foreground sm:text-lg">{tiktok.handle}</span>
          </span>
        </span>
        <span className="inline-flex min-h-14 shrink-0 items-center justify-center rounded-2xl bg-primary px-8 text-base font-bold text-primary-foreground group-hover:opacity-90">Follow {tiktok.handle}</span>
      </a>
    </section>
  );
}
