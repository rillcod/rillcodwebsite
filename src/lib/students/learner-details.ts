import { cleanStudentName } from '@/lib/students/clean-name';
import { fillBlanks } from '@/lib/crm/first-answer';
import { normaliseChildDob, normaliseChildGender, syncStudentIdentityAcrossStores } from '@/lib/sync/student-parent-identity';
import { logAudit } from '@/lib/audit/log';
import { askForChange, type LearnerField } from '@/lib/students/change-requests';

export type LearnerDetails = { full_name: string | null; gender: string | null; date_of_birth: string | null };
/** A birthday worked out from an age is always the first of January, so the real one is still missing. */
export const roughBirthday = (value: string | null | undefined) => !value || /-01-01$/.test(value);

/** The office answers a request. Yes puts the new value on the learner everywhere; no leaves the first one. */
export async function answerChange(db: any, requestId: string, yes: boolean, actorId: string): Promise<boolean> {
  // Taken first, so two people pressing at once cannot answer it twice.
  const { data: ask, error } = await db.from('learner_change_requests')
    .update({ status: yes ? 'yes' : 'no', decided_by: actorId, decided_at: new Date().toISOString() })
    .eq('id', requestId).eq('status', 'waiting').select('learner_id, field, old_value, new_value').maybeSingle();
  if (error) throw new Error(error.message);
  if (!ask) return false;
  if (yes) await syncStudentIdentityAcrossStores(db, ask.learner_id, { [ask.field]: ask.new_value }, 'overwrite');
  await logAudit(db, {
    action: yes ? 'learner_change_accepted' : 'learner_change_refused', actorId, resourceType: 'student', resourceId: ask.learner_id,
    oldValues: { [ask.field]: ask.old_value }, newValues: { [ask.field]: ask.new_value },
  });
  return true;
}

export async function readLearnerDetails(db: any, learnerId: string): Promise<LearnerDetails | null> {
  const [{ data: account }, { data: record }] = await Promise.all([
    db.from('portal_users').select('full_name, gender, date_of_birth').eq('id', learnerId).eq('role', 'student').maybeSingle(),
    db.from('students').select('gender, date_of_birth').eq('user_id', learnerId).maybeSingle(),
  ]);
  if (!account) return null;
  const birthday = [account.date_of_birth, record?.date_of_birth].find((d) => !roughBirthday(d)) ?? account.date_of_birth ?? record?.date_of_birth ?? null;
  return { full_name: account.full_name ?? null, gender: normaliseChildGender(account.gender) ?? normaliseChildGender(record?.gender), date_of_birth: birthday };
}

/**
 * Fill once, from any side. What is missing is saved now; what we already have is not replaced,
 * so a different answer is kept as a request for the office.
 */
export async function saveLearnerDetails(
  db: any, learnerId: string, said: Partial<LearnerDetails>, by: { id: string; name: string | null; source: string },
): Promise<{ saved: LearnerField[]; asked: LearnerField[] }> {
  const have = await readLearnerDetails(db, learnerId);
  if (!have) throw new Error('This learner could not be found.');
  const answer = {
    full_name: said.full_name?.trim() ? cleanStudentName(said.full_name) : null,
    gender: normaliseChildGender(said.gender), date_of_birth: normaliseChildDob(said.date_of_birth),
  };
  const known = { ...have, date_of_birth: roughBirthday(have.date_of_birth) ? null : have.date_of_birth };
  const { fill, differs } = fillBlanks(known, answer);
  if (Object.keys(fill).length) await syncStudentIdentityAcrossStores(db, learnerId, fill as Partial<LearnerDetails>, 'overwrite');
  for (const [field, value] of Object.entries(differs)) {
    await askForChange(db, { learnerId, field: field as LearnerField, from: known[field as LearnerField], to: String(value), askedBy: by.id, askedByName: by.name, source: by.source });
  }
  return { saved: Object.keys(fill) as LearnerField[], asked: Object.keys(differs) as LearnerField[] };
}
