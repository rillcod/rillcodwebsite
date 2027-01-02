import { createAdminClient } from '@/lib/supabase/admin';
import type { Review } from './signed';
export * from './signed';

const load = async (): Promise<Review[]> => {
  const { data, error } = await (createAdminClient() as any).from('shown_reviews').select('feedback_id, first_name, said_by, rating, words, written_on').order('shown_at', { ascending: false }).limit(12);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r: any) => ({
    id: r.feedback_id, by: r.said_by === 'learner' ? 'learner' : 'parent', name: r.first_name, rating: r.rating, words: r.words,
    when: new Date(`${r.written_on}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' }),
  }));
};
/** Nothing at all is better than an error on a public page. */
export const shownReviews = () => load().catch((cause) => { console.error('[reviews]', cause); return [] as Review[]; });
