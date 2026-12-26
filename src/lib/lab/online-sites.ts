import 'server-only';
import type { Film } from '@/components/showcase/Films';
import { clipIn, clipPath, filmIn, isFilmKey, isSiteKey } from '@/lib/lab/site';
import { createAdminClient } from '@/lib/supabase/admin';

export type OnlineSite = { id: string; title: string; file_url: string; school_id: string | null; schools: { name: string } | null };
type Row = OnlineSite & { description: string | null };

async function online(narrow: (query: any) => any, school?: string, most = 60): Promise<Row[]> {
  try {
    let query = narrow((createAdminClient() as any).from('showcase_items').select('id, title, description, file_url, school_id, schools(name)').eq('is_published', true));
    if (school) query = query.eq('school_id', school);
    const { data, error } = await query.order('is_pinned', { ascending: false }).order('updated_at', { ascending: false }).limit(most);
    if (error) throw error;
    return data ?? [];
  } catch (error) {
    console.error('[online work]', error);
    return [];
  }
}

const onWall = (row: Row, school?: string): Film => {
  const clip = clipIn(row.file_url);
  return { id: row.id, title: row.title, about: row.description ?? '', film: clip ? null : filmIn(row.file_url), clip: clip && { kind: clip.kind, src: clipPath(row.id) }, school: school ? '' : row.schools?.name ?? '' };
};

/** Learners' websites a teacher has put online, the featured ones first. */
export const onlineSites = async (school?: string): Promise<OnlineSite[]> => (await online((query) => query.like('file_url', 'sites/%'), school)).filter((site) => isSiteKey(site.file_url));

/** Learners' films a teacher has put online, the featured ones first. */
export const onlineFilms = async (school?: string): Promise<Film[]> =>
  (await online((query) => query.like('file_url', 'https://youtu.be/%').neq('item_type', 'class'), school)).filter((one) => isFilmKey(one.file_url)).map((one) => onWall(one, school));

/** Photos and videos of classes at work. A few only, so the page stays light on a phone. */
export const onlineMoments = async (school?: string): Promise<Film[]> =>
  (await online((query) => query.eq('item_type', 'class'), school, 12)).filter((one) => isFilmKey(one.file_url) || clipIn(one.file_url)).map((one) => onWall(one, school));
