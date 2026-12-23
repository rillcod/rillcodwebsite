/**
 * POST /api/admin/backfill-onboarding
 *
 * One-shot repair for students onboarded BEFORE the shared school-resolver +
 * auto-enrolment were introduced. Admin only. Idempotent — safe to run twice.
 *
 * It fixes three historical gaps:
 *   1. Duplicate "online" schools — repoints students & portal_users from any
 *      extra online-school rows onto a single canonical one.
 *   2. School-less students — attaches approved/paid students with no school to the
 *      canonical online school.
 *   3. Missing learning path — enrols approved/paid students who have no enrollment
 *      into a flagship programme so their dashboard isn't empty.
 *   4. Reconciles summer school payments against student status ('paid' vs 'partially_paid').
 *
 * Body: { dryRun?: boolean } — when true, reports what WOULD change without writing.
 */
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { resolveOnlineSchool, ONLINE_SCHOOL_NAME } from '@/lib/schools/resolve-online-school';
import { ensureDefaultEnrollment } from '@/lib/enrollments/ensure-default-enrollment';
import { ensureSummerClassWithTutor } from '@/lib/summer-school/onboard';
import { syncExplicitParentStudentLink } from '@/lib/parents/links';
import { findOrCreateParentPortal } from '@/lib/parents/provision';
import { getSummerTotalTuition, getSummerBalanceDue } from '@/lib/summer-school/pricing';
import { Database } from '@/types/supabase';
import { logAudit } from '@/lib/audit/log';
import { requireSupabaseWrite } from '@/lib/supabase/require-result';

function adminClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
}

export async function POST(req: NextRequest) {
  try {
    // ── Admin gate ──
    const supabase = await createServerClient();
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const admin = adminClient();
    const { data: caller } = await admin
      .from('portal_users')
      .select('role')
      .eq('id', user.id)
      .single();
    if (caller?.role !== 'admin') {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }

    const backfillBodySchema = z.object({
      dryRun: z.boolean().optional(),
    });

    let json: unknown;
    try {
      json = await req.json();
    } catch {
      json = {};
    }

    const parsed = backfillBodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid parameters' }, { status: 400 });
    }
    const { dryRun = false } = parsed.data;

    const report = {
      dryRun,
      canonicalSchool: null as null | { id: string; name: string },
      duplicateSchoolsMerged: [] as Array<{ id: string; name: string; studentsMoved: number; usersMoved: number }>,
      schoollessStudentsFixed: 0,
      studentsEnrolled: 0,
      enrollmentsSkipped: 0,
      summerClassesAssigned: 0,
      parentLinksCreated: 0,
      parentAccountsCreated: 0,
      legacyCollisionsSkipped: 0,
      reconciledPayments: 0,
      statusUpdatedPaid: 0,
      statusUpdatedPartiallyPaid: 0,
      errors: [] as string[],
    };

    const recordWrite = async (operation: PromiseLike<{ error?: { message: string; code?: string | null } | null }>, label: string) => {
      try {
        await requireSupabaseWrite(operation, label);
        return true;
      } catch (error) {
        report.errors.push(error instanceof Error ? error.message : `${label}: write failed`);
        return false;
      }
    };

    // ── 1. Canonical online school ──
    const canonical = await resolveOnlineSchool(admin);
    report.canonicalSchool = canonical;

    // ── 2. Merge any other "online" schools into the canonical one ──
    const { data: onlineSchools } = await admin
      .from('schools')
      .select('id, name')
      .ilike('name', '%online%');

    for (const dup of (onlineSchools ?? []) as Array<{ id: string; name: string }>) {
      if (dup.id === canonical.id) continue;

      const { count: studentCount } = await admin
        .from('students')
        .select('id', { count: 'exact', head: true })
        .eq('school_id', dup.id);
      const { count: userCount } = await admin
        .from('portal_users')
        .select('id', { count: 'exact', head: true })
        .eq('school_id', dup.id);

      if (!dryRun) {
        const studentsMoved = await recordWrite(
          admin.from('students')
            .update({ school_id: canonical.id, school_name: canonical.name })
            .eq('school_id', dup.id),
          `move students from duplicate school ${dup.name}`,
        );
        const usersMoved = studentsMoved && await recordWrite(
          admin.from('portal_users')
            .update({ school_id: canonical.id, school_name: canonical.name })
            .eq('school_id', dup.id),
          `move portal users from duplicate school ${dup.name}`,
        );
        if (!studentsMoved || !usersMoved) continue;
      }

      report.duplicateSchoolsMerged.push({
        id: dup.id,
        name: dup.name,
        studentsMoved: studentCount ?? 0,
        usersMoved: userCount ?? 0,
      });
    }

    // ── 3. Approved students with no school → canonical online school ──
    const { data: schoolless } = await allRows(admin
      .from('students')
      .select('id, user_id')
      .in('status', ['approved', 'paid', 'partially_paid'])
      .is('school_id', null));

    for (const s of (schoolless ?? []) as Array<{ id: string; user_id: string | null }>) {
      if (!dryRun) {
        const studentFixed = await recordWrite(
          admin.from('students')
            .update({ school_id: canonical.id, school_name: canonical.name })
            .eq('id', s.id),
          `attach student ${s.id} to the canonical online school`,
        );
        if (!studentFixed) continue;
        if (s.user_id) {
          const portalFixed = await recordWrite(
            admin.from('portal_users')
              .update({ school_id: canonical.id, school_name: canonical.name })
              .eq('id', s.user_id),
            `attach portal account ${s.user_id} to the canonical online school`,
          );
          if (!portalFixed) continue;
        }
      }
      report.schoollessStudentsFixed++;
    }

    // ── 4. Approved students with a portal account but no enrollment → enrol ──
    const { data: approved } = await allRows(admin
      .from('students')
      .select('user_id, grade_level, current_class, enrollment_type')
      .in('status', ['approved', 'paid', 'partially_paid'])
      .not('user_id', 'is', null));

    for (const s of (approved ?? []) as Array<{
      user_id: string; grade_level: string | null; current_class: string | null; enrollment_type: string | null;
    }>) {
      if (dryRun) {
        const { data: hasEnr } = await admin
          .from('enrollments')
          .select('id')
          .eq('user_id', s.user_id)
          .limit(1)
          .maybeSingle();
        if (hasEnr) report.enrollmentsSkipped++; else report.studentsEnrolled++;
        continue;
      }
      const result = await ensureDefaultEnrollment(admin, s.user_id, {
        grade: s.grade_level || s.current_class,
        enrollmentType: s.enrollment_type,
      });
      if (result.enrolled) report.studentsEnrolled++;
      else report.enrollmentsSkipped++;
    }

    // ── 5. Summer students: backfill class assignment + parent account/link + payment reconciliation ──
    const { data: summerStudents } = await allRows(admin
      .from('students')
      .select('id, user_id, full_name, parent_email, parent_name, student_email, school_id, school_name, grade, status')
      .eq('enrollment_type', 'special')
      .in('status', ['approved', 'paid', 'partially_paid'])
      .or('is_deleted.is.null,is_deleted.eq.false'));

    // Cache class id per school so we don't re-create/query repeatedly.
    const classBySchool = new Map<string, string | null>();

    for (const s of (summerStudents ?? []) as Array<{
      id: string; user_id: string | null; full_name: string | null; parent_email: string | null;
      parent_name: string | null; student_email: string | null; school_id: string | null;
      school_name: string | null; grade: string | null; status: string | null;
    }>) {
      const schoolId = s.school_id || canonical.id;
      const schoolName = s.school_name || canonical.name;

      // 5a. Class assignment (only when missing).
      let hasClass = false;
      if (s.user_id) {
        const { data: pu } = await admin
          .from('portal_users')
          .select('class_id')
          .eq('id', s.user_id)
          .maybeSingle();
        if (pu?.class_id) {
          hasClass = true;
        }
      }

      if (!hasClass) {
        if (dryRun) {
          report.summerClassesAssigned++;
        } else {
          let classId = classBySchool.get(schoolId);
          if (classId === undefined) {
            classId = await ensureSummerClassWithTutor(admin, schoolId, schoolName);
            classBySchool.set(schoolId, classId);
          }
          if (classId) {
            // Note: class_id is not a column on the students table (only on portal_users)
            const placed = !s.user_id || await recordWrite(
              admin.from('portal_users').update({ class_id: classId }).eq('id', s.user_id),
              `place summer learner ${s.user_id} in class ${classId}`,
            );
            if (placed) report.summerClassesAssigned++;
          }
        }
      }

      // 5b. Parent account + link. Only when a parent email exists AND it isn't the
      // student's own login (legacy single-account students share the email — those
      // need a full re-onboard, so we skip and count them instead of risking a split).
      const parentEmail = (s.parent_email || '').trim().toLowerCase();
      const studentLogin = (s.student_email || '').trim().toLowerCase();
      if (parentEmail && parentEmail !== studentLogin) {
        const { data: existingParent } = await admin
          .from('portal_users')
          .select('id, role')
          .eq('email', parentEmail)
          .maybeSingle();

        // If the email already belongs to a non-parent (e.g. a student) account, skip.
        if (existingParent && existingParent.role !== 'parent') {
          report.legacyCollisionsSkipped++;
          continue;
        }

        if (dryRun) {
          if (!existingParent) report.parentAccountsCreated++;
          report.parentLinksCreated++;
        } else {
          let parentId: string | null = existingParent?.id ?? null;
          if (!parentId) {
            // Create a parent portal account (no email sent here — admin uses
            // Resend Credentials to deliver a fresh password to both parties).
            const provisioned = await findOrCreateParentPortal(admin as any, {
              email: parentEmail,
              fullName: s.parent_name || 'Parent/Guardian',
              schoolId: schoolId || null,
              schoolName: schoolName || null,
              passwordPolicy: 'set',
              archiveCredentials: false,
              batchLabel: 'Backfill Onboarding Parent',
            });
            if (provisioned.ok && provisioned.parentId) {
              parentId = provisioned.parentId;
              if (!schoolId) {
                // Structure seal: inactive shell only — never activate without school.
                await recordWrite(admin.from('portal_users').update({
                  is_active: false,
                  school_id: null,
                  school_name: null,
                  updated_at: new Date().toISOString(),
                }).eq('id', parentId), `keep unplaced parent ${parentId} inactive`);
              }
              if (provisioned.created) report.parentAccountsCreated++;
            }
          }

          if (parentId) {
            try {
              await syncExplicitParentStudentLink(admin, parentId, s.id);
              report.parentLinksCreated++;
            } catch (linkErr) {
              console.error('[backfill] parent link failed:', linkErr);
            }
          }
        }
      }

      // 5c. Automated Financial Record & Reconciliation Backfill
      if (parentEmail && s.full_name) {
        // Resolve prospective student row
        const { data: prospect } = await admin
          .from('prospective_students')
          .select('id, preferred_schedule')
          .eq('parent_email', parentEmail)
          .eq('full_name', s.full_name)
          .eq('is_deleted', false)
          .ilike('course_interest', '%Summer School%')
          .maybeSingle();

        if (prospect) {
          // Get total completed payments
          const { data: txs } = await admin
            .from('payment_transactions')
            .select('amount, payment_gateway_response')
            .in('payment_status', ['completed', 'success', 'paid']);

          let amountPaid = 0;
          if (txs) {
            for (const tx of txs) {
              const gw = (tx.payment_gateway_response ?? {}) as any;
              if (gw.prospect_id === prospect.id) {
                amountPaid += Number(tx.amount) || 0;
              }
            }
          }

          // Resolve total tuition and balance due
          const preferredMode = prospect.preferred_schedule || 'Online';
          const totalTuition = getSummerTotalTuition(preferredMode);
          const balanceDue = getSummerBalanceDue(preferredMode, amountPaid);

          report.reconciledPayments++;

          let newStatus = s.status;
          if (balanceDue <= 0 && amountPaid > 0) {
            newStatus = 'paid';
          } else if (amountPaid > 0 && balanceDue > 0) {
            newStatus = 'partially_paid';
          }

          if (newStatus !== s.status) {
            if (newStatus === 'paid') report.statusUpdatedPaid++;
            if (newStatus === 'partially_paid') report.statusUpdatedPartiallyPaid++;

            // The student row is deliberately not written.
            //
            // 'paid' and 'partially_paid' are PROSPECT statuses. They live on
            // prospective_students, which is unconstrained and holds nine of
            // them today. students.status is an approval state and permits only
            // pending, approved and rejected — two different meanings that
            // collided on one column name.
            //
            // Writing here raised students_status_check and, because Postgres
            // rejects the whole statement, the reconciliation this loop exists
            // to perform was abandoned at the first summer student with a
            // payment. The counts above are still reported, because knowing how
            // many reconciled is the useful part; the payment state itself is
            // already held by payment_transactions, which is where amountPaid
            // and balanceDue were just read from.
            // Only the two states this loop actually computes. newStatus starts
            // as whatever the student row held, so writing it unguarded would
            // echo an unrelated value back onto the prospect.
            const paymentState =
              newStatus === 'paid' || newStatus === 'partially_paid' ? newStatus : null;

            if (!dryRun && prospect?.id && paymentState) {
              await recordWrite(
                admin.from('prospective_students')
                  .update({ status: paymentState, updated_at: new Date().toISOString() })
                  .eq('id', prospect.id),
                `reconcile summer payment status for prospect ${prospect.id}`,
              );
            }
          }
        }
      }
    }

    if (!dryRun) {
      await logAudit(admin as any, {
        action: report.errors.length ? 'backfill_onboarding_structure_partial' : 'backfill_onboarding_structure',
        actorId: user.id,
        resourceType: 'onboarding_reconciliation',
        resourceId: canonical.id,
        newValue: `Repaired onboarding structure for ${report.schoollessStudentsFixed + report.studentsEnrolled} learner record(s)`,
        newValues: {
          canonical_school_id: canonical.id,
          duplicate_schools_merged: report.duplicateSchoolsMerged.length,
          schoolless_students_fixed: report.schoollessStudentsFixed,
          students_enrolled: report.studentsEnrolled,
          summer_classes_assigned: report.summerClassesAssigned,
          parent_links_created: report.parentLinksCreated,
          parent_accounts_created: report.parentAccountsCreated,
          legacy_collisions_skipped: report.legacyCollisionsSkipped,
          reconciled_payments: report.reconciledPayments,
          errors: report.errors,
        },
      });
    }

    return NextResponse.json({
      success: report.errors.length === 0,
      partial: report.errors.length > 0,
      message: dryRun
        ? 'Dry run complete — no changes were written.'
        : 'Backfill complete.',
      canonicalSchoolName: ONLINE_SCHOOL_NAME,
      report,
    });
  } catch (err) {
    console.error('[backfill-onboarding]', err);
    const msg = err instanceof Error ? err.message : 'Internal error';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
