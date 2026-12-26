import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { LearnerSite } from '@/components/lab/LearnerSite';
import { isId } from '@/lib/academic/own-plan';
import { filmIn, isSiteKey, pageToShow } from '@/lib/lab/site';
import { r2SignedUrl } from '@/lib/r2/client';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ id: string }> };

const findSite = cache(async (id: string) => {
  if (!isId(id)) return null;
  const { data } = await (createAdminClient() as any).from('showcase_items').select('title, file_url, school_id, schools(name)').eq('id', id).eq('is_published', true).maybeSingle();
  return data && isSiteKey(data.file_url) ? { title: data.title as string, key: data.file_url as string, school: (data.schools?.name as string) ?? '', schoolId: data.school_id as string | null } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const site = await findSite((await params).id);
  if (!site) return { title: 'Learner website', robots: { index: false } };
  const description = `Made by learners${site.school ? ` at ${site.school}` : ''} with Rillcod Technologies.`;
  return { title: site.title, description, openGraph: { title: site.title, description }, robots: { index: false, follow: false } };
}

export default async function SitePage({ params }: Props) {
  const site = await findSite((await params).id);
  if (!site) notFound();
  const saved = await fetch(await r2SignedUrl(site.key, 60), { cache: 'no-store' });
  if (saved.status === 404) notFound();
  if (!saved.ok) throw new Error('The page could not be opened.');
  const html = await saved.text();
  return <LearnerSite title={site.title} school={site.school} schoolId={site.schoolId} film={filmIn(html)} html={pageToShow(html)} />;
}
