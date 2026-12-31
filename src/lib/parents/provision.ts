import type { SupabaseClient } from '@supabase/supabase-js';
import { isInAppEmail } from '@/lib/email/in-app-email';
import { isEmptySignUp } from '@/lib/auth/empty-sign-up';
import { generateTempPassword } from '@/lib/utils/password';
import { preparePortalStructure } from '@/lib/portal/ensure-structure';
import { archivePortalCredential } from '@/lib/credentials/archive-registration-result';
import { nameWords, phoneKey } from '@/lib/students/learner-match';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { syncExplicitParentStudentLink, resolveOrCreateStudentRowId, isParentLinkConflict } from '@/lib/parents/links';

type AnySupabase = SupabaseClient<any>;

export type PasswordPolicy = 'set' | 'reset' | 'keep';

export type FindOrCreateParentInput = {
  email: string;
  fullName?: string | null;
  phone?: string | null;
  schoolId?: string | null;
  schoolName?: string | null;
  /** set = create with new password; reset = always rotate; keep = reuse existing, no new password */
  passwordPolicy?: PasswordPolicy;
  /** Staff-supplied password when creating/resetting (manage UI). Otherwise a temp password is generated. */
  password?: string | null;
  preserveExistingProfile?: boolean;
  archiveCredentials?: boolean;
  batchLabel?: string;
};

export type FindOrCreateParentResult = {
  ok: boolean;
  error?: string;
  status?: number;
  parentId?: string;
  created?: boolean;
  password?: string | null;
};

/** The inbox behind an address. Gmail drops dots and anything after a plus, so ada+1@ and ada+2@ are one person. */
export function mailbox(email: string): string {
  const [name = '', host = ''] = email.trim().toLowerCase().split('@');
  return /^(gmail|googlemail)\.com$/.test(host) ? `${name.split('+')[0].replace(/\./g, '')}@gmail.com` : `${name}@${host}`;
}

/**
 * The email of the account this parent already has, or the one given when they have none.
 * The same inbox is always the same parent. Staff also pass a number, name and school: the same
 * number under the same full name in one school is the same parent with a second email.
 * Never pass those from an open page: a number and a name can be typed by anybody.
 */
export async function knownParentEmail(admin: AnySupabase, who: { email: string; staffKnow?: { phone?: string | null; fullName?: string | null; schoolId?: string | null } }): Promise<string> {
  const email = who.email.trim().toLowerCase();
  const box = mailbox(email), phone = phoneKey(who.staffKnow?.phone), schoolId = who.staffKnow?.schoolId;
  const words = (name: string | null | undefined) => [...new Set(nameWords(name))].sort().join(' ');
  const name = words(who.staffKnow?.fullName);
  const byNumber = Boolean(phone && schoolId && name.includes(' '));
  if (!byNumber && !box.endsWith('@gmail.com')) return email;
  const { data: exact, error } = await admin.from('portal_users').select('id').eq('email', email).neq('is_deleted', true).maybeSingle();
  if (error || exact) return email;

  const parents = () => admin.from('portal_users').select('id, email, phone, full_name').eq('role', 'parent').eq('is_active', true).neq('is_deleted', true);
  const only = (rows: Array<{ email: string | null }> | null) => (rows?.length === 1 ? rows[0].email : null);
  if (box.endsWith('@gmail.com')) {
    const { data } = await allRows<any>(parents().ilike('email', `${box[0]}%`).order('id'));
    const same = only((data ?? []).filter((p: any) => p.email && mailbox(p.email) === box));
    if (same) return same;
  }
  if (!byNumber) return email;
  const { data } = await allRows<any>(parents().eq('school_id', schoolId).order('id'));
  return only((data ?? []).filter((p: any) => p.email && phoneKey(p.phone) === phone && words(p.full_name) === name)) ?? email;
}

/**
 * Single entry point for staff/activation/claim flows that need a parent portal.
 * Dedupes by portal_users email (role=parent). Avoids listUsers(1000) pagination traps.
 */
export async function findOrCreateParentPortal(
  admin: AnySupabase,
  input: FindOrCreateParentInput,
): Promise<FindOrCreateParentResult> {
  const typed = input.email.trim().toLowerCase();
  if (!typed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed)) {
    return { ok: false, status: 400, error: 'A valid parent email is required' };
  }
  const email = await knownParentEmail(admin, { email: typed });

  const passwordPolicy: PasswordPolicy = input.passwordPolicy ?? 'set';
  // An email typed in the phone box is not a number.
  const phone = phoneKey(input.phone) ? input.phone : null;
  const fullName = (input.fullName || 'Parent/Guardian').trim() || 'Parent/Guardian';
  const preserve = input.preserveExistingProfile !== false;

  const { data: found } = await admin
    .from('portal_users')
    .select('id, role, phone, full_name, school_id, class_id, is_active, email')
    .eq('email', email)
    .maybeSingle();
  // An empty record left by a Google sign-in is nobody yet: this parent takes it over.
  const existing = isEmptySignUp(found) ? null : found;

  if (existing && existing.role !== 'parent') {
    return {
      ok: false,
      status: 409,
      error: `This email is already registered as a ${existing.role} account. Use a different email.`,
    };
  }

  // A parent's login must be an inbox they can open: results, codes and a child's reset go there.
  if (!existing && isInAppEmail(email)) {
    return { ok: false, status: 400, error: 'Parents use their own email, such as Gmail. A @rillcod.com login has no inbox.' };
  }

  let schoolId = input.schoolId ?? existing?.school_id ?? null;
  let schoolName = input.schoolName ?? null;
  let placedAuthMeta: Record<string, unknown> = { role: 'parent' };

  if (schoolId) {
    const placed = await preparePortalStructure(admin, {
      role: 'parent',
      schoolId,
      schoolName,
      wantActive: true,
    });
    if (!placed.isActive) {
      return { ok: false, status: 400, error: placed.error || 'Parent portal structure blocked' };
    }
    schoolId = placed.schoolId;
    schoolName = placed.schoolName || schoolName;
    placedAuthMeta = placed.authMetadata ?? placedAuthMeta;
  }

  if (existing?.id) {
    const parentId = existing.id;
    const patch: Record<string, unknown> = {
      is_active: true,
      updated_at: new Date().toISOString(),
    };
    if (schoolId) {
      patch.school_id = schoolId;
      patch.school_name = schoolName;
    }
    if (!preserve) {
      patch.full_name = fullName;
      if (input.phone !== undefined) patch.phone = phone;
    } else if (phone && !existing.phone) {
      patch.phone = phone;
    }
    await admin.from('portal_users').update(patch).eq('id', parentId);

    let password: string | null = null;
    if (passwordPolicy === 'reset' || (passwordPolicy === 'set' && input.password)) {
      password = (input.password?.trim() && input.password.length >= 8)
        ? input.password.trim()
        : generateTempPassword();
      const { error: resetErr } = await admin.auth.admin.updateUserById(parentId, {
        password,
        user_metadata: { full_name: fullName, ...placedAuthMeta },
      });
      if (resetErr) {
        return { ok: false, status: 500, error: resetErr.message || 'Could not reset parent password' };
      }
      if (input.archiveCredentials !== false && schoolId && password) {
        await archivePortalCredential(admin, {
          schoolId,
          schoolName: schoolName ?? null,
          fullName,
          email,
          password,
          className: 'Parent Account',
          batchLabel: input.batchLabel || 'Parent Account',
        });
      }
    }

    return { ok: true, parentId, created: false, password };
  }

  // New parent — create Auth + portal_users
  const password = (input.password?.trim() && input.password.length >= 8)
    ? input.password.trim()
    : generateTempPassword();
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName, ...placedAuthMeta },
  });

  let parentId = created?.user?.id ?? null;
  if (createErr || !parentId) {
    // Race: auth user may already exist without a portal row — recover by email
    // without the listUsers(1000) single-page trap.
    const { findAuthUserIdByEmail } = await import('@/lib/auth/list-all-users');
    const recoveredId = await findAuthUserIdByEmail(admin as any, email).catch(() => null);
    if (recoveredId) {
      const { data: recoveredPortal } = await admin
        .from('portal_users')
        .select('id, role, school_id, class_id, is_active, email')
        .eq('id', recoveredId)
        .maybeSingle();
      const takingOver = isEmptySignUp(recoveredPortal);
      if (recoveredPortal && !takingOver && recoveredPortal.role !== 'parent') {
        return {
          ok: false,
          status: 409,
          error: `This email is already registered as a ${recoveredPortal.role} account. Use a different email.`,
        };
      }
      parentId = recoveredId;
      // See the student kernel: `keep` has nothing to keep when no portal row
      // exists yet, so a recovered-but-unprovisioned parent still gets a
      // deliverable password rather than created:true with password:null.
      const recoverPassword = (input.password?.trim() && input.password.length >= 8)
        ? input.password.trim()
        : (!recoveredPortal || takingOver || passwordPolicy === 'reset' || passwordPolicy === 'set' ? password : null);
      if (recoverPassword) {
        await admin.auth.admin.updateUserById(parentId, {
          password: recoverPassword,
          email_confirm: true,
          user_metadata: { full_name: fullName, ...placedAuthMeta },
        });
      }
      const { error: recoverErr } = await admin.from('portal_users').upsert({
        id: parentId,
        email,
        full_name: fullName,
        phone,
        role: 'parent',
        school_id: schoolId,
        school_name: schoolName,
        is_active: true,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' });
      if (recoverErr) {
        return { ok: false, status: 500, error: recoverErr.message || 'Could not set up parent profile' };
      }
      if (takingOver) {
        // The empty record also made a blank learner on the lists; it was never a learner.
        await admin.from('students')
          .update({ is_deleted: true, is_active: false, user_id: null, updated_at: new Date().toISOString() })
          .eq('user_id', parentId);
      }
      return {
        ok: true,
        parentId,
        created: !recoveredPortal || takingOver,
        password: recoverPassword,
      };
    }

    const { data: again } = await admin
      .from('portal_users')
      .select('id, role')
      .eq('email', email)
      .maybeSingle();
    if (again?.id && again.role === 'parent') {
      return { ok: true, parentId: again.id, created: false, password: null };
    }
    return { ok: false, status: 500, error: createErr?.message || 'Could not create parent account' };
  }

  const { error: upsertErr } = await admin.from('portal_users').upsert({
    id: parentId,
    email,
    full_name: fullName,
    phone,
    role: 'parent',
    school_id: schoolId,
    school_name: schoolName,
    is_active: true,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'id' });

  if (upsertErr) {
    try { await admin.auth.admin.deleteUser(parentId); } catch { /* best-effort */ }
    return { ok: false, status: 500, error: upsertErr.message || 'Could not set up parent profile' };
  }

  if (input.archiveCredentials !== false && schoolId) {
    await archivePortalCredential(admin, {
      schoolId,
      schoolName: schoolName ?? null,
      fullName,
      email,
      password,
      className: 'Parent Account',
      batchLabel: input.batchLabel || 'Parent Account',
    });
  }

  return { ok: true, parentId, created: true, password };
}

/**
 * Provision parent (if needed) and establish the canonical junction link.
 * Fails closed on link conflicts so callers never treat "account created" as "linked".
 */
export async function ensureParentPortalAndLink(
  admin: AnySupabase,
  input: FindOrCreateParentInput & {
    /** students.id or portal_users.id — resolved centrally */
    studentId: string;
    actorId?: string | null;
    source?: string;
  },
): Promise<FindOrCreateParentResult & { studentRowId?: string; linked?: boolean }> {
  const provisioned = await findOrCreateParentPortal(admin, input);
  if (!provisioned.ok || !provisioned.parentId) return provisioned;

  const studentRowId =
    (await resolveOrCreateStudentRowId(admin, input.studentId))
    ?? null;
  if (!studentRowId) {
    return { ...provisioned, ok: false, status: 404, error: 'Student record not found for linking', linked: false };
  }

  try {
    await syncExplicitParentStudentLink(admin, provisioned.parentId, studentRowId, {
      actorId: input.actorId ?? null,
      source: input.source ?? 'ensureParentPortalAndLink',
    });
  } catch (err) {
    if (isParentLinkConflict(err)) {
      return {
        ...provisioned,
        ok: false,
        status: 409,
        error: err.message,
        studentRowId,
        linked: false,
      };
    }
    throw err;
  }

  return { ...provisioned, studentRowId, linked: true };
}
