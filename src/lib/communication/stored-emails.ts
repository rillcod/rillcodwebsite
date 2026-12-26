import type { SupabaseClient } from '@supabase/supabase-js';

const SOURCES = ['notification_queue_error', 'notification_queue_unavailable'];

/**
 * Send the emails that were put aside because the message queue could not be reached.
 *
 * The queue was unreachable from November and 105 emails sat in this table waiting for
 * someone to press "retry" on each. Only the last day is sent: an old backlog must never
 * go out as a burst, so anything older stays for a person to decide.
 */
export async function sendStoredEmails(
  db: SupabaseClient<any>,
  send: (userId: string | null, payload: Record<string, unknown>) => Promise<unknown>,
  limit = 20,
): Promise<{ sent: number; failed: number }> {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from('notification_dead_letters')
    .select('id, user_id, payload')
    .in('source', SOURCES)
    .eq('job_type', 'email')
    .eq('status', 'pending')
    .gte('created_at', dayAgo)
    .order('created_at', { ascending: true })
    .limit(limit);
  if (error) throw new Error(`Stored emails could not be read: ${error.message}`);

  let sent = 0;
  let failed = 0;
  for (const row of data ?? []) {
    const now = new Date().toISOString();
    // Claimed first, so two runs at once cannot send the same email twice.
    const { data: mine } = await db.from('notification_dead_letters')
      .update({ status: 'retrying', last_retry_at: now, updated_at: now })
      .eq('id', row.id).eq('status', 'pending').select('id').maybeSingle();
    if (!mine) continue;
    let note = 'Sent by the scheduled job.';
    try {
      await send(row.user_id, (row.payload ?? {}) as Record<string, unknown>);
      sent += 1;
    } catch (err) {
      failed += 1;
      // The sender keeps its own recovery entry, so this one is closed, not repeated.
      note = `Not sent: ${err instanceof Error ? err.message : String(err)}`.slice(0, 1000);
    }
    await db.from('notification_dead_letters')
      .update({ status: note.startsWith('Sent') ? 'resolved' : 'ignored', resolved_at: now, resolution_note: note, updated_at: now })
      .eq('id', row.id);
  }
  return { sent, failed };
}
