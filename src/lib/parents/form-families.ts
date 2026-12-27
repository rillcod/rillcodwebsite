import { correctChildFromForm } from '@/lib/sync/student-parent-identity';
import { childOnForm, slotsForChildren } from '@/lib/consent/child-on-form';
import { upsertLeadChildLink } from '@/lib/consent/lead-child-links';
import { logAudit } from '@/lib/audit/log';
import { isParentLinkConflict, syncExplicitParentStudentLink } from '@/lib/parents/links';
import { phoneKey, rankLearners } from '@/lib/students/learner-match';
import { allRows } from '@/lib/supabase/fetch-all-rows';

/**
 * Finishes what a consent form started. The parent already told us who the child is, so
 * nobody should have to join them by hand a second time.
 *
 * The form page is open to anyone. A child is joined on its own only when the name is that
 * of one learner in that school, nobody else holds the child, and one more thing proves the
 * parent: staff made the account from this form, or we already had their number or email for
 * the child. Everything else is a question for staff, never a guess.
 */
export type Lead = {
  id: string; email: string | null; school_id: string | null; matched_school_id: string | null;
  matched_parent_id: string | null; response_data: Record<string, unknown> | null;
};
export type Learner = {
  id: string; rowId: string; full_name: string | null; school_id: string | null;
  parent_phone: string | null; parent_email: string | null;
};
export type Parent = { id: string; full_name: string | null; email: string | null; phone: string | null };
export type FormFamily = {
  leadId: string; childIndex: number; formName: string; learner: Learner; parent: Parent;
  /** True when it is safe to join without asking. */ sure: boolean; why: string;
};

const mail = (value: unknown) => String(value ?? '').trim().toLowerCase();

export function formFamilies(input: {
  leads: readonly Lead[]; learners: readonly Learner[]; parents: readonly Parent[];
  /** learner row id -> parent id */ heldBy: ReadonlyMap<string, string>;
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
      const good = rankLearners(formName, pool, { phone }).filter((m) => m.level !== 'maybe');
      if (good.length !== 1) continue;
      const { learner, level } = good[0];
      if (input.heldBy.has(learner.rowId)) continue;
      const known = (phoneKey(learner.parent_phone) && [phoneKey(phone), phoneKey(parent.phone)].includes(phoneKey(learner.parent_phone)))
        || (mail(learner.parent_email) && mail(learner.parent_email) === mail(parent.email));
      const contradicts = !known && Boolean(phoneKey(learner.parent_phone) || mail(learner.parent_email));
      const proof = known ? 'We already had this parent’s contact for the child.'
        : rd.portal_created_by || lead.matched_parent_id === parent.id ? 'Staff made this parent’s account from the form.' : '';
      found.push({
        leadId: lead.id, childIndex: i, formName, learner, parent,
        sure: level === 'sure' && Boolean(proof) && !contradicts,
        why: contradicts ? 'We hold a different contact for this child.' : level !== 'sure' ? good[0].reason : proof || 'Nobody has checked this form yet.',
      });
    }
  }
  // Two parents naming the same child is a question, whichever form came first.
  const claims = new Map<string, Set<string>>();
  for (const f of found) claims.set(f.learner.id, (claims.get(f.learner.id) ?? new Set()).add(f.parent.id));
  const seen = new Set<string>();
  return found.filter((f) => {
    const key = `${f.learner.id}:${f.parent.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if ((claims.get(f.learner.id)?.size ?? 0) > 1) { f.sure = false; f.why = 'Two parents named this child.'; }
    return true;
  });
}

async function read<T = any>(query: any, what: string): Promise<T[]> {
  const { data, error } = await allRows<any>(query);
  if (error) throw new Error(`${what}: ${error.message}`);
  return (data ?? []) as T[];
}

export async function loadFormFamilies(db: any, only: { schoolIds?: readonly string[]; leadId?: string } = {}): Promise<FormFamily[]> {
  const { schoolIds, leadId } = only;
  let leadQuery = db.from('form_leads').select('id, email, school_id, matched_school_id, matched_parent_id, response_data');
  if (leadId) leadQuery = leadQuery.eq('id', leadId);
  let learnerQuery = db.from('portal_users').select('id, full_name, school_id').eq('role', 'student').eq('is_active', true).not('is_deleted', 'is', true);
  if (schoolIds) learnerQuery = learnerQuery.in('school_id', schoolIds);
  const [leads, people, rows, parents, links] = await Promise.all([
    read<Lead>(leadQuery.order('id'), 'forms'),
    read(learnerQuery.order('id'), 'learners'),
    read(db.from('students').select('id, user_id, parent_phone, parent_email').not('user_id', 'is', null).order('id'), 'learner records'),
    read<Parent>(db.from('portal_users').select('id, full_name, email, phone').eq('role', 'parent').eq('is_active', true).not('is_deleted', 'is', true).order('id'), 'parents'),
    read(db.from('parent_student_links').select('id, student_id, parent_id').order('id'), 'family links'),
  ]);
  const record = new Map(rows.map((r) => [r.user_id, r]));
  const learners: Learner[] = people.flatMap((p) => {
    const r = record.get(p.id);
    return r ? [{ id: p.id, full_name: p.full_name, school_id: p.school_id, rowId: r.id, parent_phone: r.parent_phone, parent_email: r.parent_email }] : [];
  });
  return formFamilies({ leads, learners, parents, heldBy: new Map(links.map((l) => [l.student_id, l.parent_id])) });
}

export async function joinFormFamily(db: any, family: FormFamily, actorId: string | null = null): Promise<boolean> {
  const { leadId, childIndex, formName, learner, parent } = family;
  try {
    await syncExplicitParentStudentLink(db, parent.id, learner.rowId, { actorId, source: actorId ? 'consent-form.staff' : 'consent-form.night' });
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
  await correctChildFromForm(db, learner.id, lead?.response_data ?? {}, childIndex, leadId);
  return true;
}

/** Joins every sure family. The rest are counted so the office can be asked once. */
export async function joinFormFamilies(db: any, leadId?: string): Promise<{ joined: number; ask: number }> {
  const families = await loadFormFamilies(db, { leadId });
  let joined = 0;
  for (const family of families) if (family.sure && await joinFormFamily(db, family)) joined += 1;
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
