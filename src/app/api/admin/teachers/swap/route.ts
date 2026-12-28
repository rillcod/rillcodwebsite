import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logAudit } from '@/lib/audit/log';
import { requireSupabaseWrite } from '@/lib/supabase/require-result';
import { handoverTeacherWork, unassignTeacherClasses } from '@/lib/teachers/handover';
import {
  prepareRoleSpecificWipe,
  pruneRegistrationArchiveByEmails,
  wipePortalUserCascade,
} from '@/lib/students/permanent-wipe';
import { generateTempPassword } from '@/lib/utils/password';

export const dynamic = 'force-dynamic';

type SwapMode = 'existing' | 'exchange' | 'new' | 'unassign';
type OutgoingAction = 'keep' | 'deactivate' | 'remove';

/**
 * GET /api/admin/teachers/swap?teacherId=<uuid>&schoolId=<optional>
 * Returns a live preview of the classes, students, and schools that will be affected
 * by a swap, mutual exchange, or removal — so admins verify impact before clicking confirm.
 */
export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const admin = createAdminClient();
    const { data: caller } = await admin
      .from('portal_users')
      .select('id, role, is_active, is_deleted')
      .eq('id', user.id)
      .maybeSingle();

    if (!caller || caller.role !== 'admin' || caller.is_deleted || caller.is_active === false) {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }

    const url = new URL(req.url);
    const teacherId = url.searchParams.get('teacherId')?.trim() || '';
    const schoolId = url.searchParams.get('schoolId')?.trim() || null;
    if (!teacherId) return NextResponse.json({ error: 'teacherId is required' }, { status: 400 });

    let classesQuery = admin
      .from('classes')
      .select('id, name, school_id, current_students, schools(name)')
      .eq('teacher_id', teacherId)
      .order('name');
    if (schoolId) classesQuery = classesQuery.eq('school_id', schoolId);

    const [{ data: classesRaw }, { data: schoolsRaw }, { data: allClassesRaw }, { data: allDeployRaw }] = await Promise.all([
      classesQuery,
      admin
        .from('teacher_schools')
        .select('school_id, schools(name)')
        .eq('teacher_id', teacherId),
      admin
        .from('classes')
        .select('teacher_id, school_id')
        .not('teacher_id', 'is', null),
      admin
        .from('teacher_schools')
        .select('teacher_id, school_id'),
    ]);

    const classes = ((classesRaw ?? []) as any[]).map((c) => ({
      id: String(c.id),
      name: String(c.name || 'Class'),
      school_id: c.school_id ? String(c.school_id) : null,
      school_name: c.schools?.name ? String(c.schools.name) : null,
      current_students: Number(c.current_students) || 0,
    }));

    const schoolMap = new Map<string, string>();
    for (const s of (schoolsRaw ?? []) as any[]) {
      if (s?.school_id) schoolMap.set(String(s.school_id), String(s.schools?.name || 'School'));
    }
    for (const c of classes) {
      if (c.school_id && c.school_name && !schoolMap.has(c.school_id)) {
        schoolMap.set(c.school_id, c.school_name);
      }
    }

    const targetSchoolSet = new Set<string>(
      schoolId ? [schoolId] : Array.from(schoolMap.keys()),
    );
    const classLoadByTeacher: Record<string, number> = {};
    const schoolsByTeacher: Record<string, Set<string>> = {};

    for (const row of (allClassesRaw ?? []) as any[]) {
      const tid = row?.teacher_id ? String(row.teacher_id) : null;
      if (!tid) continue;
      classLoadByTeacher[tid] = (classLoadByTeacher[tid] ?? 0) + 1;
      if (row.school_id) {
        if (!schoolsByTeacher[tid]) schoolsByTeacher[tid] = new Set();
        schoolsByTeacher[tid].add(String(row.school_id));
      }
    }
    for (const row of (allDeployRaw ?? []) as any[]) {
      const tid = row?.teacher_id ? String(row.teacher_id) : null;
      if (!tid || !row.school_id) continue;
      if (!schoolsByTeacher[tid]) schoolsByTeacher[tid] = new Set();
      schoolsByTeacher[tid].add(String(row.school_id));
    }

    const teacherMetrics: Record<string, { classCount: number; schoolCount: number; sameSchool: boolean }> = {};
    const allTids = new Set([...Object.keys(classLoadByTeacher), ...Object.keys(schoolsByTeacher)]);
    for (const tid of allTids) {
      const tSchools = schoolsByTeacher[tid] ?? new Set<string>();
      const sameSchool = Array.from(targetSchoolSet).some((sid) => tSchools.has(sid));
      teacherMetrics[tid] = {
        classCount: classLoadByTeacher[tid] ?? 0,
        schoolCount: tSchools.size,
        sameSchool,
      };
    }

    const studentCount = classes.reduce((sum, c) => sum + c.current_students, 0);
    return NextResponse.json({
      classCount: classes.length,
      studentCount,
      classes,
      schools: Array.from(schoolMap.entries()).map(([id, name]) => ({ id, name })),
      teacherMetrics,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Could not load impact preview' }, { status: 500 });
  }
}

/**
 * POST /api/admin/teachers/swap
 *
 * Safely hands over a teacher's schools, classes, learners, reports, lesson plans,
 * exams, and assignments to either:
 *   - an existing teacher (`mode: 'existing'`)
 *   - a brand-new replacement teacher created fresh with their own login (`mode: 'new'`)
 *   - unassigned (`mode: 'unassign'`, detaching classes without deleting any student or work)
 *
 * Then applies `outgoingAction`:
 *   - `'keep'`       → keep outgoing teacher active (ready for a new school/class)
 *   - `'deactivate'` → pause outgoing teacher's login and clear their school deployments
 *   - `'remove'`     → cleanly wipe outgoing teacher's login & profile with zero system breakage
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();
    if (authErr || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const admin = createAdminClient();
    const { data: caller } = await admin
      .from('portal_users')
      .select('id, role, is_active, is_deleted')
      .eq('id', user.id)
      .maybeSingle();

    if (!caller || caller.role !== 'admin' || caller.is_deleted || caller.is_active === false) {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const outgoingTeacherId = String(body.outgoingTeacherId ?? '').trim();
    const scopedSchoolId = typeof body.schoolId === 'string' && body.schoolId.trim() ? body.schoolId.trim() : null;
    const mode = String(body.mode ?? 'existing') as SwapMode;
    const outgoingAction = String(body.outgoingAction ?? 'keep') as OutgoingAction;

    if (!outgoingTeacherId) {
      return NextResponse.json({ error: 'Select the teacher to swap or remove.' }, { status: 400 });
    }
    if (outgoingTeacherId === caller.id) {
      return NextResponse.json({ error: 'You cannot swap or remove your own admin account.' }, { status: 400 });
    }
    if (!['existing', 'exchange', 'new', 'unassign'].includes(mode)) {
      return NextResponse.json({ error: 'Invalid swap mode.' }, { status: 400 });
    }
    if (!['keep', 'deactivate', 'remove'].includes(outgoingAction)) {
      return NextResponse.json({ error: 'Invalid outgoing teacher action.' }, { status: 400 });
    }

    const { data: outgoing, error: outErr } = await admin
      .from('portal_users')
      .select('id, full_name, email, role, school_id, school_name, is_active, is_deleted')
      .eq('id', outgoingTeacherId)
      .maybeSingle();

    if (outErr || !outgoing) {
      return NextResponse.json({ error: 'Teacher account not found.' }, { status: 404 });
    }
    if (outgoing.role !== 'teacher') {
      return NextResponse.json({ error: 'Only teacher accounts can be swapped here.' }, { status: 400 });
    }

    // Gather outgoing teacher's classes & school deployments (optionally scoped to a single school)
    let classesQuery = admin.from('classes').select('id, name, school_id').eq('teacher_id', outgoingTeacherId);
    if (scopedSchoolId) classesQuery = classesQuery.eq('school_id', scopedSchoolId);

    const [{ data: ownedClassesRaw }, { data: outgoingDeploymentsRaw }] = await Promise.all([
      classesQuery,
      admin.from('teacher_schools').select('id, school_id').eq('teacher_id', outgoingTeacherId),
    ]);

    const ownedClasses = (ownedClassesRaw ?? []) as Array<{ id: string; name: string; school_id: string | null }>;
    if (mode === 'unassign' && ownedClasses.length) return NextResponse.json({ error: 'Every class needs a main teacher. Choose who takes these classes.' }, { status: 400 });
    const outgoingDeployments = (outgoingDeploymentsRaw ?? []) as Array<{ id: string; school_id: string }>;
    const allSchoolIds = scopedSchoolId
      ? [scopedSchoolId]
      : Array.from(
          new Set(
            [
              ...outgoingDeployments.map((d) => d.school_id),
              ...ownedClasses.map((c) => c.school_id),
              outgoing.school_id,
            ].filter((sid): sid is string => Boolean(sid)),
          ),
        );
    const primarySchoolId = allSchoolIds[0] ?? null;

    let replacementId: string | null = null;
    let replacementName: string | null = null;
    let newCredentials: { name: string; email: string; tempPassword: string; phone?: string } | null = null;

    // ── Mutual 2-Way Exchange (A ↔ B) ────────────────────────────────────────
    if (mode === 'exchange') {
      const targetId = String(body.replacementTeacherId ?? '').trim();
      if (!targetId || targetId === outgoingTeacherId) {
        return NextResponse.json(
          { error: 'Choose a different teacher to exchange schools and classes with.' },
          { status: 400 },
        );
      }
      const { data: target } = await admin
        .from('portal_users')
        .select('id, full_name, email, role, school_id, is_deleted')
        .eq('id', targetId)
        .maybeSingle();

      if (!target || target.role !== 'teacher' || target.is_deleted) {
        return NextResponse.json({ error: 'Selected teacher for exchange is not available.' }, { status: 404 });
      }

      const [{ data: targetClassesRaw }, { data: targetDeploymentsRaw }] = await Promise.all([
        admin.from('classes').select('id, name, school_id').eq('teacher_id', target.id),
        admin.from('teacher_schools').select('id, school_id').eq('teacher_id', target.id),
      ]);

      const targetClasses = (targetClassesRaw ?? []) as Array<{ id: string; name: string; school_id: string | null }>;
      const targetDeployments = (targetDeploymentsRaw ?? []) as Array<{ id: string; school_id: string }>;
      const targetClassIds = targetClasses.map((c) => c.id);
      const targetSchoolIds = Array.from(
        new Set(
          [
            ...targetDeployments.map((d) => d.school_id),
            ...targetClasses.map((c) => c.school_id),
            target.school_id,
          ].filter((sid): sid is string => Boolean(sid)),
        ),
      );

      const nowIsoEx = new Date().toISOString();
      const outgoingClassIds = ownedClasses.map((c) => c.id);

      // Perform both handovers using the pre-captured class & school sets so they never collide
      await handoverTeacherWork(admin, {
        outgoingTeacherId,
        replacementTeacherId: target.id,
        classIds: outgoingClassIds,
        schoolIds: allSchoolIds,
        scopedSchoolId,
        nowIso: nowIsoEx,
      });
      await handoverTeacherWork(admin, {
        outgoingTeacherId: target.id,
        replacementTeacherId: outgoingTeacherId,
        classIds: targetClassIds,
        schoolIds: targetSchoolIds,
        scopedSchoolId: null,
        nowIso: nowIsoEx,
      });

      // The old schools come off last: a school cannot be left while a class there still has this teacher.
      if (!scopedSchoolId) {
        const leave = (teacherId: string, had: Array<{ id: string; school_id: string }>, now: string[]) => had.filter((d) => !now.includes(d.school_id)).map((d) => requireSupabaseWrite(admin.from('teacher_schools').delete().eq('id', d.id).eq('teacher_id', teacherId), 'Take the old schools off'));
        await Promise.all([...leave(outgoingTeacherId, outgoingDeployments, targetSchoolIds), ...leave(target.id, targetDeployments, allSchoolIds)]);
      }

      const targetName = target.full_name || target.email || 'Teacher';
      const totalMoved = outgoingClassIds.length + targetClassIds.length;
      const totalSchools = new Set([...allSchoolIds, ...targetSchoolIds]).size;

      await logAudit(admin as any, {
        action: 'teacher_exchange',
        actorId: caller.id,
        resourceType: 'portal_user',
        resourceId: outgoingTeacherId,
        tableName: 'portal_users',
        oldValue: `${outgoing.full_name ?? outgoing.email}`,
        newValue: `Exchanged classes & schools with ${targetName} (${outgoingClassIds.length} ↔ ${targetClassIds.length} classes)`,
        newValues: {
          summary: `2-way exchange between ${outgoing.full_name ?? outgoing.email} (${outgoingClassIds.length} classes) and ${targetName} (${targetClassIds.length} classes)`,
          outgoing_teacher_id: outgoingTeacherId,
          replacement_teacher_id: target.id,
          mode: 'exchange',
          classes_moved: totalMoved,
          schools_synced: totalSchools,
        },
        request: req,
      });

      return NextResponse.json({
        success: true,
        exchanged: true,
        classesMoved: totalMoved,
        schoolsSynced: totalSchools,
        replacementId: target.id,
        replacementName: targetName,
        outgoingAction: 'keep',
        credentials: null,
      });
    }

    // ── Step 1: Resolve or create the replacement teacher ────────────────────
    if (mode === 'existing') {
      const targetId = String(body.replacementTeacherId ?? '').trim();
      if (!targetId || targetId === outgoingTeacherId) {
        return NextResponse.json(
          { error: 'Choose a different teacher to take over these classes.' },
          { status: 400 },
        );
      }
      const { data: target } = await admin
        .from('portal_users')
        .select('id, full_name, email, role, school_id, is_deleted')
        .eq('id', targetId)
        .maybeSingle();

      if (!target || target.role !== 'teacher' || target.is_deleted) {
        return NextResponse.json({ error: 'Selected replacement teacher is not available.' }, { status: 404 });
      }
      replacementId = target.id;
      replacementName = target.full_name || target.email || 'Replacement teacher';
    } else if (mode === 'new') {
      const nt = (body.newTeacher ?? {}) as Record<string, unknown>;
      const fullName = String(nt.full_name ?? '').trim();
      const email = String(nt.email ?? '').trim().toLowerCase();
      const phone = String(nt.phone ?? '').trim() || null;
      const password = String(nt.password ?? '').trim() || generateTempPassword();

      if (!fullName || !email || !email.includes('@')) {
        return NextResponse.json(
          { error: 'Enter a valid full name and email address for the new teacher.' },
          { status: 400 },
        );
      }
      if (password.length < 6) {
        return NextResponse.json(
          { error: 'Temporary password must be at least 6 characters.' },
          { status: 400 },
        );
      }

      // Create auth user with their own fresh login credentials
      const { data: authCreated, error: createAuthErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          role: 'teacher',
        },
      });
      if (createAuthErr || !authCreated?.user?.id) {
        return NextResponse.json(
          { error: createAuthErr?.message || 'Could not create the new teacher login.' },
          { status: 400 },
        );
      }

      const createdId = authCreated.user.id;
      let primarySchoolName: string | null = outgoing.school_name ?? null;
      if (primarySchoolId && !primarySchoolName) {
        const { data: sch } = await admin
          .from('schools')
          .select('name')
          .eq('id', primarySchoolId)
          .maybeSingle();
        primarySchoolName = sch?.name ?? null;
      }

      const { error: upsertErr } = await admin.from('portal_users').upsert(
        {
          id: createdId,
          email,
          full_name: fullName,
          phone,
          role: 'teacher',
          school_id: primarySchoolId,
          school_name: primarySchoolName,
          is_active: true,
          is_deleted: false,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' },
      );

      if (upsertErr) {
        // Roll back auth user so no orphan login is left behind
        await admin.auth.admin.deleteUser(createdId).catch(() => {});
        return NextResponse.json({ error: upsertErr.message }, { status: 500 });
      }

      replacementId = createdId;
      replacementName = fullName;
      newCredentials = { name: fullName, email, tempPassword: password, ...(phone ? { phone } : {}) };
    }

    const nowIso = new Date().toISOString();
    const classIds = ownedClasses.map((c) => c.id);

    // ── Step 2: Hand over schools, classes, learners, and teaching artifacts ──
    if (replacementId) {
      await handoverTeacherWork(admin, {
        outgoingTeacherId,
        replacementTeacherId: replacementId,
        classIds,
        schoolIds: allSchoolIds,
        scopedSchoolId,
        nowIso,
      });
    } else if (mode === 'unassign') {
      await unassignTeacherClasses(admin, classIds, nowIso);
    }

    // ── Step 3: Handle outgoing teacher account ──────────────────────────────
    if (scopedSchoolId && outgoingAction === 'keep') {
      // School-scoped swap: detach outgoing teacher from this school only, keeping their other schools
      await admin
        .from('teacher_schools')
        .delete()
        .eq('teacher_id', outgoingTeacherId)
        .eq('school_id', scopedSchoolId);
    } else if (outgoingAction === 'deactivate') {
      await admin.from('teacher_schools').delete().eq('teacher_id', outgoingTeacherId);
      await requireSupabaseWrite(
        admin
          .from('portal_users')
          .update({ is_active: false, updated_at: nowIso })
          .eq('id', outgoingTeacherId),
        'Deactivate outgoing teacher',
      );
    } else if (outgoingAction === 'remove') {
      await prepareRoleSpecificWipe(admin as any, {
        id: outgoingTeacherId,
        role: outgoing.role,
        email: outgoing.email,
      });
      const wipeResult = await wipePortalUserCascade(admin as any, outgoingTeacherId);
      if (!wipeResult.ok) {
        return NextResponse.json({ error: wipeResult.error }, { status: 500 });
      }
      if (outgoing.email) {
        await pruneRegistrationArchiveByEmails(admin as any, [outgoing.email]);
      }
    }

    await logAudit(admin as any, {
      action: outgoingAction === 'remove' ? 'swap_and_remove_teacher' : 'swap_teacher',
      actorId: caller.id,
      resourceType: 'portal_user',
      resourceId: outgoingTeacherId,
      tableName: 'portal_users',
      oldValue: `${outgoing.full_name ?? outgoing.email ?? outgoingTeacherId}`,
      newValue: replacementName
        ? `Handed ${classIds.length} class(es) & ${allSchoolIds.length} school(s) to ${replacementName} (${outgoingAction})`
        : `Detached ${classIds.length} class(es) (${outgoingAction})`,
      newValues: {
        summary: replacementName
          ? `Handed ${classIds.length} class(es) & ${allSchoolIds.length} school(s) from ${outgoing.full_name ?? outgoing.email} to ${replacementName} (${outgoingAction})`
          : `Detached ${classIds.length} class(es) from ${outgoing.full_name ?? outgoing.email} (${outgoingAction})`,
        outgoing_teacher_id: outgoingTeacherId,
        replacement_teacher_id: replacementId,
        mode,
        outgoing_action: outgoingAction,
        classes_moved: classIds.length,
        schools_synced: allSchoolIds.length,
      },
      request: req,
    });

    return NextResponse.json({
      success: true,
      classesMoved: classIds.length,
      schoolsSynced: allSchoolIds.length,
      replacementId,
      replacementName,
      outgoingAction,
      credentials: newCredentials,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Teacher swap failed. Please try again.' },
      { status: 500 },
    );
  }
}
