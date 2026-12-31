import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NewsletterBody } from '@/components/newsletters/NewsletterBody';
import { showDate } from '@/components/newsletters/types';
import { brandContact } from '@/config/brand';
import { articleIntro } from '@/lib/newsletters/article';
import { onlineArticle, onlineArticles } from '@/lib/newsletters/articles-server';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ slug: string }> };
const address = (slug: string) => `${brandContact.siteUrl}/articles/${slug}`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const article = await onlineArticle((await params).slug);
  if (!article) return { title: 'Article not found', robots: { index: false } };
  const description = articleIntro(article.content);
  return {
    title: article.title, description, alternates: { canonical: address(article.web_slug) },
    openGraph: { type: 'article', title: article.title, description, url: address(article.web_slug), publishedTime: article.web_at },
    twitter: { card: 'summary_large_image', title: article.title, description },
  };
}

export default async function ArticlePage({ params }: Props) {
  const article = await onlineArticle((await params).slug);
  if (!article) notFound();
  const others = (await onlineArticles()).filter((one) => one.web_slug !== article.web_slug).slice(0, 3);
  const facts = {
    '@context': 'https://schema.org', '@type': 'Article', headline: article.title, description: articleIntro(article.content), datePublished: article.web_at,
    mainEntityOfPage: address(article.web_slug), author: { '@type': 'Organization', name: brandContact.displayName, url: brandContact.siteUrl }, publisher: { '@type': 'Organization', name: brandContact.displayName },
  };
  return (
    <main className="min-h-dvh bg-background px-4 py-8 text-foreground sm:py-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(facts).replace(/</g, '\\u003c') }} />
      <article className="mx-auto max-w-2xl">
        <Link href="/articles" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">All articles</Link>
        <h1 className="mt-2 break-words text-3xl font-bold leading-tight sm:text-4xl">{article.title}</h1>
        <p className="mb-6 mt-2 text-sm text-muted-foreground">{brandContact.displayName}, {showDate(article.web_at)}</p>
        <NewsletterBody content={article.content} />
        <section className="mt-10 rounded-2xl border border-primary/30 bg-primary/5 p-5">
          <h2 className="text-lg font-bold">Want your child or your school to learn with us?</h2>
          <p className="mt-1 text-base">Ask us anything, or see what we teach.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href="/student-registration" className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground">Register a child</Link>
            <Link href="/school-registration" className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-5 text-sm font-semibold">Bring it to my school</Link>
          </div>
        </section>
        {others.length > 0 && (
          <section className="mt-10">
            <h2 className="text-lg font-bold">Read next</h2>
            <ul>{others.map((one) => <li key={one.web_slug}><Link href={`/articles/${one.web_slug}`} className="inline-flex min-h-11 items-center text-base font-semibold text-primary underline">{one.title}</Link></li>)}</ul>
          </section>
        )}
      </article>
    </main>
  );
}
