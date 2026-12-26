import 'server-only';
import type { Film } from '@/components/showcase/Films';
import { filmIn, isFilmKey, isSiteKey } from '@/lib/lab/site';
import { createAdminClient } from '@/lib/supabase/admin';

export type OnlineSite = { id: string; title: string; file_url: string; school_id: string | null; schools: { name: string } | null };

async function online<Row>(like: string, school?: string): Promise<Row[]> {
  try {
    let query = (createAdminClient() as any).from('showcase_items').select('id, title, description, file_url, school_id, schools(name)').eq('is_published', true).like('file_url', like);
    if (school) query = query.eq('school_id', school);
    const { data, error } = await query.order('is_pinned', { ascending: false }).order('updated_at', { ascending: false }).limit(60);
    if (error) throw error;
    return data ?? [];
  } catch (error) {
    console.error('[online work]', error);
    return [];
  }
}

/** Learners' websites a teacher has put online, the featured ones first. */
export const onlineSites = async (school?: string): Promise<OnlineSite[]> => (await online<OnlineSite>('sites/%', school)).filter((site) => isSiteKey(site.file_url));

/** Learners' films a teacher has put online, the featured ones first. */
export const onlineFilms = async (school?: string): Promise<Film[]> =>
  (await online<OnlineSite & { description: string | null }>('https://youtu.be/%', school)).filter((one) => isFilmKey(one.file_url))
    .map((one) => ({ id: one.id, title: one.title, about: one.description ?? '', film: filmIn(one.file_url)!, school: school ? '' : one.schools?.name ?? '' }));
