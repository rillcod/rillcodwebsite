import type { SupabaseClient } from '@supabase/supabase-js';
import { groupOf, placesLeft } from '@/lib/special-programs/small-group';
import type { SpecialProgramPage } from '@/lib/special-programs/types';

type Db = SupabaseClient<any>;
type Page = Pick<SpecialProgramPage, 'id' | 'content'>;

/** These hold a place: paid, part paid, or sent to our bank and being checked. */
export const PLACE_HELD = ['paid', 'partially_paid', 'active', 'pending_verification'];
/** Somebody on the payment page keeps their place for this long. */
export const PAYING_MINUTES = 30;
export const RECENTLY_PAYING = (at: string | null | undefined) => Date.parse(at ?? '') > Date.now() - PAYING_MINUTES * 60_000;
export const WAITING_TAG = '[Waiting list]';

const tagOf = (page: Page) => `%[SpecialPage: ${page.id}]%`;
/** Typed letters must never act as search signs. */
const plain = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);
const sameName = (a: unknown, b: string) => String(a ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === b.trim().toLowerCase().replace(/\s+/g, ' ');

/** How many places are gone. `except` is this child's own earlier try, which must not stand in their way. */
export async function placesTaken(db: Db, page: Page, except?: string | null): Promise<number> {
  const { data, error } = await db
    .from('prospective_students')
    .select('id, status, updated_at')
    .ilike('notes', tagOf(page))
    .eq('is_deleted', false)
    .in('status', [...PLACE_HELD, 'unpaid'])
    .limit(1000);
  if (error) throw new Error(`Could not count the places: ${error.message}`);
  return (data ?? []).filter((r) => r.id !== except && (r.status !== 'unpaid' || RECENTLY_PAYING(r.updated_at))).length;
}

/** Null when the programme has no limit. */
export async function leftIn(db: Db, page: Page, except?: string | null): Promise<number | null> {
  const group = groupOf(page);
  if (!Number(group.places)) return null;
  return placesLeft(group, await placesTaken(db, page, except));
}

/**
 * Does this family get the family price? Yes when another child of theirs holds a place here,
 * or when we already teach a child of theirs at a partner school. We look it up, nobody has to prove it.
 */
export async function isFamily(db: Db, page: Page, who: { email: string; phoneTail: string; studentName: string }): Promise<boolean> {
  if (!Number(groupOf(page).family_fee)) return false;
  const email = who.email.trim().toLowerCase();
  const tail = /^\d{10}$/.test(who.phoneTail) ? who.phoneTail : '';
  const ways: Array<[string, string]> = [];
  if (email.includes('@')) ways.push(['parent_email', plain(email)]);
  if (tail) ways.push(['parent_phone', `%${tail}`]);
  const found = await Promise.all(ways.flatMap(([column, value]) => [
    db.from('prospective_students').select('full_name').ilike(column, value).ilike('notes', tagOf(page)).eq('is_deleted', false).in('status', PLACE_HELD).limit(20)
      .then(({ data, error }) => { if (error) throw new Error(error.message); return (data ?? []).some((r) => !sameName(r.full_name, who.studentName)); }),
    db.from('students').select('id').ilike(column, value).eq('enrollment_type', 'school').eq('is_active', true).eq('is_deleted', false).limit(1)
      .then(({ data, error }) => { if (error) throw new Error(error.message); return Boolean(data?.length); }),
  ]));
  return found.some(Boolean);
}

export type Waiting = { id: string; child: string; parent: string; phone: string; email: string; since: string; wants: string };
/** What a family waiting for a private lesson asked for, kept beside their name. */
export const wantsMark = (text: unknown) => { const t = String(text ?? '').replace(/[[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160); return t ? `[Wants: ${t}]` : ''; };

/** Who asked to be told when a place opens, first come first. */
export async function waitingFor(db: Db, page: Page): Promise<Waiting[]> {
  const { data, error } = await db
    .from('prospective_students')
    .select('id, full_name, parent_name, parent_phone, parent_email, created_at, notes')
    .ilike('notes', tagOf(page))
    .eq('status', 'enquiry')
    .eq('is_deleted', false)
    .order('created_at')
    .limit(200);
  if (error) throw new Error(`Could not read the waiting list: ${error.message}`);
  return (data ?? []).filter((r) => String(r.notes).includes(WAITING_TAG))
    .map((r) => ({ id: r.id, child: r.full_name, parent: r.parent_name ?? '', phone: r.parent_phone ?? '', email: String(r.parent_email ?? '').toLowerCase(), since: r.created_at, wants: [...String(r.notes).matchAll(/\[Wants:\s*([^\]]+)\]/g)].at(-1)?.[1].trim() ?? '' }));
}
