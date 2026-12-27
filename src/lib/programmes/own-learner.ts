import { fillBlanks } from '@/lib/crm/first-answer';
import { phoneKey, rankLearners } from '@/lib/students/learner-match';

type Row = { id: string; user_id: string; full_name: string | null; parent_email: string | null; parent_phone: string | null };
export type OwnLearner = { id: string; recordId: string };
type Asked = { fullName: string; parentEmail?: string | null; parentPhone?: string | null; notes?: string | null };

const TAG = /\[Learner:\s*([0-9a-f-]{36})\]/i;
const mail = (value: string | null | undefined) => String(value ?? '').trim().toLowerCase();

/** Written once a child is known, so a later name change never makes a second account. */
export const taggedLearner = (notes: string | null | undefined): string | null => String(notes ?? '').match(TAG)?.[1] ?? null;
export const tagLearner = (notes: string | null | undefined, id: string): string => (taggedLearner(notes) ? String(notes) : `${notes ?? ''} [Learner: ${id}]`.trim());

/**
 * Which of a family's children this is. Their parent email or phone is the proof; the name picks the child.
 * An extra middle name is still the same child. A different spelling is not enough: twins are spelt alike.
 */
export function childOfFamily<T extends { id: string; full_name: string | null }>(name: string, family: readonly T[]): T | null {
  const fits = rankLearners(name, family).filter((match) => match.level === 'sure' || (match.level === 'likely' && match.sameWords));
  return fits.length === 1 ? fits[0].learner : null;
}

/** The learner who already has an account with us, or null. Never guesses from a name alone. */
export async function findOwnLearner(db: any, asked: Asked): Promise<OwnLearner | null> {
  const cols = 'id, user_id, full_name, parent_email, parent_phone';
  const email = mail(asked.parentEmail);
  const phone = phoneKey(asked.parentPhone);
  const own = (row: Row): OwnLearner => ({ id: row.user_id, recordId: row.id });
  const read = async (query: any): Promise<Row[]> => {
    const { data, error } = await query;
    if (error) throw new Error(`looking for the learner: ${error.message}`);
    return data ?? [];
  };
  const records = () => db.from('students').select(cols).not('user_id', 'is', null).or('is_deleted.is.null,is_deleted.eq.false');

  const tagged = taggedLearner(asked.notes);
  if (tagged) {
    const [row] = await read(records().eq('user_id', tagged).limit(1));
    if (row) return own(row);
  }
  const [byEmail, byPhone] = await Promise.all([
    email ? read(records().ilike('parent_email', email.replace(/[\\%_]/g, '\\$&')).limit(50)) : [],
    phone ? read(records().ilike('parent_phone', `%${phone}`).limit(50)) : [],
  ]);
  const family = [...new Map([...byEmail, ...byPhone].map((row) => [row.user_id, row])).values()];
  const child = childOfFamily(asked.fullName, family);
  if (!child) return null;
  const { data: account, error } = await db.from('portal_users').select('id').eq('id', child.user_id).eq('role', 'student').neq('is_deleted', true).maybeSingle();
  if (error) throw new Error(`looking for the learner: ${error.message}`);
  return account ? own(child) : null;
}

/** Learners elsewhere with exactly this name. Not proof, so staff are asked and the family is not held up. */
export async function sameNameElsewhere(db: any, name: string, exceptId: string): Promise<{ id: string; full_name: string; school_name: string | null }[]> {
  const first = name.trim().split(/\s+/)[0]?.replace(/[\\%_]/g, '');
  if (!first) return [];
  const { data, error } = await db.from('portal_users').select('id, full_name, school_name').eq('role', 'student')
    .neq('is_deleted', true).neq('id', exceptId).ilike('full_name', `%${first}%`).limit(300);
  if (error) throw new Error(error.message);
  return rankLearners(name, (data ?? []) as any[], { limit: 5 }).filter((match) => match.score >= 100).map((match) => match.learner as any);
}

/** What a joining form may add to a learner we already know: empty places only. The first answer stays. */
export async function fillLearnerBlanks(db: any, recordId: string | null, said: Record<string, unknown>): Promise<void> {
  if (!recordId) return;
  const { data: row } = await db.from('students').select(Object.keys(said).join(', ')).eq('id', recordId).maybeSingle();
  if (!row) return;
  const { fill } = fillBlanks(row, said);
  if (!Object.keys(fill).length) return;
  const { error } = await db.from('students').update({ ...fill, updated_at: new Date().toISOString() }).eq('id', recordId);
  if (error) console.error('[own-learner] could not fill in the learner record:', error.message);
}

/** One question to the office, asked once. It never stops the family who is joining. False when nobody could be told. */
export async function askOffice(db: any, question: { key: string; title: string; message: string; url: string }): Promise<boolean> {
  try {
    const { data: asked } = await db.from('notifications').select('id').eq('external_id', question.key).limit(1);
    if (asked?.length) return true;
    const { data: office } = await db.from('portal_users').select('id').eq('role', 'admin').eq('is_active', true).neq('is_deleted', true);
    if (!office?.length) return false;
    const { error } = await db.from('notifications').insert(office.map((person: any) => ({
      user_id: person.id, title: question.title, message: question.message, type: 'warning', is_read: false, action_url: question.url, external_id: question.key,
    })));
    if (error) throw error;
    return true;
  } catch (cause) {
    console.error('[own-learner] the office could not be asked:', cause);
    return false;
  }
}
