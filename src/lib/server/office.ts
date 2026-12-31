import { rememberOffice } from '@/config/office';
import { loadRules } from '@/lib/config/platform-rules';
import { createAdminClient } from '@/lib/supabase/admin';

/** Puts the address and opening hours saved in Settings behind every page, email and paper. */
export async function readOffice(): Promise<void> {
  try {
    rememberOffice(await loadRules(createAdminClient() as any, 'lms.ops.office'));
  } catch (cause) {
    // What we already know still stands.
    console.error('[office]', cause instanceof Error ? cause.message : cause);
  }
}
