import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const STATE_COOKIE = 'google_contacts_state';

/** The office account asking, or nobody. The list holds the parents of every school. */
export async function connectedOffice(): Promise<{ id: string; role: string; school_id: string | null } | null> {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const { data } = await createAdminClient().from('portal_users').select('id, role, school_id, is_active, is_deleted').eq('id', user.id).maybeSingle();
  return data && data.role === 'admin' && data.is_active !== false && !data.is_deleted ? data : null;
}
