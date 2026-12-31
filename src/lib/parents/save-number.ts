import { isParentCaptured } from '@/lib/parent-claim/captured';
import { isBlank } from '@/lib/crm/first-answer';
import { normalizeWhatsAppPhone } from '@/lib/finance/smart-communication';
import { joinFamilyByNumber } from './sibling-links';
import { numberLooksRight } from './phone-contacts';

export const CHECK_NUMBER = 'Please check the parent’s number. It has 11 digits, like 0803 123 4567.';
export const PARENT_CONFIRMED = 'This parent has already confirmed their details. Change the number on the parent’s own record.';

/** The number as it is kept, or null when it cannot be a real one. An empty box is an empty string. */
export function parentNumber(raw: unknown): string | null {
  if (!String(raw ?? '').trim()) return '';
  const phone = normalizeWhatsAppPhone(String(raw));
  return phone && numberLooksRight(phone) ? `+${phone}` : null;
}

type Saved = { ok: true; phone: string | null; /** There was another number already, and it stayed. */ kept: boolean; /** Joined to a parent we already have. */ joined: boolean };
type NotSaved = { ok: false; error: string; status: number };

/**
 * The one way a parent's number typed by staff, a learner or a list goes on a child's record.
 * The child's record is the true copy; the copy on the account follows it. A parent who confirmed
 * their own details is never changed here. `onlyIfEmpty` is for answers that may fill a gap but
 * not replace what is there. Contacts and the phone lists follow by the rule in the database.
 */
export async function saveParentNumber(db: any, input: {
  learnerId: string; phone: unknown; name?: unknown; actorId: string | null; source: string; onlyIfEmpty?: boolean;
}): Promise<Saved | NotSaved> {
  const phone = parentNumber(input.phone);
  if (phone === null) return { ok: false, error: CHECK_NUMBER, status: 400 };
  const lost: NotSaved = { ok: false, error: 'The parent’s number could not be saved. Please try again.', status: 500 };

  const [{ data: row, error: rowError }, { data: account, error: accountError }] = await Promise.all([
    db.from('students').select('id, full_name, school_id, parent_name, parent_phone').eq('user_id', input.learnerId).maybeSingle(),
    db.from('portal_users').select('full_name, school_id, metadata').eq('id', input.learnerId).maybeSingle(),
  ]);
  if (rowError || accountError || !row || !account) return lost;
  const meta = (account.metadata && typeof account.metadata === 'object' ? account.metadata : {}) as Record<string, unknown>;
  const before = parentNumber(row.parent_phone) || parentNumber(meta.parent_phone) || '';
  const name = isBlank(input.name) ? '' : String(input.name).replace(/\s+/g, ' ').trim().slice(0, 80);

  const kept = Boolean(input.onlyIfEmpty && before && phone !== before);
  const next = kept || (input.onlyIfEmpty && !phone) ? before : phone;
  // A name belongs to its number, so it is not put beside a number that stayed.
  const nextName = name && !kept && (isBlank(row.parent_name) || !input.onlyIfEmpty) ? name : null;
  const changed = next !== before || (nextName !== null && nextName !== row.parent_name);
  if (changed && await isParentCaptured(db, input.learnerId)) return { ok: false, error: PARENT_CONFIRMED, status: 409 };

  if (changed || (row.parent_phone ?? '') !== next) {
    const { error } = await db.from('students').update({ parent_phone: next || null, ...(nextName ? { parent_name: nextName } : {}) }).eq('id', row.id);
    if (error) return lost;
  }
  if ((meta.parent_phone ?? '') !== next || nextName) {
    const { error } = await db.from('portal_users').update({
      metadata: { ...meta, parent_phone: next || null, ...(next !== before ? { parent_phone_source: input.source } : {}), ...(nextName ? { parent_name: nextName } : {}) },
    }).eq('id', input.learnerId);
    if (error) return lost;
  }
  if (!next || kept) return { ok: true, phone: next || null, kept, joined: false };

  // The number may belong to a parent we already have: one family, one home.
  const family = await joinFamilyByNumber(db, {
    studentRowId: row.id, studentName: account.full_name ?? row.full_name ?? '', schoolId: account.school_id ?? row.school_id ?? null,
    phone: next, numberIsTheirs: false, source: `${input.source}.known-number`, actorId: input.actorId,
  }).catch((cause: unknown) => { console.error('[parent number] family not joined', cause); return null; });

  // The parent gave this same number on a join link and was waiting for a yes. This is the yes.
  if (input.actorId && !input.onlyIfEmpty) {
    const { error } = await db.from('join_answers').update({ status: 'yes', decided_by: input.actorId, decided_at: new Date().toISOString() })
      .eq('learner_id', input.learnerId).eq('phone', next.slice(1)).eq('status', 'waiting');
    if (error) console.error('[parent number] waiting answer not settled', error.message);
  }
  return { ok: true, phone: next, kept: false, joined: Boolean(family) };
}
