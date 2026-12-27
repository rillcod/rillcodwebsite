import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/types/supabase';
import {
  isParentLinkConflict,
  syncExplicitParentStudentLink,
  unlinkExplicitParentStudentLink,
  detachAllChildren,
} from '@/lib/parents/links';
import { findOrCreateParentPortal } from '@/lib/parents/provision';
import { syncParentContactAcrossStores } from '@/lib/sync/student-parent-identity';
import { isInAppEmail } from '@/lib/email/in-app-email';
import { generateTempPassword } from '@/lib/utils/password';

type PortalUserUpdate = Database['public']['Tables']['portal_users']['Update'];

// ── Auth guard helper ────────────────────────────────────────────────────────
// Uses the RLS client only to verify identity; all data ops use admin client.
async function requireStaff(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Unauthorized', status: 401 };

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from('portal_users')
    .select('id, role, school_name, school_id')
    .eq('id', user.id)
    .single();

  if (!profile || !['admin', 'teacher'].includes(profile.role)) {
    return { error: 'Forbidden: admin or teacher only', status: 403 };
  }
  return { profile };
}

// ─────────────────────────────────────────────────────────────────────────────
// POST — Create parent account + link to students
// Body: { email, full_name, phone, student_ids[], relationship?, password }
// ─────────────────────────────────────────────────────────────────────────────
export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const guard = await requireStaff(supabase);
    if ('error' in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

    const { email, full_name, phone, student_id, student_ids, relationship = 'Guardian', password } = await req.json();

    const studentIdList: string[] = Array.isArray(student_ids) && student_ids.length > 0
      ? student_ids
      : student_id ? [student_id] : [];

    if (!email || !full_name || studentIdList.length === 0) {
      return NextResponse.json({ error: 'email, full_name, and at least one student are required' }, { status: 400 });
    }
    const {
      isValidParentPhone,
      isValidParentName,
      isValidParentRelationship,
      PARENT_PHONE_REQUIRED_MSG,
      PARENT_NAME_REQUIRED_MSG,
      PARENT_RELATIONSHIP_REQUIRED_MSG,
    } = await import('@/lib/parents/contact');
    if (!isValidParentName(full_name)) {
      return NextResponse.json({ error: PARENT_NAME_REQUIRED_MSG }, { status: 400 });
    }
    if (!isValidParentPhone(phone)) {
      return NextResponse.json({ error: PARENT_PHONE_REQUIRED_MSG }, { status: 400 });
    }
    if (!isValidParentRelationship(relationship)) {
      return NextResponse.json({ error: PARENT_RELATIONSHIP_REQUIRED_MSG }, { status: 400 });
    }
    if (!password || password.length < 8) {
      return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 });
    }

    const admin = createAdminClient();
    const cleanEmail = email.trim().toLowerCase();
    const actorId = guard.profile.id;

    // Resolve school from the linked students — parents must belong to a school.
    const { data: studentRows } = await admin
      .from('portal_users')
      .select('id, school_id, school_name')
      .in('id', studentIdList);
    const schoolFromChild = (studentRows ?? []).find((s) => !!s.school_id);
    if (!schoolFromChild?.school_id) {
      return NextResponse.json({
        error: 'Selected student(s) have no school. Assign them to a school/class before creating the parent account.',
      }, { status: 400 });
    }
    const parentSchoolId = schoolFromChild.school_id;
    const parentSchoolName = schoolFromChild.school_name ?? null;

    const provisioned = await findOrCreateParentPortal(admin as any, {
      email: cleanEmail,
      fullName: full_name,
      phone: phone ?? null,
      schoolId: parentSchoolId,
      schoolName: parentSchoolName,
      passwordPolicy: 'set',
      password,
      preserveExistingProfile: false,
      archiveCredentials: false,
      batchLabel: 'Staff Parent Account',
    });
    if (!provisioned.ok || !provisioned.parentId) {
      return NextResponse.json(
        { error: provisioned.error || 'Could not create parent account' },
        { status: provisioned.status || 500 },
      );
    }
    const authUserId = provisioned.parentId;
    const isExisting = !provisioned.created;

    // Link ALL selected students to this parent
    let linkedCount = 0;
    for (const sid of studentIdList) {
      const { data: ps } = await admin
        .from('portal_users')
        .select('full_name, school_id, school_name, section_class, grade, email')
        .eq('id', sid)
        .single();

      if (ps) {
        const { data: linkedStudent, error: linkErr } = await admin.from('students').upsert({
          user_id: sid,
          name: ps.full_name,
          full_name: ps.full_name,
          student_email: ps.email,
          school_id: ps.school_id,
          school_name: ps.school_name,
          current_class: ps.section_class,
          grade: (ps as any).grade ?? null,
          grade_level: (ps as any).grade ?? null,
          parent_email: cleanEmail,
          parent_name: full_name,
          parent_phone: phone ?? null,
          parent_relationship: relationship,
          enrollment_type: 'school',
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id' }).select('id').single();
        if (linkErr) console.error(`[parents/manage POST] Failed to upsert student ${sid}:`, linkErr);
        if (linkedStudent?.id) {
          await syncExplicitParentStudentLink(admin as any, authUserId, linkedStudent.id, {
            actorId,
            source: 'parents.manage.POST',
          });
          linkedCount += 1;
        }
      } else {
        // Fallback: student already in students table but not portal_users
        const { data: linkedStudent } = await admin.from('students').update({
          parent_email: cleanEmail,
          parent_name: full_name,
          parent_phone: phone ?? null,
          parent_relationship: relationship,
          updated_at: new Date().toISOString(),
        }).eq('user_id', sid).select('id').maybeSingle();
        if (linkedStudent?.id) {
          await syncExplicitParentStudentLink(admin as any, authUserId, linkedStudent.id, {
            actorId,
            source: 'parents.manage.POST',
          });
          linkedCount += 1;
        }
      }
    }

    return NextResponse.json({ success: true, auth_user_id: authUserId, existing: isExisting, email: cleanEmail, linked_count: linkedCount });
  } catch (err: any) {
    console.error('POST /api/parents/manage error:', err);
    return NextResponse.json(
      { error: err.message, ...(isParentLinkConflict(err) ? { code: err.code } : {}) },
      { status: isParentLinkConflict(err) ? 409 : 500 },
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// PATCH — Update parent info or re-link to a student
// Body: { parent_id, email?, full_name?, phone?, student_id?, relationship?, is_active?, reset_password? }
// ─────────────────────────────────────────────────────────────────────────────
export async function PATCH(req: Request) {
  try {
    const supabase = await createClient();
    const guard = await requireStaff(supabase);
    if ('error' in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

    const { parent_id, email, full_name, phone, student_id, relationship, is_active, reset_password } = await req.json();
    if (!parent_id) return NextResponse.json({ error: 'parent_id is required' }, { status: 400 });

    const admin = createAdminClient();

    // 1. Fetch current parent details
    const { data: parent, error: fetchErr } = await admin
      .from('portal_users')
      .select('email, full_name, phone, school_id, school_name')
      .eq('id', parent_id)
      .eq('role', 'parent')
      .maybeSingle();

    if (fetchErr || !parent) {
      return NextResponse.json({ error: 'Parent profile not found' }, { status: 404 });
    }

    // Password reset shortcut — issue canonical Rillcod@XXXX and sync Credentials Vault
    if (reset_password) {
      const newPw = generateTempPassword();
      const { error: pwErr } = await admin.auth.admin.updateUserById(parent_id, {
        password: newPw,
        email_confirm: true,
        user_metadata: { must_change_password: false },
      });
      if (pwErr) throw pwErr;
      if (parent.email) {
        const { archivePortalCredential } = await import('@/lib/credentials/archive-registration-result');
        await archivePortalCredential(admin as any, {
          schoolId: parent.school_id ?? null,
          schoolName: parent.school_name ?? null,
          fullName: parent.full_name || 'Parent',
          email: parent.email,
          password: newPw,
          batchLabel: 'Parent Credentials',
          status: 'updated',
        });
      }
      return NextResponse.json({ success: true, new_password: newPw });
    }

    const cleanEmail = email?.trim().toLowerCase();
    const oldEmail = parent.email?.trim().toLowerCase();

    if (phone !== undefined) {
      const { isValidParentPhone, PARENT_PHONE_REQUIRED_MSG } = await import('@/lib/parents/contact');
      if (!isValidParentPhone(phone)) {
        return NextResponse.json({ error: PARENT_PHONE_REQUIRED_MSG }, { status: 400 });
      }
    }
    if (relationship !== undefined && relationship !== null) {
      const { isValidParentRelationship, PARENT_RELATIONSHIP_REQUIRED_MSG } = await import('@/lib/parents/contact');
      if (!isValidParentRelationship(relationship)) {
        return NextResponse.json({ error: PARENT_RELATIONSHIP_REQUIRED_MSG }, { status: 400 });
      }
    }

    // 2. Handle email correction if changed
    if (cleanEmail && cleanEmail !== oldEmail) {
      if (isInAppEmail(cleanEmail)) {
        return NextResponse.json({ error: 'Parents use their own email, such as Gmail. A @rillcod.com login has no inbox.' }, { status: 400 });
      }
      const { data: existingEmailUser } = await admin
        .from('portal_users')
        .select('id')
        .eq('email', cleanEmail)
        .maybeSingle();
      if (existingEmailUser) {
        return NextResponse.json({ error: `The email address ${cleanEmail} is already in use by another user.` }, { status: 409 });
      }

      // Update in Supabase Auth
      const { error: authUpdateErr } = await admin.auth.admin.updateUserById(parent_id, {
        email: cleanEmail,
        email_confirm: true,
      });
      if (authUpdateErr) throw authUpdateErr;

      // Update email in portal_users profile
      const { error: portalUpdateErr } = await admin
        .from('portal_users')
        .update({ email: cleanEmail, updated_at: new Date().toISOString() })
        .eq('id', parent_id);
      if (portalUpdateErr) throw portalUpdateErr;

      // Update in prospective_students table
      if (oldEmail) {
        await admin
          .from('prospective_students')
          .update({ parent_email: cleanEmail, email: cleanEmail, updated_at: new Date().toISOString() })
          .eq('parent_email', oldEmail);
      }
    }

    // 3. Cascade updates (email, full_name, phone) to linked children in students table
    if (oldEmail) {
      const studentUpdates: Database['public']['Tables']['students']['Update'] = {
        updated_at: new Date().toISOString(),
      };
      if (cleanEmail && cleanEmail !== oldEmail) studentUpdates.parent_email = cleanEmail;
      if (full_name !== undefined) studentUpdates.parent_name = full_name;
      if (phone !== undefined) studentUpdates.parent_phone = phone;

      if (Object.keys(studentUpdates).length > 1) {
        await admin
          .from('students')
          .update(studentUpdates)
          .eq('parent_email', oldEmail);
      }
    }

    // 4. Update parent's portal_users record (full_name, phone, is_active)
    const updates: PortalUserUpdate = {
      updated_at: new Date().toISOString(),
    };
    if (full_name !== undefined) updates.full_name = full_name;
    if (phone !== undefined) updates.phone = phone;
    if (is_active !== undefined) {
      if (is_active === true) {
        // Structure seal: activate only with a school (inherit from linked child if missing).
        let schoolId = parent.school_id as string | null;
        let schoolName = parent.school_name as string | null;
        if (!schoolId) {
          const { data: links } = await admin
            .from('parent_student_links')
            .select('student_id')
            .eq('parent_id', parent_id)
            .limit(5);
          for (const link of links ?? []) {
            const { data: st } = await admin
              .from('students')
              .select('school_id, school_name, user_id')
              .eq('id', link.student_id)
              .maybeSingle();
            if (st?.school_id) {
              schoolId = st.school_id;
              schoolName = st.school_name ?? null;
              break;
            }
            if (st?.user_id) {
              const { data: child } = await admin
                .from('portal_users')
                .select('school_id, school_name')
                .eq('id', st.user_id)
                .maybeSingle();
              if (child?.school_id) {
                schoolId = child.school_id;
                schoolName = child.school_name ?? null;
                break;
              }
            }
          }
        }
        if (!schoolId) {
          return NextResponse.json({
            error: 'Cannot activate parent without a school. Link a student who has a school, or assign school first.',
          }, { status: 400 });
        }
        updates.school_id = schoolId;
        if (schoolName) updates.school_name = schoolName;
        updates.is_active = true;
      } else {
        updates.is_active = false;
      }
    }

    const { error: updateErr } = await admin
      .from('portal_users')
      .update(updates)
      .eq('id', parent_id)
      .eq('role', 'parent');
    if (updateErr) throw updateErr;

    await syncParentContactAcrossStores(admin as any, parent_id, {
      full_name: full_name ?? parent.full_name,
      email: cleanEmail ?? parent.email,
      phone: phone ?? parent.phone,
    });

    // 5. Link / re-link to a student
    if (student_id) {
      const { data: ps } = await admin
        .from('portal_users')
        .select('full_name, school_id, school_name, section_class, grade, email')
        .eq('id', student_id)
        .single();

      const { data: linkedStudent, error: linkErr } = await admin
        .from('students')
        .upsert({
          user_id: student_id,
          name: ps?.full_name || 'Student',
          full_name: ps?.full_name || 'Student',
          student_email: ps?.email || undefined,
          school_id: ps?.school_id || undefined,
          school_name: ps?.school_name || undefined,
          current_class: ps?.section_class || undefined,
          grade: (ps as any)?.grade || undefined,
          grade_level: (ps as any)?.grade || undefined,
          parent_email: cleanEmail || oldEmail,
          parent_name: full_name ?? parent.full_name,
          parent_phone: phone ?? parent.phone,
          parent_relationship: relationship ?? 'Guardian',
          enrollment_type: 'school',
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id' })
        .select('id')
        .single();
      if (linkErr) throw linkErr;
      if (linkedStudent?.id) {
        await syncExplicitParentStudentLink(admin as any, parent_id, linkedStudent.id, {
          actorId: guard.profile.id,
          source: 'parents.manage.PATCH',
        });
      }
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('PATCH /api/parents/manage error:', err);
    return NextResponse.json(
      { error: err.message, ...(isParentLinkConflict(err) ? { code: err.code } : {}) },
      { status: isParentLinkConflict(err) ? 409 : 500 },
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// DELETE — Unlink parent from a student; optionally deactivate parent account
// Query: ?student_id=<uuid>&parent_id=<uuid>&deactivate=1
// ─────────────────────────────────────────────────────────────────────────────
export async function DELETE(req: Request) {
  try {
    const supabase = await createClient();
    const guard = await requireStaff(supabase);
    if ('error' in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

    const url = new URL(req.url);
    const student_id = url.searchParams.get('student_id');
    const deactivate = url.searchParams.get('deactivate') === '1';
    const parent_id = url.searchParams.get('parent_id');

    if (!student_id && !parent_id) {
      return NextResponse.json({ error: 'student_id or parent_id is required' }, { status: 400 });
    }

    const admin = createAdminClient();

    if (student_id) {
      const { data: studentRow } = await admin
        .from('students')
        .select('id, user_id')
        .eq('id', student_id)
        .maybeSingle();
      if (!studentRow) return NextResponse.json({ error: 'Student record not found' }, { status: 404 });
      const { data: existingLink } = await admin
        .from('parent_student_links')
        .select('parent_id')
        .eq('student_id', student_id)
        .limit(1)
        .maybeSingle();
      const effectiveParentId = parent_id || existingLink?.parent_id || null;

      if (effectiveParentId) {
        await unlinkExplicitParentStudentLink(admin as any, effectiveParentId, student_id, {
          actorId: guard.profile.id,
          source: 'parents.manage.DELETE',
        });
      }
    }

    if (deactivate && parent_id) {
      // Soft-deactivate: detach remaining children so denorm + junction stay clean,
      // then deactivate the parent account.
      await detachAllChildren(admin as any, parent_id, {
        actorId: guard.profile.id,
        source: 'parents.manage.deactivate',
      });
      const { error } = await admin
        .from('portal_users')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('id', parent_id)
        .eq('role', 'parent');
      if (error) throw error;
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('DELETE /api/parents/manage error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// GET — List parent accounts with linked children + optional picker data
// ─────────────────────────────────────────────────────────────────────────────
export async function GET(req: Request) {
  try {
    const supabase = await createClient();
    const guard = await requireStaff(supabase);
    if ('error' in guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

    const url = new URL(req.url);
    const search = url.searchParams.get('search') ?? '';
    const schoolParam = url.searchParams.get('school') ?? '';
    const classParam = url.searchParams.get('class') ?? '';
    const includePickerData = url.searchParams.get('include_picker_data') === 'true';

    const admin = createAdminClient();

    // Retrieve teacher's assigned schools
    let assignedSchools: string[] = [];
    if (guard.profile.role === 'teacher') {
      const { data: teacherAssignments } = await admin
        .from('teacher_schools')
        .select('schools(name)')
        .eq('teacher_id', guard.profile.id);

      assignedSchools = (teacherAssignments ?? [])
        .map((a: any) => a.schools?.name)
        .filter(Boolean);

      if (guard.profile.school_name && !assignedSchools.includes(guard.profile.school_name)) {
        assignedSchools.push(guard.profile.school_name);
      }
    }

    // Determine effective school scope
    let effectiveSchool = '';
    let allowedSchools: string[] = [];

    if (guard.profile.role === 'teacher') {
      if (schoolParam && assignedSchools.includes(schoolParam)) {
        effectiveSchool = schoolParam;
      } else if (assignedSchools.length > 0) {
        effectiveSchool = assignedSchools[0];
      } else {
        effectiveSchool = guard.profile.school_name ?? '';
      }
      allowedSchools = assignedSchools;
    } else {
      effectiveSchool = schoolParam;
    }

    // Find parents scoped to this school via junction ∪ legacy parent_email
    let allowedParentIds: string[] | null = null;
    let allowedEmails: string[] | null = null;
    if (effectiveSchool) {
      const stuQuery = admin
        .from('students')
        .select('id, parent_email, current_class, grade_level, section')
        .ilike('school_name', effectiveSchool)
        .not('parent_email', 'is', null);

      let scopedStudents: any[] = [];
      if (classParam) {
        const cp = classParam.toLowerCase();
        const { data: allScoped } = await allRows(stuQuery);
        scopedStudents = (allScoped ?? []).filter((s: any) => {
          const fields = [s.current_class, s.grade_level, s.section].map((v: any) => (v ?? '').toLowerCase());
          return fields.some((f: string) => f === cp || f.includes(cp));
        });
      } else {
        const { data } = await allRows(stuQuery);
        scopedStudents = data ?? [];
      }
      allowedEmails = scopedStudents.map((s: any) => s.parent_email).filter(Boolean);

      // Also include parents linked only via parent_student_links (mirror may be empty)
      const schoolStudentIdsQuery = admin
        .from('students')
        .select('id, current_class, grade_level, section')
        .ilike('school_name', effectiveSchool);
      const { data: schoolStudents } = await allRows(schoolStudentIdsQuery);
      let schoolStudentIds = (schoolStudents ?? []).map((s: any) => s.id).filter(Boolean);
      if (classParam) {
        const cp = classParam.toLowerCase();
        schoolStudentIds = (schoolStudents ?? [])
          .filter((s: any) => {
            const fields = [s.current_class, s.grade_level, s.section].map((v: any) => (v ?? '').toLowerCase());
            return fields.some((f: string) => f === cp || f.includes(cp));
          })
          .map((s: any) => s.id);
      }
      if (schoolStudentIds.length > 0) {
        const { data: junctionLinks, error: junctionError } = await fetchRowsByIds<{ parent_id: string | null }>(schoolStudentIds, (batch) =>
          admin.from('parent_student_links').select('parent_id').in('student_id', batch));
        if (junctionError) throw junctionError;
        allowedParentIds = [...new Set(junctionLinks.map((l) => l.parent_id).filter((id): id is string => Boolean(id)))];
      } else {
        allowedParentIds = [];
      }
    }

    // Fetch parents (admin client bypasses RLS on portal_users)
    let parents: any[] = [];
    const noEmailMatches = allowedEmails !== null && allowedEmails.length === 0;
    const noIdMatches = allowedParentIds !== null && allowedParentIds.length === 0;
    if (effectiveSchool && noEmailMatches && noIdMatches) {
      // No parents for this school yet
    } else {
      const byId = new Map<string, any>();

      const applySearch = (q: any) => {
        if (!search) return q;
        const sanitizedSearch = search.replace(/[%_]/g, '\\$&');
        return q.or(`email.ilike.%${sanitizedSearch}%,full_name.ilike.%${sanitizedSearch}%`);
      };

      if (!effectiveSchool) {
        const query = applySearch(
          admin
            .from('portal_users')
            .select('id, email, full_name, phone, is_active, created_at')
            .eq('role', 'parent')
            .neq('is_deleted', true)
            .order('created_at', { ascending: false }),
        );
        const { data: parentsData, error } = await allRows(query);
        if (error) throw error;
        for (const p of parentsData ?? []) byId.set(p.id, p);
      } else {
        if (allowedParentIds && allowedParentIds.length > 0) {
          for (let i = 0; i < allowedParentIds.length; i += 100) {
            const chunk = allowedParentIds.slice(i, i + 100);
            const query = applySearch(
              admin
                .from('portal_users')
                .select('id, email, full_name, phone, is_active, created_at')
                .eq('role', 'parent')
                .neq('is_deleted', true)
                .in('id', chunk),
            );
            const { data, error } = await allRows(query);
            if (error) throw error;
            for (const p of data ?? []) byId.set(p.id, p);
          }
        }
        if (allowedEmails && allowedEmails.length > 0) {
          const uniqueEmails = [...new Set(allowedEmails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
          for (let i = 0; i < uniqueEmails.length; i += 100) {
            const chunk = uniqueEmails.slice(i, i + 100);
            const query = applySearch(
              admin
                .from('portal_users')
                .select('id, email, full_name, phone, is_active, created_at')
                .eq('role', 'parent')
                .neq('is_deleted', true)
                .in('email', chunk),
            );
            const { data, error } = await allRows(query);
            if (error) throw error;
            for (const p of data ?? []) byId.set(p.id, p);
          }
        }
      }

      parents = [...byId.values()]
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    }

    // Fetch linked children for each parent — from BOTH the explicit junction table
    // (parent_student_links, the source of truth the parent's own dashboard reads) and
    // the legacy denormalised students.parent_email. Merging both guarantees a wrongly
    // linked child always shows in staff view so it can be unlinked.
    const emails = parents.map(p => p.email);
    const parentIds = parents.map(p => p.id);
    const studentCols = 'id, full_name, school_name, status, parent_email, user_id, current_class, grade_level, section';

    // Email-based (legacy) children
    const { data: linkedStudents, error: linkedError } = await fetchRowsByIds<any>(emails.filter(Boolean), (batch) => {
      const query = admin.from('students').select(studentCols).in('parent_email', batch);
      return effectiveSchool ? query.ilike('school_name', effectiveSchool) : query;
    });
    if (linkedError) throw linkedError;

    const childrenByEmail: Record<string, any[]> = {};
    for (const s of linkedStudents) {
      if (!s.parent_email) continue;
      (childrenByEmail[s.parent_email] ||= []).push(s);
    }

    // Explicit junction children (keyed by parent id, school-scoped for teachers).
    const childrenByParentId: Record<string, any[]> = {};
    if (parentIds.length > 0) {
      const { data: links, error: linkErr } = await fetchRowsByIds<any>(parentIds, (batch) => admin
        .from('parent_student_links')
        .select(`parent_id, students!parent_student_links_student_id_fkey(${studentCols})`)
        .in('parent_id', batch));
      if (linkErr && (linkErr as any).code !== '42P01') throw linkErr; // ignore missing table only
      for (const l of (links ?? []) as any[]) {
        const stu = Array.isArray(l.students) ? l.students[0] : l.students;
        if (!stu) continue;
        if (effectiveSchool && (stu.school_name ?? '').toLowerCase() !== effectiveSchool.toLowerCase()) continue;
        (childrenByParentId[l.parent_id] ||= []).push(stu);
      }
    }

    const data = parents.map(p => {
      const seen = new Set<string>();
      const children = [...(childrenByParentId[p.id] ?? []), ...(childrenByEmail[p.email] ?? [])]
        .filter((c: any) => c?.id && !seen.has(c.id) && seen.add(c.id));
      return { ...p, children };
    });

    if (!includePickerData) {
      return NextResponse.json({
        success: true,
        data,
        assigned_schools: guard.profile.role === 'teacher' ? allowedSchools : undefined,
      });
    }

    // ── Picker data (students, teachers, classes, schools) ───────────────────
    let portalStudentsQuery = admin
      .from('portal_users')
      .select('id, full_name, school_name, school_id, section_class, grade, classes!portal_users_class_id_fkey(name)')
      .eq('role', 'student')
      .order('full_name');
    if (effectiveSchool) {
      portalStudentsQuery = portalStudentsQuery.ilike('school_name', effectiveSchool);
    }

    let teachersQuery = admin
      .from('portal_users')
      .select('id, full_name, section_class, school_name')
      .eq('role', 'teacher')
      .order('full_name');
    if (effectiveSchool) {
      teachersQuery = teachersQuery.ilike('school_name', effectiveSchool);
    }

    // Classes: scope to teacher's own classes; admin gets all (filters client-side per school)
    let classesQuery = admin
      .from('classes')
      .select('id, name, schools!classes_school_id_fkey(name)')
      .order('name');
    if (guard.profile.role === 'teacher') {
      classesQuery = classesQuery.eq('teacher_id', guard.profile.id) as any;
      if (guard.profile.school_id) {
        classesQuery = classesQuery.eq('school_id', guard.profile.school_id) as any;
      }
    }

    let linkedQuery = admin
      .from('students')
      .select('user_id')
      .not('parent_email', 'is', null)
      .not('user_id', 'is', null);
    if (effectiveSchool) {
      linkedQuery = linkedQuery.ilike('school_name', effectiveSchool);
    }

    const [
      { data: portalStudents },
      { data: allTeachers },
      { data: officialClasses },
      { data: linkedStudentIds },
    ] = await Promise.all([allRows(portalStudentsQuery), allRows(teachersQuery), classesQuery, allRows(linkedQuery)]);

    const linkedSet = new Set(
      (linkedStudentIds ?? []).map((s: any) => s.user_id).filter(Boolean)
    );

    const allStudents = (portalStudents ?? []).map((ps: any) => {
      const classFromFK = (ps.classes as any)?.name ?? null;
      return {
        id: ps.id,
        full_name: ps.full_name,
        school_name: ps.school_name,
        parent_email: linkedSet.has(ps.id) ? 'linked' : null,
        grade_level: ps.grade || null,
        section: null,
        current_class: classFromFK || ps.section_class || null,
      };
    });

    let schoolsList: string[];
    if (guard.profile.role === 'teacher') {
      schoolsList = allowedSchools;
    } else {
      const { data: allSchools } = await admin
        .from('schools').select('name').eq('status', 'approved')
        .or('is_deleted.eq.false,is_deleted.is.null')
        .order('name');
      schoolsList = (allSchools ?? []).map((s: any) => s.name).filter(Boolean);
    }

    return NextResponse.json({
      success: true,
      data,
      students: allStudents,
      teachers: allTeachers ?? [],
      classes: (officialClasses ?? []).map((c: any) => ({
        name: c.name,
        school_name: (c.schools as any)?.name ?? null,
      })),
      assigned_schools: schoolsList,
    });
  } catch (err: any) {
    console.error('GET /api/parents/manage error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
