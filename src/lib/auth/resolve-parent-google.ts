import type { SupabaseClient } from '@supabase/supabase-js';
import {
  parentContactCompletionPath,
  parentPortalContactGaps,
} from '@/lib/parents/contact';
import { googleDisplayName } from '@/lib/auth/google-identity';
import { isEmptySignUp } from '@/lib/auth/empty-sign-up';

export type ParentGoogleResolveResult =
  | { ok: true; redirectTo: string }
  | { ok: false; error: string; /** Nobody here yet: they join first with the child's card. */ joinFirst?: true };

type GoogleAuthUser = {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

/**
 * After Google OAuth, only allow an existing parent portal account (same email / id)
 * with a school assignment. Never create parents from Google alone.
 * Google may backfill name/email only — phone and other key fields stay required.
 */
export async function resolveParentGoogleLogin(
  admin: SupabaseClient,
  authUser: GoogleAuthUser,
  redirectTo = '/dashboard',
): Promise<ParentGoogleResolveResult> {
  const email = authUser.email?.trim().toLowerCase();
  if (!email) {
    return { ok: false, error: 'Google did not return an email. Use a Google account with an email address.' };
  }

  // Prefer exact auth id match (auto-linked identities), then email.
  let { data: portal } = await admin
    .from('portal_users')
    .select('id, role, school_id, class_id, is_active, is_deleted, email, full_name, phone')
    .eq('id', authUser.id)
    .maybeSingle();

  if (!portal) {
    const byEmail = await admin
      .from('portal_users')
      .select('id, role, school_id, class_id, is_active, is_deleted, email, full_name, phone')
      .eq('email', email)
      .maybeSingle();
    portal = byEmail.data;
  }

  // Google used to leave an empty, switched-off learner record behind. That is nobody yet.
  if (!portal || portal.is_deleted || isEmptySignUp(portal)) {
    return {
      ok: false,
      joinFirst: true,
      error: 'We do not know this Google email yet. Join once with the number on your child\'s card. After that, Google will sign you in.',
    };
  }

  if (portal.role !== 'parent') {
    return {
      ok: false,
      error: portal.role === 'student'
        ? 'Google is for parents only. Learners sign in with their Rillcod login and password.'
        : 'Google is for parents only. Please sign in with your email and password.',
    };
  }

  if (portal.id !== authUser.id) {
    // Auth email uniqueness should normally auto-link; if IDs diverge, refuse rather than merge blindly.
    return {
      ok: false,
      error:
        'This email already has a parent account. Please sign in with your email and password.',
    };
  }

  if (!portal.school_id) {
    return {
      ok: false,
      error: 'Your account is not joined to a school yet. Please ask the office to finish it.',
    };
  }

  if (!portal.is_active) {
    return {
      ok: false,
      error: 'Your account is switched off. Please contact the office.',
    };
  }

  // Google may fill name only when the school left it blank — never invent phone or other form fields.
  const googleName = googleDisplayName(authUser);
  let fullName = portal.full_name;
  if (googleName && !(fullName ?? '').trim()) {
    await admin
      .from('portal_users')
      .update({ full_name: googleName, updated_at: new Date().toISOString() })
      .eq('id', portal.id);
    fullName = googleName;
  }

  if (parentPortalContactGaps({ full_name: fullName, phone: portal.phone }).length > 0) {
    return { ok: true, redirectTo: parentContactCompletionPath(redirectTo) };
  }

  return { ok: true, redirectTo };
}
