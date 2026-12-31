import { allRows } from '@/lib/supabase/fetch-all-rows';
import { siteKey, sitePath } from '@/lib/lab/site';
import { languageName } from '@/lib/lab/work';

/** One thing a learner made. `link` is there only when a teacher has put it online. */
export type Made = { id: string; title: string; kind: string; about: string; day: string; link: string | null; picture: string | null };
export const SHARE_DAYS = 90;

const web = (value: unknown): string | null => (typeof value === 'string' && /^https:\/\//i.test(value.trim()) ? value.trim() : null);
/** What a visitor calls the child: the first name only. */
export const firstName = (full: string | null | undefined) => String(full ?? '').trim().split(/\s+/)[0] || 'A learner';
/** A title a child typed can hold their full name. A visitor sees the first name only. */
export function withoutSurname(text: string, full: string | null | undefined): string {
  const [first, ...rest] = String(full ?? '').trim().split(/\s+/).filter((part) => part.length > 2);
  return rest.reduce((words, part) => words.replace(new RegExp(`\\s*(?<![\\p{L}])${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'giu'), ''), text).trim() || first || 'My work';
}

/** Everything a learner made: in the Playground, and what they added to their portfolio. Newest first. */
export async function madeBy(db: any, learner: string): Promise<Made[]> {
  const [lab, added, online] = await Promise.all([
    allRows<any>(db.from('lab_projects').select('id, title, language, updated_at').eq('user_id', learner)),
    allRows<any>(db.from('portfolio_projects').select('id, title, description, category, project_url, image_url, created_at').eq('user_id', learner)),
    db.from('showcase_items').select('id, file_url').eq('student_id', learner).eq('is_published', true),
  ]);
  for (const { error } of [lab, added, online]) if (error) throw error;
  const sites = new Map<string, string>((online.data ?? []).map((row: any) => [row.file_url, row.id]));
  return [
    ...(lab.data ?? []).map((row: any): Made => {
      const site = sites.get(siteKey(row.id));
      return { id: row.id, title: row.title || 'My work', kind: languageName(row.language), about: '', day: row.updated_at, link: site ? sitePath(site) : null, picture: null };
    }),
    ...(added.data ?? []).map((row: any): Made => ({ id: row.id, title: row.title, kind: row.category || 'Project', about: row.description ?? '', day: row.created_at, link: web(row.project_url), picture: web(row.image_url) })),
  ].sort((a, b) => String(b.day).localeCompare(String(a.day)));
}
