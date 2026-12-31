import type { SupabaseClient } from '@supabase/supabase-js';
import { logAudit } from '@/lib/audit/log';

type Db = SupabaseClient<any>;
type Outcome = { done: string[]; kept: Array<{ id: string; why: string }> };

/** The messages from the Help page that belong to these requests. */
async function messagesIn(db: Db, caseIds: string[]): Promise<string[]> {
  if (!caseIds.length) return [];
  const { data, error } = await db.from('communication_case_events').select('source_id').in('case_id', caseIds).eq('source_type', 'feedback');
  if (error) throw new Error(error.message);
  return [...new Set((data ?? []).map((row) => row.source_id as string).filter(Boolean))];
}

/** One matter, one state: finishing the request also finishes the message it came from. */
export async function finishLinkedMessages(db: Db, caseIds: string[], status: 'resolved' | 'closed'): Promise<void> {
  const ids = await messagesIn(db, caseIds);
  if (!ids.length) return;
  const { error } = await db.from('feedback').update({ status, updated_at: new Date().toISOString() }).in('id', ids).in('status', ['new', 'reopened', 'in_progress']);
  if (error) throw new Error(error.message);
}

/** The other way round: the message was closed on its own page. */
export async function finishLinkedRequest(db: Db, feedbackId: string, status: 'resolved' | 'closed'): Promise<void> {
  const { data } = await db.from('communication_case_events').select('case_id').eq('source_type', 'feedback').eq('source_id', feedbackId).limit(1).maybeSingle();
  if (!data?.case_id) return;
  // Another message on the same request may still be waiting.
  const others = (await messagesIn(db, [data.case_id])).filter((id) => id !== feedbackId);
  if (others.length) {
    const { count } = await db.from('feedback').select('id', { count: 'exact', head: true }).in('id', others).in('status', ['new', 'reopened', 'in_progress']);
    if (count) return;
  }
  const now = new Date().toISOString();
  const { error } = await db.from('communication_cases').update({ status, resolved_at: now, next_action: null, next_action_due_at: null, updated_at: now }).eq('id', data.case_id);
  if (error) throw new Error(error.message);
}

/**
 * Takes requests off the list for good. What was said is kept in the activity record, and messages
 * in the Inbox are not touched. A matter about a child's safety is never deleted.
 */
export async function deleteRequests(db: Db, ids: string[], actorId: string): Promise<Outcome> {
  const [cases, events, incidents] = await Promise.all([
    db.from('communication_cases').select('*').in('id', ids),
    db.from('communication_case_events').select('case_id,direction,channel,subject,body,created_at').in('case_id', ids).order('created_at'),
    db.from('safeguarding_incidents').select('case_id').in('case_id', ids),
  ]);
  const problem = cases.error || events.error || incidents.error;
  if (problem) throw new Error(problem.message);
  const safety = new Set((incidents.data ?? []).map((row) => row.case_id));
  const out: Outcome = { done: [], kept: [] };
  for (const row of cases.data ?? []) {
    if (safety.has(row.id)) {
      out.kept.push({ id: row.id, why: `${row.requester_name || 'One request'}: this is a private matter, so its record must stay. You can mark it finished.` });
      continue;
    }
    const messages = await messagesIn(db, [row.id]);
    const { data: written } = messages.length ? await db.from('feedback').select('*').in('id', messages) : { data: [] };
    const saved = await logAudit(db, {
      action: 'help_request_deleted', actorId, resourceType: 'communication_case', resourceId: row.id, tableName: 'communication_cases', recordId: row.id,
      oldValues: { request: row, said: (events.data ?? []).filter((event) => event.case_id === row.id), messages: written ?? [] },
    });
    if (!saved) {
      out.kept.push({ id: row.id, why: `${row.requester_name || 'One request'}: the copy could not be kept, so nothing was deleted. Please try again.` });
      continue;
    }
    const gone = await db.from('communication_cases').delete().eq('id', row.id);
    if (gone.error) { out.kept.push({ id: row.id, why: `${row.requester_name || 'One request'} was not deleted. Please try again.` }); continue; }
    if (messages.length) await db.from('feedback').delete().in('id', messages);
    out.done.push(row.id);
  }
  return out;
}
