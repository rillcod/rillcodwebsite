import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createEngagementAdminClient } from '@/lib/supabase/admin';
import { syncStudentAccessAndAllocation } from '@/lib/students/student-access-sync';
import { normalizeRillcodTempPassword } from '@/lib/utils/password';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/sync-student-session
 * Authenticated self-repair for users who signed in with valid credentials:
 * - Upgrades legacy `rillcod@XXXX` / `Rillcod#XXXX` temporary passwords in
 *   `auth.users` and `registration_results` to canonical `Rillcod@XXXX`
 * - Repairs stale student `is_active: false` or missing `class_id` / `school_id`
 *   when backed by an active `class_term_rosters` or `students` placement.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();
    if (authErr || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const admin = createEngagementAdminClient();
    const body = await request.json().catch(() => ({}));
    const rawUpgradePw = typeof body?.upgradeRillcodPassword === 'string'
      ? body.upgradeRillcodPassword.trim()
      : '';
    const canonicalTempPassword = /^Rillcod@[A-Za-z0-9]{4,12}$/.test(normalizeRillcodTempPassword(rawUpgradePw))
      ? normalizeRillcodTempPassword(rawUpgradePw)
      : '';

    if (canonicalTempPassword) {
      try {
        await (admin as any).auth?.admin?.updateUserById?.(user.id, {
          password: canonicalTempPassword,
          email_confirm: true,
        });
        if (user.email) {
          await admin
            .from('registration_results')
            .update({ password: canonicalTempPassword })
            .ilike('email', user.email.trim());
        }
      } catch {
        // Non-blocking: user is already signed in
      }
    }

    const { data: profile } = await admin
      .from('portal_users')
      .select('id, role, is_active, is_deleted, full_name, metadata, school_id, class_id')
      .eq('id', user.id)
      .maybeSingle();

    if (!profile || profile.is_deleted || profile.role !== 'student') {
      return NextResponse.json({
        repaired: Boolean(canonicalTempPassword),
        profile: profile ?? null,
      });
    }

    // A closed school's learners stay switched off until the office opens it again.
    if (profile.is_active === false && profile.school_id) {
      const { data: school } = await admin.from('schools').select('is_active, is_deleted').eq('id', profile.school_id).maybeSingle();
      if (school && (school.is_deleted || school.is_active === false)) return NextResponse.json({ repaired: false, profile });
    }

    // The home class stands while the register still has the learner in it. Only a learner with no home,
    // or one whose register moved them to another school class, is placed from the register. A special
    // or online class beside the home class never becomes the home class.
    const { data: activeRows } = await (admin as any)
      .from('class_term_rosters')
      .select('class_id, updated_at, classes!class_term_rosters_class_id_fkey(academic_offerings(enrollment_type))')
      .eq('student_id', user.id)
      .eq('status', 'active')
      .order('updated_at', { ascending: false });
    const kind = (row: any) => [row.classes].flat()[0]?.academic_offerings && [[row.classes].flat()[0].academic_offerings].flat()[0]?.enrollment_type;
    const rows = (activeRows ?? []) as Array<{ class_id: string }>;
    const regular = rows.find((row) => !['special', 'online'].includes(kind(row)));
    let resolvedClassId: string | null = rows.some((row) => row.class_id === profile.class_id)
      ? profile.class_id
      : regular?.class_id ?? profile.class_id ?? rows[0]?.class_id ?? null;

    // Fallback to shadow `students` registry class match when legacy account lacks class_id
    if (!resolvedClassId) {
      const { data: regStudent } = await admin
        .from('students')
        .select('school_id, current_class, section, is_active')
        .eq('user_id', user.id)
        .maybeSingle();

      const classLabel = String(regStudent?.current_class || regStudent?.section || '').trim();
      const targetSchool = regStudent?.school_id || profile.school_id;
      if (classLabel && targetSchool) {
        const { data: matchedClass } = await admin
          .from('classes')
          .select('id')
          .eq('school_id', targetSchool)
          .ilike('name', classLabel)
          .limit(1)
          .maybeSingle();
        if (matchedClass?.id) resolvedClassId = matchedClass.id;
      }
    }

    if (resolvedClassId) {
      await syncStudentAccessAndAllocation(admin as any, {
        studentIds: [user.id],
        classId: resolvedClassId,
        actorId: user.id,
        syncAuth: false,
        // Signing in does not put a learner on this year's list.
        saysHere: false,
      });

      const { data: refreshed } = await admin
        .from('portal_users')
        .select('role, is_active, is_deleted, full_name, metadata, school_id, class_id')
        .eq('id', user.id)
        .maybeSingle();

      return NextResponse.json({ repaired: true, profile: refreshed ?? profile });
    }

    return NextResponse.json({ repaired: false, profile });
  } catch (err: any) {
    return NextResponse.json({ error: err.message ?? 'Internal error' }, { status: 500 });
  }
}
