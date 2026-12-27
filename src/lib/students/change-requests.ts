/** Changes a family asked for after the first answer. The office says yes or no to each, once. */
export type LearnerField = 'full_name' | 'gender' | 'date_of_birth';
export type ChangeRequest = { id: string; learnerId: string; learnerName: string; school: string; field: LearnerField; from: string | null; to: string; askedBy: string; at: string };

export const FIELD_NAME: Record<LearnerField, string> = { full_name: 'Name', gender: 'Gender', date_of_birth: 'Birthday' };
/** How a value is read out to a person: Boy, 4 May 2015, or the name itself. */
export function sayValue(field: LearnerField, value: string | null | undefined): string {
  if (!value) return 'Nothing yet';
  if (field === 'gender') return value === 'male' ? 'Boy' : value === 'female' ? 'Girl' : value;
  if (field === 'date_of_birth') return new Date(`${value}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return value;
}

export async function askForChange(db: any, ask: { learnerId: string; field: LearnerField; from: string | null; to: string; askedBy: string | null; askedByName: string | null; source: string }): Promise<void> {
  // Asked before, or already answered: the first request stands.
  const { error } = await db.from('learner_change_requests').upsert({
    learner_id: ask.learnerId, field: ask.field, old_value: ask.from, new_value: ask.to,
    asked_by: ask.askedBy, asked_by_name: ask.askedByName, source: ask.source,
  }, { onConflict: 'learner_id,field,new_value', ignoreDuplicates: true });
  if (error) throw new Error(`The change could not be sent: ${error.message}`);
}

export async function waitingChanges(db: any, learnerId?: string): Promise<ChangeRequest[]> {
  let query = db.from('learner_change_requests')
    .select('id, learner_id, field, old_value, new_value, asked_by_name, created_at, learner:portal_users!learner_change_requests_learner_id_fkey(full_name, school_name, is_deleted)')
    .eq('status', 'waiting');
  if (learnerId) query = query.eq('learner_id', learnerId);
  const { data, error } = await query.order('created_at').limit(200);
  if (error) throw new Error(`changes: ${error.message}`);
  return ((data ?? []) as any[]).filter((r) => r.learner && !r.learner.is_deleted).map((r) => ({
    id: r.id, learnerId: r.learner_id, learnerName: r.learner.full_name ?? '', school: r.learner.school_name ?? '',
    field: r.field, from: r.old_value, to: r.new_value, askedBy: r.asked_by_name || 'The family', at: r.created_at,
  }));
}
