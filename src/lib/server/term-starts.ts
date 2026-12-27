import { createAdminClient } from '@/lib/supabase/admin';
import { rememberTermStarts } from '@/lib/reports/academic-period';

/** Puts the term dates saved in Settings behind every "which term is it" on the server. */
export async function readTermStarts(): Promise<void> {
  try {
    const { data, error } = await createAdminClient()
      .from('academic_terms').select('term_label, academic_year, start_date').order('start_date');
    if (error) throw new Error(error.message);
    rememberTermStarts(data ?? []);
  } catch (cause) {
    // The usual dates still stand, so the app starts either way.
    console.error('[term-starts]', cause instanceof Error ? cause.message : cause);
  }
}
