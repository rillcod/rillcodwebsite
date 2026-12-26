import 'server-only';
import { isSiteKey } from '@/lib/lab/site';
import { createAdminClient } from '@/lib/supabase/admin';

export type OnlineSite = { id: string; title: string; file_url: string; school_id: string | null; schools: { name: string } | null };

/** Learners' websites a teacher has put online, the featured ones first. */
export async function onlineSites(school?: string): Promise<OnlineSite[]> {
  try {
    let query = (createAdminClient() as any).from('showcase_items').select('id, title, file_url, school_id, schools(name)').eq('is_published', true).like('file_url', 'sites/%');
    if (school) query = query.eq('school_id', school);
    const { data, error } = await query.order('is_pinned', { ascending: false }).order('updated_at', { ascending: false }).limit(60);
    if (error) throw error;
    return ((data ?? []) as OnlineSite[]).filter((site) => isSiteKey(site.file_url));
  } catch (error) {
    console.error('[online sites]', error);
    return [];
  }
}
