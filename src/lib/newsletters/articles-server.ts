import 'server-only';
import { cache } from 'react';
import { createAdminClient } from '@/lib/supabase/admin';
import { allRows } from '@/lib/supabase/fetch-all-rows';

export type Article = { title: string; content: string; web_slug: string; web_at: string };

/** Everything the office put on the website, newest first. Only the words are read, never who wrote them. */
export const onlineArticles = cache(async (): Promise<Article[]> => {
  const { data, error } = await allRows<any>((createAdminClient() as any).from('newsletters').select('title, content, web_slug, web_at').not('web_at', 'is', null).order('web_at', { ascending: false }));
  if (error) throw new Error(error.message);
  return (data ?? []) as Article[];
});

export const onlineArticle = cache(async (slug: string): Promise<Article | null> => {
  if (!/^[a-z0-9-]{1,90}$/.test(slug)) return null;
  const { data, error } = await (createAdminClient() as any).from('newsletters').select('title, content, web_slug, web_at').eq('web_slug', slug).not('web_at', 'is', null).maybeSingle();
  if (error) throw new Error(error.message);
  return data as Article | null;
});
