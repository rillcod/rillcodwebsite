import { findBookContact, phonesMatch } from '@/lib/crm/contact-book';
import { captureIntakeLead } from '@/lib/crm/intake-capture';
import { isInAppEmail } from '@/lib/email/rillcod-transactional-email';
import { completeParentClaim, type ClaimResult } from '@/lib/parent-claim/complete';
import { allRows } from '@/lib/supabase/fetch-all-rows';

/**
 * Parents who scanned a child's card, asked for a code and stopped before the end. They told us who
 * they are and which child is theirs, so they are kept in Contacts and shown to staff with the child.
 * The code was never entered, so nobody is joined until a person says yes.
 */
export type Attempt = { student_id: string | null; email: string | null; phone: string | null; action: string; note: string | null; created_at: string };
type Child = { id: string; rowId: string | null; full_name: string | null; school_name: string | null };
type Parent = { id: string; full_name: string | null; email: string | null; phone: string | null };
export type StoppedClaim = {
  key: string; name: string; relationship: string; email: string; phone: string; at: string;
  learnerId: string; learnerName: string; school: string;
  /** They typed a school login, which has no mailbox. Their own email is needed first. */ needsEmail: boolean;
  /** An account this parent already has, so a second one is never made */ parentId: string | null; parentEmail: string | null;
};

export const SET_ASIDE = 'parent_claim_set_aside';
export const BROUGHT_BACK = 'parent_claim_brought_back';

const mail = (value: unknown) => String(value ?? '').trim().toLowerCase();

export function stoppedClaims(input: { attempts: readonly Attempt[]; children: readonly Child[]; parents: readonly Parent[]; held: ReadonlySet<string>; /** Claims a person took off the list, and when. A later try brings the parent back. */ aside?: ReadonlyMap<string, string> }): StoppedClaim[] {
  const childOf = new Map(input.children.map((c) => [c.id, c]));
  const parentByMail = new Map(input.parents.filter((p) => mail(p.email)).map((p) => [mail(p.email), p]));
  const out: StoppedClaim[] = [];
  // Newest first: when somebody corrected their email and tried again, the last one is right.
  for (const a of [...input.attempts].sort((x, y) => y.created_at.localeCompare(x.created_at))) {
    const child = a.student_id ? childOf.get(a.student_id) : undefined;
    const email = mail(a.email);
    if (!child || !email || (child.rowId && input.held.has(child.rowId))) continue;
    const said = a.note?.match(/started — (.+?) \(([^)]*)\)/);
    const same = out.find((c) => c.learnerId === child.id && (c.email === email || phonesMatch(c.phone, a.phone)));
    if (same) {
      if (!same.name && said) Object.assign(same, { name: said[1].trim(), relationship: said[2] });
      same.phone ||= a.phone ?? '';
      continue;
    }
    const sharing = input.parents.filter((p) => phonesMatch(p.phone, a.phone));
    const parent = parentByMail.get(email) ?? (sharing.length === 1 ? sharing[0] : undefined);
    out.push({
      key: `${child.id}:${email}`, name: said?.[1].trim() ?? '', relationship: said?.[2] ?? '', email, phone: a.phone ?? '', at: a.created_at,
      learnerId: child.id, learnerName: child.full_name ?? '', school: child.school_name ?? '', needsEmail: !parent && isInAppEmail(email), parentId: parent?.id ?? null, parentEmail: mail(parent?.email) || null,
    });
  }
  const waiting = out.filter((c) => !((input.aside?.get(c.key) ?? '') >= c.at));
  return waiting.map((c) => ({ ...c, name: c.name || input.parents.find((p) => p.id === c.parentId)?.full_name || 'A parent' }));
}

async function read<T = any>(query: any, what: string): Promise<T[]> {
  const { data, error } = await allRows<any>(query);
  if (error) throw new Error(`${what}: ${error.message}`);
  return (data ?? []) as T[];
}

export async function loadStoppedClaims(db: any, schoolIds?: readonly string[]): Promise<StoppedClaim[]> {
  let learnerQuery = db.from('portal_users').select('id, full_name, school_name').eq('role', 'student').eq('is_active', true).not('is_deleted', 'is', true);
  if (schoolIds) learnerQuery = learnerQuery.in('school_id', schoolIds);
  const [attempts, people, rows, parents, links, answers] = await Promise.all([
    read<Attempt>(db.from('parent_claim_audit').select('id, student_id, email, phone, action, note, created_at').in('action', ['code_sent', 'otp_failed', 'otp_verified', 'completion_failed']).order('id'), 'parent claims'),
    read(learnerQuery.order('id'), 'learners'),
    read(db.from('students').select('id, user_id').not('user_id', 'is', null).order('id'), 'learner records'),
    read<Parent>(db.from('portal_users').select('id, full_name, email, phone').eq('role', 'parent').eq('is_active', true).not('is_deleted', 'is', true).order('id'), 'parents'),
    read(db.from('parent_student_links').select('id, student_id').order('id'), 'family links'),
    read(db.from('audit_logs').select('id, action, new_value, created_at').in('action', [SET_ASIDE, BROUGHT_BACK]).order('created_at').order('id'), 'claims set aside'),
  ]);
  const rowOf = new Map(rows.map((r) => [r.user_id, r.id]));
  const aside = new Map<string, string>();
  for (const row of answers) if (row.action === SET_ASIDE) aside.set(row.new_value, row.created_at); else aside.delete(row.new_value);
  return stoppedClaims({ attempts, parents, aside, held: new Set(links.map((l) => l.student_id)), children: people.map((p) => ({ ...p, rowId: rowOf.get(p.id) ?? null })) });
}

export type ClaimWords = {
  fullName: string; email: string; phone: string | null; relationship: string | null;
  childName?: string | null; childGender?: string | null; childAge?: number | null; childDob?: string | null;
};

/** Keeps the parent in Contacts, joined to the child they named. Somebody already there is only updated. */
export async function keepClaimInContacts(db: any, learnerId: string, said: ClaimWords): Promise<string | null> {
  const { data: learner } = await db.from('portal_users').select('full_name, school_name, section_class').eq('id', learnerId).maybeSingle();
  return captureIntakeLead(db, {
    channel: 'parent_claim', captureStage: 'partial', fullName: said.fullName, email: said.email, phone: said.phone,
    childName: learner?.full_name ?? said.childName ?? null, schoolName: learner?.school_name ?? null, className: learner?.section_class ?? null,
    formTitle: 'Asked for their child’s page',
    child: { learner_id: learnerId, relationship: said.relationship, said_name: said.childName ?? null, gender: said.childGender ?? null, age: said.childAge ?? null, date_of_birth: said.childDob ?? null },
  });
}

/** A person said yes: finish the claim the usual way, with what the parent wrote about the child. */
export async function joinStoppedClaim(db: any, claim: StoppedClaim, actorId: string, typedEmail?: string): Promise<ClaimResult> {
  // Staff may put a mistyped email right. An account the parent already has always keeps its own.
  const typed = mail(typedEmail);
  const email = claim.parentEmail ?? (typed || claim.email);
  if (isInAppEmail(email) && !claim.parentId) return { ok: false, status: 400, error: 'Ask this parent for their own email first.' };
  if (!/^\S+@\S+\.\S+$/.test(email)) return { ok: false, status: 400, error: 'Please check the email address.' };
  const contact = await findBookContact(db, { userId: claim.parentId, email: claim.email, phone: claim.phone });
  const kids = Array.isArray(contact?.metadata?.children) ? contact.metadata.children as Record<string, any>[] : [];
  const wrote = kids.find((c) => c.learner_id === claim.learnerId) ?? {};
  return completeParentClaim(db, claim.learnerId, {
    fullName: claim.name, email, phone: claim.phone || null, relationship: claim.relationship || null,
    childName: wrote.said_name ?? undefined, childGender: wrote.gender ?? null, childAge: wrote.age ?? null, childDob: wrote.date_of_birth ?? null,
    confirmedBy: actorId,
  });
}
