import { correctChildFromForm, syncStudentIdentityAcrossStores } from '@/lib/sync/student-parent-identity';
import { canonicalGrade } from '@/lib/classes/naming';
import { childOnForm, childToday, gradesAgree, misspeltLearner, parentSpelling, slotsForChildren } from '@/lib/consent/child-on-form';
import { upsertLeadChildLink } from '@/lib/consent/lead-child-links';
import { logAudit } from '@/lib/audit/log';
import { isParentLinkConflict, syncExplicitParentStudentLink } from '@/lib/parents/links';
import { phoneKey, rankLearners, sharedNames } from '@/lib/students/learner-match';
import { allRows } from '@/lib/supabase/fetch-all-rows';

/**
 * Finishes what a consent form started. The parent already told us who the child is, so
 * nobody should have to join them by hand a second time.
 *
 * The form page is open to anyone. A child is joined on its own only when the name is that
 * of one learner in that school, nobody else holds the child, and one more thing proves the
 * parent: staff made the account from this form, or we already had their number or email for
 * the child. A name with an extra name in it counts too, when the class agrees as well. Everything else is a question for staff, never a guess.
 */
export type Lead = {
  id: string; email: string | null; school_id: string | null; matched_school_id: string | null;
  matched_parent_id: string | null; response_data: Record<string, unknown> | null; submitted_at?: string | null;
};
export type Learner = {
  id: string; rowId: string; full_name: string | null; school_id: string | null;
  parent_phone: string | null; parent_email: string | null; grade?: string | null; gender?: string | null;
};
export type Parent = { id: string; full_name: string | null; email: string | null; phone: string | null };
export type FormFamily = {
  leadId: string; childIndex: number; formName: string; learner: Learner; parent: Parent;
  /** True when it is safe to join without asking. */ sure: boolean; why: string;
  /** Our own list has this child's name spelt badly. */ misspelt?: boolean;
  /** Another learner with one of these names, who is in the class the form gives. */ rival?: Learner;
};

const mail = (value: unknown) => String(value ?? '').trim().toLowerCase();

export function formFamilies(input: {
  leads: readonly Lead[]; learners: readonly Learner[]; parents: readonly Parent[];
  /** learner row id -> parent id */ heldBy: ReadonlyMap<string, string>;
  /** `${form id}:${learner id}` that staff said is a different child. */ refused?: ReadonlySet<string>;
  /** Forms where the system itself joined a child. The account on them came from that, not from staff. */ joinedAlone?: ReadonlySet<string>;
}): FormFamily[] {
  const byMail = new Map(input.parents.filter((p) => mail(p.email)).map((p) => [mail(p.email), p]));
  const bySchool = new Map<string, Learner[]>();
  for (const l of input.learners) if (l.school_id) bySchool.set(l.school_id, [...(bySchool.get(l.school_id) ?? []), l]);

  const found: FormFamily[] = [];
  for (const lead of input.leads) {
    const rd = lead.response_data ?? {};
    const parent = byMail.get(mail(rd.parent_email) || mail(lead.email));
    if (!parent) continue;
    const pool = bySchool.get(String(lead.matched_school_id ?? lead.school_id ?? '')) ?? [];
    const lines = Array.isArray(rd.children) && rd.children.length ? rd.children.length : 1;
    for (let i = 0; i < lines; i++) {
      const formName = childOnForm(rd, i).name;
      const phone = String(rd.parent_whatsapp ?? '');
      const open = pool.filter((l) => !input.refused?.has(`${lead.id}:${l.id}`));
      const good = rankLearners(formName, open, { phone }).filter((m) => m.level !== 'maybe');
      const child = childOnForm(rd, i);
      const near = good.length <= 1 && good[0]?.level !== 'sure' ? misspeltLearner(child, lead.submitted_at, open) : null;
      const learner = good[0]?.learner ?? near;
      if (good.length > 1 || !learner) continue;
      const misspelt = near === learner && !good[0]?.sameWords;
      const level = misspelt || (good[0].level === 'likely' && good[0].sameWords && gradesAgree(childToday(child, lead.submitted_at), learner.grade)) ? 'sure' : good[0].level;
      if (input.heldBy.has(learner.rowId)) continue;
      // A guess at a badly spelt name is not certain while somebody else fits the class better.
      const nowIn = childToday(child, lead.submitted_at).grade;
      const rival = misspelt && nowIn && canonicalGrade(learner.grade) !== nowIn
        ? open.find((l) => l !== learner && !input.heldBy.has(l.rowId) && canonicalGrade(l.grade) === nowIn && sharedNames(formName, l.full_name) >= 1) : undefined;
      // The number typed on an open form proves nothing: a neighbour knows it too. The account's own number does.
      const known = (phoneKey(learner.parent_phone) && phoneKey(parent.phone) === phoneKey(learner.parent_phone))
        || (mail(learner.parent_email) && mail(learner.parent_email) === mail(parent.email));
      const samePhone = Boolean(phoneKey(learner.parent_phone)) && phoneKey(phone) === phoneKey(learner.parent_phone);
      const contradicts = !known && !samePhone && Boolean(phoneKey(learner.parent_phone) || mail(learner.parent_email));
      const proof = known ? 'We already had this parent’s contact for the child.'
        : rd.portal_created_by || (lead.matched_parent_id === parent.id && !input.joinedAlone?.has(lead.id)) ? 'Staff made this parent’s account from the form.' : '';
      found.push({
        leadId: lead.id, childIndex: i, formName, learner, parent,
        sure: level === 'sure' && Boolean(proof) && !contradicts && !rival,
        why: contradicts ? 'We hold a different contact for this child.' : rival ? 'Another learner fits the class better.' : level !== 'sure' ? good[0].reason : proof || 'Nobody has checked this form yet.', ...(misspelt ? { misspelt } : {}), ...(rival ? { rival } : {}),
      });
    }
  }
  // Two parents naming the same child is a question, whichever form came first.
  const claims = new Map<string, Set<string>>();
  for (const f of found) claims.set(f.learner.id, (claims.get(f.learner.id) ?? new Set()).add(f.parent.id));
  // Two brothers on one form can both look like the one child we have.
  const lines = new Map<string, Set<string>>();
  for (const f of found) if (f.misspelt) lines.set(f.learner.id, new Set(found.filter((o) => o.leadId === f.leadId && o.learner.id === f.learner.id).map((o) => String(o.childIndex))));
  const seen = new Set<string>();
  return found.filter((f) => {
    const key = `${f.learner.id}:${f.parent.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if ((lines.get(f.learner.id)?.size ?? 0) > 1) { f.sure = false; f.why = 'Two children on the form fit this learner.'; }
    if ((claims.get(f.learner.id)?.size ?? 0) > 1) { f.sure = false; f.why = 'Two parents named this child.'; }
    return true;
  });
}

/**
 * Children the parent already has, whose line on the form was never closed. Nobody gains
 * anything here; the form only stops asking.
 */
export function linesToClose(input: {
  leads: readonly Lead[]; learners: readonly Learner[]; parents: readonly Parent[]; heldBy: ReadonlyMap<string, string>;
  /** `${form id}:${line}` and `${form id}:${learner id}` already closed. */ closed: ReadonlySet<string>;
}): Array<{ leadId: string; childIndex: number; formName: string; learnerId: string; parentId: string }> {
  const parentOf = new Map(input.parents.map((p) => [p.id, p]));
  const done = new Set(input.closed);
  const out: Array<{ leadId: string; childIndex: number; formName: string; learnerId: string; parentId: string }> = [];
  for (const lead of input.leads) {
    const rd = lead.response_data ?? {};
    const theirs = input.learners.filter((l) => {
      const parent = parentOf.get(input.heldBy.get(l.rowId) ?? '');
      return parent && (parent.id === lead.matched_parent_id
        || (mail(parent.email) && [mail(rd.parent_email), mail(lead.email)].includes(mail(parent.email)))
        || (phoneKey(parent.phone) && phoneKey(parent.phone) === phoneKey(String(rd.parent_whatsapp ?? ''))));
    });
    const lines = Array.isArray(rd.children) && rd.children.length ? rd.children.length : 1;
    for (let i = 0; i < lines && theirs.length; i++) {
      if (done.has(`${lead.id}:${i}`)) continue;
      const { name } = childOnForm(rd, i);
      const [best, next] = rankLearners(name, theirs).filter((m) => m.level !== 'maybe');
      if (!best || next || done.has(`${lead.id}:${best.learner.id}`)) continue;
      done.add(`${lead.id}:${best.learner.id}`);
      out.push({ leadId: lead.id, childIndex: i, formName: name, learnerId: best.learner.id, parentId: input.heldBy.get(best.learner.rowId)! });
    }
  }
  return out;
}

async function read<T = any>(query: any, what: string): Promise<T[]> {
  const { data, error } = await allRows<any>(query);
  if (error) throw new Error(`${what}: ${error.message}`);
  return (data ?? []) as T[];
}

export type Only = { schoolIds?: readonly string[]; leadId?: string };
const CLOSED = ['approved', 'onboarded'];

/** Everything that says which child on a form is which learner. */
export async function readForms(db: any, only: Only = {}) {
  const { schoolIds, leadId } = only;
  let leadQuery = db.from('form_leads').select('id, email, school_id, matched_school_id, matched_parent_id, matched_student_id, response_data, form_id, status, submitted_at, consent_forms ( title )');
  if (schoolIds) leadQuery = leadQuery.in('school_id', schoolIds);
  if (leadId) leadQuery = leadQuery.eq('id', leadId);
  let learnerQuery = db.from('portal_users').select('id, full_name, school_id, grade, gender, class_id').eq('role', 'student').eq('is_active', true).not('is_deleted', 'is', true);
  if (schoolIds) learnerQuery = learnerQuery.in('school_id', schoolIds);
  const [leads, people, rows, parents, links, lines] = await Promise.all([
    read<Lead & { matched_student_id: string | null; form_id: string | null; status: string; submitted_at: string; consent_forms: { title: string } | null }>(leadQuery.order('id'), 'forms'),
    read(learnerQuery.order('id'), 'learners'),
    read(db.from('students').select('id, user_id, parent_phone, parent_email').not('user_id', 'is', null).order('id'), 'learner records'),
    read<Parent>(db.from('portal_users').select('id, full_name, email, phone').eq('role', 'parent').eq('is_active', true).not('is_deleted', 'is', true).order('id'), 'parents'),
    read(db.from('parent_student_links').select('id, student_id, parent_id').order('id'), 'family links'),
    read(db.from('form_lead_child_links').select('id, lead_id, child_index, student_portal_user_id, status, linked_by, metadata').order('id'), 'form lines'),
  ]);
  const record = new Map(rows.map((r) => [r.user_id, r]));
  const learners: Array<Learner & { class_id: string | null }> = people.flatMap((p) => {
    const r = record.get(p.id);
    return r ? [{ id: p.id, full_name: p.full_name, school_id: p.school_id, rowId: r.id, parent_phone: r.parent_phone, parent_email: r.parent_email, grade: p.grade, gender: p.gender, class_id: p.class_id }] : [];
  });
  const closed = new Set(lines.filter((l) => CLOSED.includes(l.status) || l.metadata?.settled).flatMap((l) => [`${l.lead_id}:${l.child_index}`, `${l.lead_id}:${l.student_portal_user_id}`]));
  const refused = new Set(lines.filter((l) => l.status === 'unlinked').flatMap((l) => [l.student_portal_user_id, ...(l.metadata?.not_these ?? [])].map((who) => `${l.lead_id}:${who}`)));
  // Without this, a parent could name their own child and then somebody else's on one form.
  const joinedAlone = new Set(lines.filter((l) => CLOSED.includes(l.status) && !l.linked_by).map((l) => l.lead_id));
  return { leads, learners, parents, heldBy: new Map<string, string>(links.map((l) => [l.student_id, l.parent_id])), closed, refused, joinedAlone };
}

export async function loadFormFamilies(db: any, only: Only = {}): Promise<FormFamily[]> {
  return formFamilies(await readForms(db, only));
}

export async function joinFormFamily(db: any, family: FormFamily, actorId: string | null = null): Promise<boolean> {
  const { leadId, childIndex, formName, learner, parent } = family;
  try {
    await syncExplicitParentStudentLink(db, parent.id, learner.rowId, { actorId, source: actorId ? 'consent-form.staff' : 'consent-form.alone' });
  } catch (cause) {
    if (isParentLinkConflict(cause)) return false;
    throw cause;
  }
  const { error } = await db.from('form_lead_child_links').delete().eq('lead_id', leadId).eq('student_portal_user_id', learner.id).neq('child_index', childIndex);
  if (error) throw error;
  await upsertLeadChildLink(db, {
    lead_id: leadId, child_index: childIndex, student_portal_user_id: learner.id, student_name: formName, student_class: null,
    link_status: 'approved', source: actorId ? 'staff_link' : 'match_review', linked_by: actorId,
  });
  const { data: lead } = await db.from('form_leads').select('response_data').eq('id', leadId).maybeSingle();
  await db.from('form_leads').update({
    match_status: 'approved', status: 'contacted', matched_parent_id: parent.id,
    ...(childIndex === 0 ? { matched_student_id: learner.id } : {}), updated_at: new Date().toISOString(),
  }).eq('id', leadId);
  // Our spelling first, so the rest of the form is seen to be about the same child.
  const right = parentSpelling(formName, learner.full_name);
  if (right) {
    await syncStudentIdentityAcrossStores(db, learner.id, { full_name: right }, 'overwrite');
    await logAudit(db, { action: 'learner_name_from_form', actorId: actorId ?? undefined, resourceType: 'portal_user', resourceId: learner.id, oldValues: { full_name: learner.full_name }, newValues: { full_name: right, form: leadId } });
  }
  await correctChildFromForm(db, learner.id, lead?.response_data ?? {}, childIndex, leadId);
  return true;
}

/** Joins every sure family. The rest are counted so the office can be asked once. */
export async function joinFormFamilies(db: any, only: string | Only = {}): Promise<{ joined: number; ask: number }> {
  const world = await readForms(db, typeof only === 'string' ? { leadId: only } : only);
  const families = formFamilies(world);
  let joined = 0;
  for (const family of families) if (family.sure && await joinFormFamily(db, family)) joined += 1;
  for (const line of linesToClose(world)) {
    await upsertLeadChildLink(db, {
      lead_id: line.leadId, child_index: line.childIndex, student_portal_user_id: line.learnerId, student_name: line.formName, student_class: null,
      link_status: 'approved', source: 'parent_ownership_sync', linked_by: null,
    });
    await db.from('form_leads').update({ match_status: 'approved', matched_parent_id: line.parentId, ...(line.childIndex === 0 ? { matched_student_id: line.learnerId } : {}), updated_at: new Date().toISOString() }).eq('id', line.leadId);
  }
  return { joined, ask: families.filter((f) => !f.sure).length };
}

type Line = { id: string; lead_id: string; child_index: number; student_portal_user_id: string; status: string; source: string; linked_by: string | null; metadata: unknown };

/** The lines of one form whose learners sit on each other's lines, already put right. */
export function straightenLines(names: readonly string[], lines: readonly Line[], nameOf: ReadonlyMap<string, string | null>): Line[] {
  const slots = slotsForChildren(names, lines.map((l) => ({ id: l.student_portal_user_id, full_name: nameOf.get(l.student_portal_user_id) ?? null })));
  const right = new Map([...slots].map(([index, id]) => [id, index]));
  const moved = lines.filter((l) => right.has(l.student_portal_user_id) && right.get(l.student_portal_user_id) !== l.child_index);
  const staying = new Set(lines.filter((l) => !moved.includes(l)).map((l) => l.child_index));
  if (moved.some((l) => staying.has(right.get(l.student_portal_user_id)!))) return [];
  return moved.map((l) => ({ ...l, child_index: right.get(l.student_portal_user_id)! }));
}

/** An older job filled a form's lines in any order, so brothers stood on each other's lines. */
export async function straightenForms(db: any): Promise<number> {
  const lines = await read<Line>(db.from('form_lead_child_links').select('id, lead_id, child_index, student_portal_user_id, status, source, linked_by, metadata').in('status', ['approved', 'onboarded']).order('id'), 'form lines');
  const byLead = new Map<string, Line[]>();
  for (const l of lines) byLead.set(l.lead_id, [...(byLead.get(l.lead_id) ?? []), l]);
  const many = [...byLead].filter(([, own]) => own.length > 1);
  if (!many.length) return 0;
  const [leads, people] = await Promise.all([
    read(db.from('form_leads').select('id, response_data').in('id', many.map(([id]) => id)).order('id'), 'forms'),
    read(db.from('portal_users').select('id, full_name').in('id', many.flatMap(([, own]) => own.map((l) => l.student_portal_user_id))).order('id'), 'learners'),
  ]);
  const nameOf = new Map<string, string | null>(people.map((p) => [p.id, p.full_name]));
  let fixed = 0;
  for (const lead of leads) {
    const own = byLead.get(lead.id)!;
    const count = Array.isArray(lead.response_data?.children) ? lead.response_data.children.length : 1;
    const moved = straightenLines(Array.from({ length: count }, (_, i) => childOnForm(lead.response_data, i).name), own, nameOf);
    if (!moved.length) continue;
    // Both the line and the learner are unique on a form, so a swap has to leave first.
    const { error: gone } = await db.from('form_lead_child_links').delete().in('id', moved.map((l) => l.id));
    if (gone) throw new Error(gone.message);
    const { error } = await db.from('form_lead_child_links').insert(moved);
    if (error) {
      await db.from('form_lead_child_links').insert(own.filter((l) => moved.some((m) => m.id === l.id)));
      throw new Error(error.message);
    }
    const first = moved.find((l) => l.child_index === 0);
    if (first) await db.from('form_leads').update({ matched_student_id: first.student_portal_user_id }).eq('id', lead.id);
    await logAudit(db, { action: 'consent_lines_straightened', resourceType: 'form_lead', resourceId: lead.id, oldValues: { lines: own.map((l) => [l.child_index, l.student_portal_user_id]) }, newValues: { lines: moved.map((l) => [l.child_index, l.student_portal_user_id]) } });
    fixed += moved.length;
  }
  return fixed;
}
