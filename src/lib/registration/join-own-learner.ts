import { deliverActivationCredentials } from '@/lib/credentials/activation-credentials';
import { isParentLinkConflict, syncExplicitParentStudentLink } from '@/lib/parents/links';
import { findOrCreateParentPortal } from '@/lib/parents/provision';
import { joinBeside, keepsHome } from '@/lib/programmes/join';
import { askOffice, fillLearnerBlanks, type OwnLearner } from '@/lib/programmes/own-learner';
import { reinstateStudentToClass } from '@/lib/students/reinstate-to-class';

/**
 * A paid registration from a learner we already have. They join on their own account, and the
 * form's record is put away once it has done its job, so the child is never on our lists twice.
 */
export async function joinOwnLearner(admin: any, input: {
  own: OwnLearner;
  /** The record the form made. */
  form: any;
  classId: string; className: string | null; schoolId: string; schoolName: string | null; actorId: string | null; programme: string;
}): Promise<{ loginEmail: string; keptHome: boolean }> {
  const { own, form, classId } = input;
  const name = form.full_name || form.name || 'Student';
  const parentName = form.parent_name || 'Parent/Guardian';
  const parentEmail = String(form.parent_email ?? '').trim().toLowerCase();
  const { data: account, error } = await admin.from('portal_users').select('email').eq('id', own.id).single();
  if (error) throw new Error(`reading the learner's account: ${error.message}`);
  const loginEmail = String(account.email ?? '').toLowerCase();

  const keptHome = await keepsHome(admin, own.id, classId);
  if (keptHome) await joinBeside(admin, own.id, classId, input.actorId);
  else {
    const moved = await reinstateStudentToClass(admin, { studentId: own.id, classId, actor: { id: input.actorId as string, role: 'admin' }, forceCrossTeacher: true });
    if (!moved.ok) throw new Error(moved.error);
  }

  const { data: record } = await admin.from('students').select('parent_email').eq('id', own.recordId).maybeSingle();
  const onRecord = String(record?.parent_email ?? '').trim().toLowerCase();
  await fillLearnerBlanks(admin, own.recordId, {
    parent_name: parentName, parent_email: parentEmail || null, parent_phone: form.parent_phone ?? null, date_of_birth: form.date_of_birth ?? null,
  });

  // Money already paid against the form belongs to the learner.
  const { error: moneyError } = await admin.from('payment_transactions').update({ portal_user_id: own.id }).contains('payment_gateway_response', { student_id: form.id });
  if (moneyError) throw new Error(`joining the payment to the learner: ${moneyError.message}`);

  let parentId: string | null = null;
  let anotherParent = Boolean(onRecord && parentEmail && onRecord !== parentEmail);
  if (parentEmail && !anotherParent) {
    const parent = await findOrCreateParentPortal(admin, {
      email: parentEmail, fullName: parentName, phone: form.parent_phone ?? null, schoolId: input.schoolId, schoolName: input.schoolName ?? undefined,
      passwordPolicy: 'set', preserveExistingProfile: true, archiveCredentials: false, batchLabel: 'Online School Parent',
    });
    if (parent.ok && parent.parentId) {
      parentId = parent.parentId;
      try {
        await syncExplicitParentStudentLink(admin, parentId as string, own.recordId, { source: 'online.join' });
      } catch (cause) {
        if (!isParentLinkConflict(cause)) throw cause;
        anotherParent = true;
      }
    }
  }
  if (anotherParent) {
    await askOffice(admin, {
      key: `join-parent:${form.id}`, title: `Check the parent of ${name}`, url: '/dashboard/parents',
      message: `${parentName} (${parentEmail}) registered ${name} for ${input.programme}. Our record has a different parent. The child has joined; say if this person is also the parent.`,
    });
  }

  // Last, so a run that stopped half way is tried again from the start.
  const now = new Date().toISOString();
  const { error: awayError } = await admin.from('students').update({ status: 'approved', approved_at: now, approved_by: input.actorId, is_active: false, is_deleted: true, updated_at: now }).eq('id', form.id);
  if (awayError) throw new Error(`putting the form's record away: ${awayError.message}`);

  if (parentEmail) {
    const first = String(name).trim().split(/\s+/)[0];
    await deliverActivationCredentials(admin, {
      destinationEmail: parentEmail, studentUserId: own.id, studentEmail: loginEmail, studentName: name, studentPassword: '', keepStudentPassword: true,
      parentUserId: parentId ?? own.id, parentName, parentPhone: form.parent_phone ?? null, schoolId: input.schoolId, schoolName: input.schoolName, activation: Boolean(parentId),
      emailSubject: `${name} has joined ${input.programme}`, title: `${first} has joined ${input.programme}`,
      bodyIntro: `Dear ${parentName}, ${first} has joined ${input.programme}. ${first} keeps the same login${keptHome ? ' and stays in the same class at school. After signing in, choose the class to open at the top of the page' : ''}.`,
    }).catch((cause) => console.error('[join-own-learner] message to the parent:', cause));
  }
  return { loginEmail, keptHome };
}
