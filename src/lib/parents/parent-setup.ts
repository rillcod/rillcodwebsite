import { stillWithUs } from '@/lib/academic/standing';
import { listAllAuthUsers, type ListedAuthUser } from '@/lib/auth/list-all-users';
import { deliverPortalCredentials } from '@/lib/credentials/deliver-portal-credentials';
import { phoneKey } from '@/lib/students/learner-match';
import { allRows } from '@/lib/supabase/fetch-all-rows';

/**
 * Where every parent stands between filling a form and opening their account, worked out
 * from the records alone, so the office never has to keep its own list of who was told.
 */
export type ParentStep = 'using' | 'no_child' | 'not_told' | 'waiting' | 'not_delivered' | 'call';
export type ParentSetupRow = {
  id: string; name: string; email: string; phone: string; schoolIds: string[]; school: string;
  children: string[]; formAt: string | null; opened: boolean; invites: number;
  lastMailAt: string | null; lastMail: string | null; step: ParentStep;
};

export const INVITE = 'parent_invite';
export const MOST_INVITES = 3;
export const INVITES_IN_ONE_NIGHT = 15;
/** Days to wait after each invitation before the next one. */
const WAIT_DAYS = [0, 5, 14];
const DAY = 86_400_000;
const FAILED = new Set(['failed', 'suppressed', 'bounced']);

export function parentStep(p: { opened: boolean; children: number; invites: number; told: boolean; email: string; lastFailed: boolean; lastMailAt: string | null }, now: number): ParentStep {
  if (p.opened) return 'using';
  if (!p.children) return 'no_child';
  if (!p.email) return 'call';
  if (p.lastFailed) return 'not_delivered';
  if (p.invites >= MOST_INVITES && now - Date.parse(p.lastMailAt ?? '') > 7 * DAY) return 'call';
  return p.told ? 'waiting' : 'not_told';
}

/** Who may get an invitation tonight. New parents first, then those due a second or third. */
export function dueForInvite(rows: readonly ParentSetupRow[], now: number, most = INVITES_IN_ONE_NIGHT): ParentSetupRow[] {
  return rows
    .filter((r) => r.email && (r.step === 'not_told' || r.step === 'waiting') && r.invites < MOST_INVITES)
    .filter((r) => !r.lastMailAt || now - Date.parse(r.lastMailAt) >= Math.max(WAIT_DAYS[r.invites] ?? 0, 2) * DAY)
    .sort((a, b) => a.invites - b.invites || String(b.formAt ?? '').localeCompare(String(a.formAt ?? '')))
    .slice(0, most);
}

async function read<T = any>(query: any, what: string): Promise<T[]> {
  const { data, error } = await allRows<any>(query);
  if (error) throw new Error(`${what}: ${error.message}`);
  return (data ?? []) as T[];
}
const mail = (value: unknown) => String(value ?? '').trim().toLowerCase();

export type SchoolContacts = { id: string; school: string; learners: number; reachable: number; joined: number; opened: number };

/** Families we can reach, school by school. A learner counts once, whoever the contact came from. */
export function contactsBySchool(
  learners: ReadonlyArray<{ id: string; school_id: string | null; school_name: string | null; rowId: string | null; phone: string | null; email: string | null }>,
  parentOf: ReadonlyMap<string, string>, opened: ReadonlySet<string>,
): SchoolContacts[] {
  const out = new Map<string, SchoolContacts>();
  for (const l of learners) {
    const key = l.school_id ?? '';
    const row = out.get(key) ?? { id: key, school: l.school_name || 'No school', learners: 0, reachable: 0, joined: 0, opened: 0 };
    const parent = l.rowId ? parentOf.get(l.rowId) : undefined;
    row.learners += 1;
    if (parent || phoneKey(l.phone) || mail(l.email)) row.reachable += 1;
    if (parent) row.joined += 1;
    if (parent && opened.has(parent)) row.opened += 1;
    out.set(key, row);
  }
  return [...out.values()].sort((a, b) => b.learners - a.learners);
}

export async function loadParentSetup(db: any, now = Date.now(), schoolIds?: readonly string[]): Promise<{ rows: ParentSetupRow[]; schools: SchoolContacts[] }> {
  const [parents, links, records, people, leads, mails, claims, auth] = await Promise.all([
    read(db.from('portal_users').select('id, full_name, email, phone, school_id, school_name').eq('role', 'parent').eq('is_active', true).not('is_deleted', 'is', true).order('id'), 'parents'),
    read(db.from('parent_student_links').select('id, parent_id, student_id, verified_by_parent_at').order('id'), 'family links'),
    read(db.from('students').select('id, user_id, parent_phone, parent_email').not('user_id', 'is', null).order('id'), 'learner records'),
    read(db.from('portal_users').select('id, full_name, school_id, school_name').eq('role', 'student').eq('is_active', true).not('is_deleted', 'is', true).order('id'), 'learners'),
    read(db.from('form_leads').select('id, email, submitted_at, response_data').order('id'), 'forms'),
    read(db.from('communication_delivery_log').select('id, recipient, status, source_type, created_at, metadata').eq('channel', 'email').order('id'), 'emails'),
    read(db.from('parent_claim_audit').select('id, parent_id, action').in('action', ['linked']).order('id'), 'parents who joined'),
    listAllAuthUsers<ListedAuthUser & { last_sign_in_at?: string | null }>(db),
  ]);
  const opened = new Set<string>([
    ...auth.filter((u) => u.last_sign_in_at).map((u) => u.id),
    ...claims.map((c) => c.parent_id).filter(Boolean),
    ...links.filter((l) => l.verified_by_parent_at).map((l) => l.parent_id),
  ]);
  const learnerOf = new Map(people.map((p) => [p.id, p]));
  const recordOf = new Map(records.map((r) => [r.id, r]));
  const recordFor = new Map(records.map((r) => [r.user_id, r]));
  const childrenOf = new Map<string, any[]>();
  for (const l of links) {
    const child = learnerOf.get(recordOf.get(l.student_id)?.user_id);
    if (child) childrenOf.set(l.parent_id, [...(childrenOf.get(l.parent_id) ?? []), child]);
  }
  const formOf = new Map<string, string>();
  for (const f of leads) {
    const key = mail(f.response_data?.parent_email) || mail(f.email);
    if (key && String(f.submitted_at ?? '') > (formOf.get(key) ?? '')) formOf.set(key, f.submitted_at);
  }
  const mailsTo = new Map<string, any[]>();
  for (const m of mails) mailsTo.set(mail(m.recipient), [...(mailsTo.get(mail(m.recipient)) ?? []), m]);

  const rows = parents.map((p): ParentSetupRow => {
    const kids = childrenOf.get(p.id) ?? [];
    // A code or a receipt is not an invitation, but any mail that reached them proves the address.
    const got = (mailsTo.get(mail(p.email)) ?? []).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    const last = got.at(-1);
    const invited = got.filter((m) => !FAILED.has(m.status) && (m.source_type === INVITE || /portal login|portal access|activated/i.test(m.metadata?.subject ?? '')));
    const seen = opened.has(p.id);
    return {
      id: p.id, name: String(p.full_name ?? '').trim() || 'Parent', email: mail(p.email), phone: String(p.phone ?? ''),
      schoolIds: [...new Set([...kids.map((k) => k.school_id), ...(kids.length ? [] : [p.school_id])].filter(Boolean))],
      school: kids[0]?.school_name || p.school_name || '', children: kids.map((k) => k.full_name),
      formAt: formOf.get(mail(p.email)) ?? null, opened: seen, invites: invited.length,
      lastMailAt: last?.created_at ?? null, lastMail: last?.metadata?.subject ?? null,
      step: parentStep({ opened: seen, children: kids.length, invites: invited.length, told: invited.length > 0, email: mail(p.email), lastFailed: Boolean(last && FAILED.has(last.status)), lastMailAt: last?.created_at ?? null }, now),
    };
  });
  const parentOf = new Map<string, string>(links.map((l) => [l.student_id, l.parent_id]));
  const learners = (await stillWithUs<any>(db, people)).map((p) => {
    const r = recordFor.get(p.id);
    return { id: p.id, school_id: p.school_id, school_name: p.school_name, rowId: r?.id ?? null, phone: r?.parent_phone ?? null, email: r?.parent_email ?? null };
  });
  const mine = schoolIds ? new Set(schoolIds) : null;
  return {
    rows: mine ? rows.filter((r) => r.schoolIds.some((id) => mine.has(id))) : rows,
    schools: contactsBySchool(mine ? learners.filter((l) => l.school_id && mine.has(l.school_id)) : learners, parentOf, opened),
  };
}

const list = (names: string[]) => {
  const first = names.map((n) => String(n ?? '').trim().split(/\s+/)[0]).filter(Boolean);
  return first.length < 2 ? first[0] ?? 'your child' : `${first.slice(0, -1).join(', ')} and ${first.at(-1)}`;
};

/** The words of the invitation, apart from sending it, so the office can see a sample first. */
export function inviteWords(row: Pick<ParentSetupRow, 'name' | 'children' | 'invites' | 'formAt'>) {
  const child = list(row.children);
  return {
    emailSubject: row.invites ? `${child}’s page is still waiting for you` : `${child}’s page at Rillcod is ready for you`,
    title: `Follow ${child} at Rillcod`,
    bodyIntro: `Dear ${row.name}, ${row.formAt ? `thank you for filling the form for ${child}. ` : ''}Your page is ready. You can see ${child}’s results, class work and messages from the teacher in one place. Press the button, then use the details below the first time.`,
  };
}

/** The one invitation. The subject avoids the words that let codes and logins skip the daily limit. */
export async function sendParentInvite(db: any, row: ParentSetupRow, automated: boolean): Promise<boolean> {
  const sent = await deliverPortalCredentials(db, {
    parent: { userId: row.id, email: row.email, displayName: row.name, role: 'parent' },
    parentName: row.name, schoolName: row.school || null, schoolId: row.schoolIds[0] ?? null,
    resetPolicy: 'if-never-signed-in', archiveToRegistrationResults: true, emailChannel: 'external', showParentCredentials: true,
    automated, eventType: INVITE, referenceId: `${row.id}:${row.invites + 1}`,
    ...inviteWords(row),
  });
  return sent.email;
}

/** Sends tonight's invitations. A held or failed one is recorded by the sender and shown to the office. */
export async function inviteParents(db: any, now = Date.now()): Promise<number> {
  const { rows } = await loadParentSetup(db, now);
  let sent = 0;
  for (const row of dueForInvite(rows, now)) if (await sendParentInvite(db, row, true)) sent += 1;
  return sent;
}

/** Emails were saved without saying whose they were, so nobody's history showed them. */
export async function joinEmailsToPeople(db: any): Promise<number> {
  const loose = await read(db.from('communication_delivery_log').select('id, recipient').eq('channel', 'email').is('recipient_user_id', null).order('id'), 'emails');
  if (!loose.length) return 0;
  const people = await read(db.from('portal_users').select('id, email').not('email', 'is', null).order('id'), 'people');
  const byMail = new Map(people.map((p) => [mail(p.email), p.id]));
  const idsFor = new Map<string, string[]>();
  for (const row of loose) {
    const owner = byMail.get(mail(row.recipient));
    if (owner) idsFor.set(owner, [...(idsFor.get(owner) ?? []), row.id]);
  }
  let joined = 0;
  for (const [owner, ids] of idsFor) {
    for (let i = 0; i < ids.length; i += 150) {
      const part = ids.slice(i, i + 150);
      const { error } = await db.from('communication_delivery_log').update({ recipient_user_id: owner }).in('id', part);
      if (error) throw new Error(`emails: ${error.message}`);
      joined += part.length;
    }
  }
  return joined;
}
