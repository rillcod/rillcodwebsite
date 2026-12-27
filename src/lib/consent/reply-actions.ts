import { logAudit } from '@/lib/audit/log';
import { attachConsentParentToLead } from '@/lib/consent/attach-parent';
import { childOnForm, childToday } from '@/lib/consent/child-on-form';
import { upsertLeadChildLink } from '@/lib/consent/lead-child-links';
import { waitingChildren, type ReplyChild } from '@/lib/consent/reply-families';
import { correctChildFromForm, syncStudentIdentityAcrossStores } from '@/lib/sync/student-parent-identity';
import { joinFormFamily, linesToClose, readForms, type Only } from '@/lib/parents/form-families';
import { onboardStudent } from '@/lib/students/onboard-student';
import { programLabel } from '@/lib/consent/onboard-lead-children';
import { SINGLE_GRADES } from '@/lib/classes/naming';
import { cleanStudentName } from '@/lib/students/clean-name';
import { nameWords } from '@/lib/students/learner-match';
import { allRows } from '@/lib/supabase/fetch-all-rows';

export type ReplyAnswer =
  | { ok: true; /** The browser makes the account next: that door already does it and sends the login. */ account?: boolean; newParent?: boolean; logins?: Array<{ name: string; email: string; password: string }> }
  | { ok: false; status: number; error: string };
const no = (error: string, status = 409): ReplyAnswer => ({ ok: false, status, error });

export async function loadReplies(db: any, only: Only = {}): Promise<{ world: Awaited<ReturnType<typeof readForms>>; list: ReplyChild[] }> {
  const [world, classes, schools] = await Promise.all([
    readForms(db, only),
    allRows<any>(db.from('classes').select('id, name, school_id, status, teacher_id, program_id, term_id, qa_grade_key, qa_grade_band, band_lvl, band_low, band_high').order('id')),
    allRows<any>(db.from('schools').select('id, name').order('id')),
  ]);
  if (classes.error || schools.error) throw new Error((classes.error ?? schools.error)!.message);
  for (const line of linesToClose(world)) world.closed.add(`${line.leadId}:${line.childIndex}`);
  return { world, list: waitingChildren(world, classes.data ?? [], new Map((schools.data ?? []).map((s: any) => [s.id, s.name]))) };
}

/** Nothing on the form may still say "check this one" once a person has answered. */
async function settleQuestion(db: any, child: ReplyChild) {
  await db.from('form_lead_child_links').delete().eq('lead_id', child.leadId).eq('child_index', child.childIndex).eq('status', 'candidate');
  await db.from('form_leads').update({ match_status: 'new_prospect', match_candidate_id: null }).eq('id', child.leadId).eq('match_status', 'pending_review');
}

/** One answer from staff about one child on a form. */
export async function answerReply(db: any, only: Only, actor: { id: string }, body: Record<string, unknown>): Promise<ReplyAnswer> {
  const { world, list } = await loadReplies(db, { ...only, leadId: String(body.leadId ?? '') });
  const child = list.find((c) => c.leadId === body.leadId && c.childIndex === body.childIndex);
  if (!child) return no('This child is already in place, or is not in your school.');
  const lead = world.leads.find((l) => l.id === child.leadId)!;
  const rd = lead.response_data ?? {};
  const said = async (what: string, more = {}) => logAudit(db, { action: `consent_reply_${what}`, actorId: actor.id, resourceType: 'form_lead', resourceId: child.leadId, newValues: { child: child.childName, line: child.childIndex, ...more } });

  if (body.action === 'not_coming') {
    await db.from('form_leads').update({ status: 'lost', updated_at: new Date().toISOString() }).eq('id', child.leadId);
    await said('not_coming');
    return { ok: true };
  }

  // Staff put the child's details right on the form itself, so matching, the class and the new account all use them.
  if (body.action === 'correct') {
    const name = cleanStudentName(String(body.name ?? '')).trim();
    const gender = String(body.gender ?? ''), grade = String(body.grade ?? ''), age = Number(body.age);
    if (nameWords(name).length < 2) return no('Write the name and surname.', 400);
    if (gender && !['male', 'female'].includes(gender)) return no('Choose boy or girl.', 400);
    if (grade && !(SINGLE_GRADES as readonly string[]).includes(grade)) return no('Choose a class from the list.', 400);
    if (body.age && !(Number.isInteger(age) && age >= 3 && age <= 25)) return no('Write an age from 3 to 25.', 400);
    const before = childOnForm(rd, child.childIndex);
    const right = { name, gender: gender || before.gender, class: grade || before.className, age: body.age ? String(age) : before.age, corrected_on: new Date().toISOString() };
    const rows = Array.isArray(rd.children) && rd.children.length ? [...rd.children] as Array<Record<string, unknown>> : [{}];
    rows[child.childIndex] = { ...rows[child.childIndex], ...right };
    const { error } = await db.from('form_leads').update({
      // What the parent really sent is kept beside it.
      response_data: { ...rd, submission_snapshot: rd.submission_snapshot ?? rd, children: rows, ...(child.childIndex === 0 ? { child_name: right.name, child_gender: right.gender, child_class: right.class, child_age: right.age } : {}) },
      updated_at: new Date().toISOString(),
    }).eq('id', child.leadId);
    if (error) throw error;
    await said('corrected', { before, after: right });
    return { ok: true };
  }

  if (body.action === 'join' || body.action === 'already') {
    const corrected = childOnForm(rd, child.childIndex).correctedOn;
    /** A person has looked at these, so they replace ours. Without that, a form only fills what is empty. */
    const putRight = async (learnerId: string) => {
      if (corrected) await syncStudentIdentityAcrossStores(db, learnerId, { full_name: child.childName, gender: child.gender, age: child.age }, 'overwrite');
    };
    const pick = child.looksLike.find((l) => l.id === body.learnerId);
    const learner = world.learners.find((l) => l.id === pick?.id);
    if (!pick || !learner) return no('Please choose the learner again.', 400);

    // The child is here with another parent. The form is answered, and nobody gains anything.
    if (body.action === 'already') {
      const { error } = await db.from('form_lead_child_links').upsert({
        lead_id: child.leadId, child_index: child.childIndex, student_portal_user_id: learner.id, status: 'unlinked', source: 'staff_link', linked_by: actor.id,
        metadata: { settled: true, student_name: child.childName }, updated_at: new Date().toISOString(),
      }, { onConflict: 'lead_id,child_index' });
      if (error) throw error;
      await settleQuestion(db, child);
      await said('already_here', { learner: learner.id });
      return { ok: true };
    }
    if (pick.heldBy) return no(`${pick.name} is already with ${pick.heldBy}.`);

    if (child.email) {
      const made = await attachConsentParentToLead(db, {
        leadId: child.leadId, parentEmail: child.email.toLowerCase(), parentName: child.parentName || 'Parent', parentPhone: child.phone || null,
        parentSchoolId: child.schoolId, parentSchoolName: child.schoolName || null, childMatches: [], actorId: actor.id,
      });
      if (!made.ok || !made.parentId) return no(made.error ?? 'We could not make the parent account.', made.status);
      const { data: parent } = await db.from('portal_users').select('id, full_name, email, phone').eq('id', made.parentId).single();
      const { data: held } = await db.from('parent_student_links').select('parent_id').eq('student_id', learner.rowId).maybeSingle();
      if (held?.parent_id !== parent.id && !(await joinFormFamily(db, { leadId: child.leadId, childIndex: child.childIndex, formName: child.childName, learner, parent, sure: true, why: '' }, actor.id))) return no('Another parent is already joined to this child.');
      await settleQuestion(db, child);
      await putRight(learner.id);
      await said('joined', { learner: learner.id, parent: parent.id });
      return { ok: true, newParent: made.created };
    }

    // No email, so no account yet. The number still goes on the child, where nothing is saved.
    const { data: row } = await db.from('students').select('parent_name, parent_phone').eq('id', learner.rowId).maybeSingle();
    await db.from('students').update({
      ...(!row?.parent_name?.trim() && child.parentName ? { parent_name: child.parentName } : {}), ...(!row?.parent_phone?.trim() && child.phone ? { parent_phone: child.phone } : {}), updated_at: new Date().toISOString(),
    }).eq('id', learner.rowId);
    await upsertLeadChildLink(db, { lead_id: child.leadId, child_index: child.childIndex, student_portal_user_id: learner.id, student_name: child.childName, student_class: null, link_status: 'approved', source: 'staff_link', linked_by: actor.id });
    await db.from('form_leads').update({ match_status: 'approved', status: 'contacted', ...(child.childIndex === 0 ? { matched_student_id: learner.id } : {}), updated_at: new Date().toISOString() }).eq('id', child.leadId);
    await correctChildFromForm(db, learner.id, rd, child.childIndex, child.leadId);
    await putRight(learner.id);
    await said('joined', { learner: learner.id });
    return { ok: true };
  }

  if (body.action === 'add') {
    const classId = String(body.classId ?? '');
    if (!child.classes.some((c) => c.id === classId)) return no('Please choose a class.', 400);
    await settleQuestion(db, child);
    if (child.email) return { ok: true, account: true };

    const form = childOnForm(rd, child.childIndex);
    const today = childToday(form, lead.submitted_at);
    const { data: how } = lead.form_id ? await db.from('consent_forms').select('enrollment_type, academic_offering_id').eq('id', lead.form_id).maybeSingle() : { data: null };
    const line = Array.isArray(rd.children) ? rd.children[child.childIndex] as { program?: string } | undefined : undefined;
    const made = await onboardStudent({
      track: 'prospect', admin: db, parentId: null, approvedBy: actor.id, classId, enrollmentType: how?.enrollment_type ?? 'school', academicOfferingId: how?.academic_offering_id ?? null,
      prospect: { full_name: child.childName, grade: today.grade, age: today.age, gender: child.gender || null, course_interest: programLabel(line?.program ?? String(rd.program_category ?? '')), parent_name: child.parentName || null, parent_phone: child.phone || null, parent_email: null, school_id: child.schoolId },
    });
    if (!('studentPortalId' in made) || !made.studentPortalId) return no('We could not add this child. Please add them from Students.', 500);
    if (!made.created) return no('A learner with this name is already in the school. Choose them from the list instead.');
    await upsertLeadChildLink(db, { lead_id: child.leadId, child_index: child.childIndex, student_portal_user_id: made.studentPortalId, student_name: child.childName, student_class: null, link_status: 'onboarded', source: 'onboarded', linked_by: actor.id });
    await db.from('form_leads').update({ match_status: 'approved', status: 'enrolled', ...(child.childIndex === 0 ? { matched_student_id: made.studentPortalId } : {}), updated_at: new Date().toISOString() }).eq('id', child.leadId);
    await correctChildFromForm(db, made.studentPortalId, rd, child.childIndex, child.leadId);
    await said('added', { learner: made.studentPortalId, class: classId });
    return { ok: true, logins: [{ name: child.childName, email: made.studentEmail, password: made.studentPassword ?? '' }] };
  }
  return no('Nothing to do.', 400);
}
