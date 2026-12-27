import { createClient } from '@supabase/supabase-js';
import { logAudit } from '@/lib/audit/log';
import { SMTP_FROM_EMAIL } from '@/config/brand';
import { buildRillcodTransactionalEmailHtml, escapeHtml, isInAppEmail } from '@/lib/email/rillcod-transactional-email';
import { resolveStudentFromCode } from '@/lib/parent-claim/resolve';
import { getParentsForStudentPortalId } from '@/lib/parents/links';
import { readLearnerDetails, roughBirthday, saveLearnerDetails } from '@/lib/students/learner-details';
import { notificationsService } from '@/services/notifications.service';

/**
 * A learner's login (ada123@rillcod.com) carries our name but has no inbox. So a forgotten
 * password goes to the parent we have joined to them, or, when there is none, to their class
 * teacher. Knowing a username never changes a password by itself.
 */
export type Learner = { id: string; full_name: string | null; email: string; class_id: string | null };
const REAL_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY = 86_400_000;

export const firstName = (name: string | null | undefined) => String(name ?? '').trim().split(/\s+/)[0] || 'the learner';

/** mrs.obi@gmail.com is shown as m•••@gmail.com: enough for the family to know which inbox. */
export function hideEmail(email: string): string {
  const [name, place] = email.split('@');
  return `${name.slice(0, 1)}•••@${place}`;
}

/** The username, the whole login, or a code printed on the card. */
export async function findLearner(db: any, typed: string): Promise<Learner | null> {
  const said = typed.replace(/\s+/g, '').toLowerCase();
  if (!said) return null;
  const columns = 'id, full_name, email, class_id';
  const learner = (query: any) => query.eq('role', 'student').not('is_deleted', 'is', true).maybeSingle();
  const { data: byLogin, error } = await learner(db.from('portal_users').select(columns).eq('email', said.includes('@') ? said : `${said}@rillcod.com`));
  if (error) throw new Error(error.message);
  if (byLogin) return byLogin;
  if (said.includes('@')) return null;
  const id = await resolveStudentFromCode(db, typed.trim());
  if (!id) return null;
  const { data: byCode } = await learner(db.from('portal_users').select(columns).eq('id', id));
  return byCode ?? null;
}

/** Only a parent already joined to the child. An email somebody merely typed on a form is not enough. */
async function joinedParents(db: any, learnerId: string): Promise<Array<{ id: string; full_name: string | null; email: string }>> {
  const linked = await getParentsForStudentPortalId(db, learnerId);
  if (!linked.length) return [];
  const { data, error } = await db.from('portal_users').select('id').in('id', linked.map((p) => p.id)).eq('is_active', true).not('is_deleted', 'is', true);
  if (error) throw new Error(error.message);
  const live = new Set((data ?? []).map((p: { id: string }) => p.id));
  return linked
    .filter((p) => live.has(p.id) && p.email && REAL_EMAIL.test(p.email.trim()) && !isInAppEmail(p.email))
    .map((p) => ({ id: p.id, full_name: p.full_name, email: p.email!.trim().toLowerCase() }));
}

export function buildLearnerResetEmail(args: { parentName: string | null; learner: Pick<Learner, 'full_name' | 'email'>; link: string; missing: string[] }): { subject: string; html: string } {
  const child = firstName(args.learner.full_name);
  const line = (text: string) => `<p style="margin:0 0 12px;">${text}</p>`;
  return {
    subject: `Choose a new password for ${child}`,
    html: buildRillcodTransactionalEmailHtml({
      title: `Choose a new password for ${child}`,
      bodyHtml: [
        line(`Hello ${escapeHtml(args.parentName?.trim() || 'Parent')}, somebody asked for a new password for ${escapeHtml(child)}. Press the button to choose one.`),
        args.missing.length ? line(`We will also ask for ${escapeHtml(child)}’s ${args.missing.join(' and ')}, because we do not have it yet.`) : '',
        line('The link works once, for one hour. If you did not ask, do nothing: the old password still works.'),
      ].join(''),
      summaryRows: [{ label: 'Name we have', value: args.learner.full_name?.trim() || 'Nothing yet' }, { label: 'Login', value: args.learner.email }],
      cta: { href: args.link, label: 'Choose a new password' },
    }),
  };
}

async function tellTeacher(db: any, learner: Learner): Promise<void> {
  const { data: cls } = learner.class_id
    ? await db.from('classes').select('id, name, teacher_id').eq('id', learner.class_id).maybeSingle()
    : { data: null };
  let people: string[] = cls?.teacher_id ? [cls.teacher_id] : [];
  if (!people.length) {
    const { data: office } = await db.from('portal_users').select('id').eq('role', 'admin').eq('is_active', true).not('is_deleted', 'is', true);
    people = (office ?? []).map((p: { id: string }) => p.id);
  }
  if (!people.length) throw new Error('There is nobody to tell.');
  const name = learner.full_name?.trim() || learner.email;
  const title = `${name} forgot their password`;
  // Pressing the button many times tells the teacher once a day.
  const { data: told, error: readError } = await db.from('notifications').select('id').in('user_id', people).eq('title', title).gte('created_at', new Date(Date.now() - DAY).toISOString()).limit(1);
  if (readError) throw new Error(readError.message);
  if (told?.length) return;
  const now = new Date().toISOString();
  const { error } = await db.from('notifications').insert(people.map((id) => ({
    user_id: id, title, type: 'info', is_read: false, created_at: now, updated_at: now,
    message: `${cls?.name ? `Class: ${cls.name}. ` : ''}We have no parent email for them. Tick them in the class, press Reset Passwords, and ask for a parent’s email so it can go there next time.`,
    action_url: cls ? `/dashboard/classes/${cls.id}` : '/dashboard/records',
  })));
  if (error) throw new Error(error.message);
}

export async function askLearnerReset(db: any, learner: Learner, site: string): Promise<{ sentTo: string[] } | { teacher: true }> {
  const parents = await joinedParents(db, learner.id);
  if (!parents.length) {
    await tellTeacher(db, learner);
    return { teacher: true };
  }
  const { data, error } = await db.auth.admin.generateLink({ type: 'recovery', email: learner.email });
  const token = data?.properties?.hashed_token;
  if (error || !token) throw new Error(error?.message ?? 'No reset link was made.');
  const have = await readLearnerDetails(db, learner.id);
  const need = [!have?.gender && 'gender', roughBirthday(have?.date_of_birth) && 'birthday'].filter(Boolean) as string[];
  const link = `${site}/reset-password?child=${encodeURIComponent(token)}${need.length ? `&need=${need.join(',')}` : ''}`;
  const sentTo: string[] = [];
  for (const parent of parents) {
    const { subject, html } = buildLearnerResetEmail({ parentName: parent.full_name, learner, link, missing: need });
    try {
      await notificationsService.sendExternalEmail({ to: parent.email, subject, html, automated: false, fromName: 'Rillcod Technologies', fromEmail: SMTP_FROM_EMAIL, eventType: 'learner_password_reset', referenceId: learner.id } as any);
      sentTo.push(hideEmail(parent.email));
    } catch (cause) {
      console.error('[learner-reset] email not sent:', cause);
    }
  }
  if (sentTo.length) return { sentTo };
  await tellTeacher(db, learner);
  return { teacher: true };
}

/** The link proves the parent's inbox. The new password and any missing details are saved together. */
export async function finishLearnerReset(
  db: any, token: string, password: string, said: { full_name?: string | null; gender?: string | null; date_of_birth?: string | null },
): Promise<{ login: string; asked: boolean } | null> {
  const once = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await once.auth.verifyOtp({ token_hash: token, type: 'recovery' });
  if (error || !data.user || !data.session) return null;
  const { data: learner } = await db.from('portal_users').select('id, full_name, email').eq('id', data.user.id).eq('role', 'student').not('is_deleted', 'is', true).maybeSingle();
  if (!learner) return null;
  const { error: failed } = await db.auth.admin.updateUserById(learner.id, { password });
  if (failed) throw new Error(failed.message);
  // Anyone still signed in with the old password is signed out.
  await db.auth.admin.signOut(data.session.access_token, 'global').catch(() => null);

  const [parent] = await joinedParents(db, learner.id).catch(() => []);
  let asked = false;
  if (said.full_name?.trim() || said.gender || said.date_of_birth) {
    // The password is already changed, so a detail that cannot be saved must not look like a failure.
    try {
      asked = (await saveLearnerDetails(db, learner.id, said, { id: parent?.id ?? learner.id, name: parent?.full_name ?? null, source: 'parent' })).asked.length > 0;
    } catch (cause) {
      console.error('[learner-reset] details not saved:', cause);
    }
  }
  await logAudit(db, { action: 'learner_password_reset_by_parent', actorId: parent?.id ?? learner.id, resourceType: 'portal_user', resourceId: learner.id, tableName: 'portal_users', newValues: { password_changed: true } });
  return { login: learner.email, asked };
}
