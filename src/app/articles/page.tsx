import type { Metadata } from 'next';
import Link from 'next/link';
import { showDate } from '@/components/newsletters/types';
import { articleIntro } from '@/lib/newsletters/article';
import { onlineArticles } from '@/lib/newsletters/articles-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const any = (await onlineArticles()).length > 0;
  return {
    title: 'Articles for parents and schools',
    description: 'Plain answers for parents and school owners about children, coding, AI and robotics.',
    alternates: { canonical: 'https://www.rillcod.com/articles' },
    ...(any ? {} : { robots: { index: false, follow: true } }),
  };
}

export default async function ArticlesPage() {
  const articles = await onlineArticles();
  return (
    <main className="min-h-dvh bg-background px-4 py-10 text-foreground sm:py-14">
      <div className="mx-auto max-w-3xl">
        <h1 className="text-3xl font-bold leading-tight sm:text-4xl">Articles for parents and schools</h1>
        <p className="mt-2 text-lg">Plain answers about children, coding, AI and robotics.</p>
        {articles.length === 0 ? (
          <p className="mt-8 text-base">The first article is being written. Until then, <Link href="/programs" className="font-semibold text-primary underline">see what children learn with us</Link>.</p>
        ) : (
          <ul className="mt-8 divide-y divide-border border-y border-border">
            {articles.map((article) => (
              <li key={article.web_slug}>
                <Link href={`/articles/${article.web_slug}`} className="group block py-5">
                  <span className="block break-words text-xl font-bold leading-snug group-hover:text-primary group-hover:underline">{article.title}</span>
                  <span className="mt-1 block break-words text-base">{articleIntro(article.content)}</span>
                  <span className="mt-1 block text-sm text-muted-foreground">{showDate(article.web_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
