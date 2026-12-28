import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { NewsletterBody } from '@/components/newsletters/NewsletterBody';
import { showDate } from '@/components/newsletters/types';
import { brandContact } from '@/config/brand';
import { FOR_FAMILIES } from '@/lib/messages/facts';
import { newsletterPlainText } from '@/lib/newsletter-markdown';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ id: string }> };

/** A newsletter already sent to families, opened from a WhatsApp link with no password. */
const read = cache(async (id: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await (createAdminClient() as any).from('newsletters').select('title, content, published_at').eq('id', id).eq('status', 'published').in('scheduled_target', FOR_FAMILIES).maybeSingle();
  if (error) throw new Error(error.message);
  return data as { title: string; content: string; published_at: string | null } | null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const news = await read((await params).id);
  return { title: news?.title ?? 'Newsletter', description: news ? newsletterPlainText(news.content).replace(/\s+/g, ' ').slice(0, 150) : undefined, robots: { index: false, follow: false } };
}

export default async function NewsPage({ params }: Props) {
  const news = await read((await params).id);
  if (!news) notFound();
  return (
    <main className="min-h-dvh bg-background px-4 py-8 text-foreground">
      <article className="mx-auto max-w-2xl rounded-3xl border border-border bg-card p-5 sm:p-8">
        <p className="text-sm font-semibold text-muted-foreground">{brandContact.displayName}. {showDate(news.published_at)}</p>
        <h1 className="mb-5 mt-1 break-words text-2xl font-bold leading-tight sm:text-3xl">{news.title}</h1>
        <NewsletterBody content={news.content} />
        <p className="mt-8 border-t border-border pt-4 text-sm text-muted-foreground">Questions? Call <a className="inline-flex min-h-11 items-center font-semibold text-primary" href={`tel:${brandContact.phoneShort}`}>{brandContact.phoneShort}</a></p>
      </article>
    </main>
  );
}
