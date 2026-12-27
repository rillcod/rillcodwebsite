import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getTeacherSchoolIds } from "@/lib/auth-utils";
import { determineRolloutStatus } from "@/lib/curriculum/governance";

export type GovernanceActor = {
  id: string;
  role: string;
  school_id: string | null;
};

export async function requireGovernanceActor(): Promise<GovernanceActor | null> {
  const auth = await createClient();
  const {
    data: { user },
  } = await auth.auth.getUser();
  if (!user) return null;
  const db = createAdminClient();
  const { data } = await db
    .from("portal_users")
    .select("id, role, school_id")
    .eq("id", user.id)
    .maybeSingle();
  if (!data || !["admin", "teacher", "school"].includes(data.role ?? ""))
    return null;
  return data as GovernanceActor;
}

export async function actorSchoolIds(
  actor: GovernanceActor
): Promise<string[]> {
  if (actor.role === "admin") return [];
  if (actor.role === "teacher")
    return getTeacherSchoolIds(actor.id, actor.school_id);
  return actor.school_id ? [actor.school_id] : [];
}

type RolloutSchool = {
  school_id: string;
  school_name: string;
  adoption_id: string | null;
  current_release_id: string | null;
  auto_update: boolean;
  adoption_status: string | null;
  active_plan_count: number;
  rollout_status: "eligible" | "skipped" | "conflict";
  reason: string;
};

export async function previewCurriculumRollout(input: {
  releaseId: string;
  schoolIds?: string[];
}): Promise<{
  release: Record<string, unknown>;
  schools: RolloutSchool[];
  summary: {
    eligible: number;
    skipped: number;
    conflict: number;
    protected_active_plans: number;
  };
}> {
  const db: any = createAdminClient();
  const { data: release, error } = await db
    .from("academic_curriculum_releases")
    .select(
      "id, course_id, release_number, title, status, academic_session, effective_term_number, courses(program_id, title)"
    )
    .eq("id", input.releaseId)
    .maybeSingle();
  if (error || !release)
    throw new Error("Published curriculum release not found.");
  if (release.status !== "published")
    throw new Error("Only published releases can be rolled out.");

  const course = Array.isArray(release.courses)
    ? release.courses[0]
    : release.courses;
  const programId = course?.program_id ?? null;
  const schoolSet = new Set<string>();
  // Every approved school receives the central direction. It does not need a class
  // or a private copy first. A school still waiting for approval gets it once approved.
  const { data: allSchools, error: schoolError } = await db
    .from("schools")
    .select("id, status");
  if (schoolError) throw new Error(schoolError.message);
  const unapproved = new Set<string>();
  for (const school of allSchools ?? []) {
    if (school.status === "approved") schoolSet.add(school.id);
    else unapproved.add(school.id);
  }
  if (programId) {
    const { data: classes } = await db
      .from("classes")
      .select("school_id")
      .eq("program_id", programId)
      .or("status.is.null,status.not.in.(completed,cancelled)");
    for (const row of classes ?? [])
      if (row.school_id) schoolSet.add(row.school_id);
  }
  const { data: existingCurricula } = await db
    .from("course_curricula")
    .select("school_id")
    .eq("course_id", release.course_id)
    .not("school_id", "is", null);
  for (const row of existingCurricula ?? [])
    if (row.school_id) schoolSet.add(row.school_id);
  const { data: existingAdoptions } = await db
    .from("academic_curriculum_adoptions")
    .select("id, school_id, release_id, auto_update, status")
    .eq("course_id", release.course_id)
    .eq("academic_session", release.academic_session)
    .eq("effective_term_number", release.effective_term_number);
  for (const row of existingAdoptions ?? [])
    if (row.school_id && !unapproved.has(row.school_id))
      schoolSet.add(row.school_id);
  // A school that chose to stay on its copy made that choice for the session, not for one term.
  const { data: choices, error: choiceError } = await db
    .from("academic_curriculum_adoptions")
    .select("school_id")
    .eq("course_id", release.course_id)
    .eq("academic_session", release.academic_session)
    .eq("status", "active")
    .eq("auto_update", false);
  if (choiceError) throw new Error(choiceError.message);
  const staying = new Set((choices ?? []).map((row: any) => row.school_id));
  for (const id of input.schoolIds ?? []) schoolSet.add(id);

  const requested = input.schoolIds?.length ? new Set(input.schoolIds) : null;
  const schoolIds = Array.from(schoolSet);
  const [{ data: schools }, { data: activePlans }] = await Promise.all([
    schoolIds.length
      ? db.from("schools").select("id, name").in("id", schoolIds)
      : Promise.resolve({ data: [] }),
    schoolIds.length
      ? db
          .from("lesson_plans")
          .select("id, school_id")
          .eq("course_id", release.course_id)
          .neq("status", "archived")
          .in("school_id", schoolIds)
      : Promise.resolve({ data: [] }),
  ]);
  const planCount = new Map<string, number>();
  for (const plan of activePlans ?? []) {
    if (plan.school_id)
      planCount.set(plan.school_id, (planCount.get(plan.school_id) ?? 0) + 1);
  }
  const adoptionMap = new Map(
    (existingAdoptions ?? []).map((row: any) => [row.school_id, row])
  );
  const nameMap = new Map<string, string>(
    (schools ?? []).map((row: any) => [
      String(row.id),
      String(row.name ?? "Unnamed school"),
    ])
  );

  const rows: RolloutSchool[] = schoolIds
    .map((schoolId) => {
      const adoption: any = adoptionMap.get(schoolId);
      const follows =
        adoption?.auto_update !== false && !staying.has(schoolId);
      const decision = determineRolloutStatus({
        autoUpdate: follows,
        adoptionStatus: adoption?.status ?? null,
        requested: requested ? requested.has(schoolId) : true,
      });
      return {
        school_id: schoolId,
        school_name: nameMap.get(schoolId) ?? "Unnamed school",
        adoption_id: adoption?.id ?? null,
        current_release_id: adoption?.release_id ?? null,
        auto_update: follows,
        adoption_status: adoption?.status ?? null,
        active_plan_count: planCount.get(schoolId) ?? 0,
        rollout_status: decision.status,
        reason: decision.reason,
      };
    })
    .sort((a, b) => a.school_name.localeCompare(b.school_name));

  return {
    release,
    schools: rows,
    summary: {
      eligible: rows.filter((row) => row.rollout_status === "eligible").length,
      skipped: rows.filter((row) => row.rollout_status === "skipped").length,
      conflict: rows.filter((row) => row.rollout_status === "conflict").length,
      protected_active_plans: rows.reduce(
        (sum, row) => sum + row.active_plan_count,
        0
      ),
    },
  };
}

export async function applyCurriculumRollout(input: {
  releaseId: string;
  schoolIds?: string[];
  actorId: string;
}) {
  const db: any = createAdminClient();
  const preview = await previewCurriculumRollout({
    releaseId: input.releaseId,
    schoolIds: input.schoolIds,
  });
  const release = preview.release as {
    id: string;
    course_id: string;
    academic_session: string;
    effective_term_number: number;
  };
  const applied = preview.schools.filter(
    (school) => school.rollout_status === "eligible"
  );
  // One write for all schools: either every school has the new release or none does.
  if (applied.length) {
    const now = new Date().toISOString();
    const { data: adoptions, error } = await db
      .from("academic_curriculum_adoptions")
      .upsert(
        applied.map((school) => ({
          school_id: school.school_id,
          course_id: release.course_id,
          release_id: release.id,
          academic_session: release.academic_session,
          previous_release_id: school.current_release_id,
          effective_term_number: release.effective_term_number,
          status: "active",
          auto_update: true,
          adopted_by: input.actorId,
          adopted_at: now,
          updated_at: now,
        })),
        {
          onConflict:
            "school_id,course_id,academic_session,effective_term_number",
        }
      )
      .select("id, school_id");
    if (error) throw new Error(error.message);
    const adoptionOf = new Map(
      (adoptions ?? []).map((row: any) => [row.school_id, row.id])
    );
    const { error: eventError } = await db
      .from("academic_curriculum_rollout_events")
      .insert(
        applied.map((school) => ({
          release_id: release.id,
          school_id: school.school_id,
          adoption_id: adoptionOf.get(school.school_id) ?? null,
          previous_release_id: school.current_release_id,
          status: "applied",
          reason:
            "Adopted for future class-term plans; active plans preserved.",
          impact: {
            protected_active_plans: school.active_plan_count,
            changes_existing_plans: false,
          },
          actor_id: input.actorId,
        }))
      );
    if (eventError)
      console.error("[applyCurriculumRollout] history not saved:", eventError);
  }
  const releaseCourse = Array.isArray((preview.release as any).courses)
    ? (preview.release as any).courses[0]
    : (preview.release as any).courses;
  const programmeId = releaseCourse?.program_id ?? null;
  let offeringAppliedCount = 0;
  let independentPathwaysPreserved = 0;
  const offeringAppliedByPathway: Record<string, number> = {};
  if (programmeId) {
    const { data: offerings, error: offeringError } = await db
      .from("academic_offerings")
      .select("id,pathway,enrollment_type")
      .eq("programme_id", programmeId)
      .eq("status", "active");
    if (offeringError) throw new Error(offeringError.message);

    const offeringIds = (offerings ?? [])
      .map((offering: any) => offering.id)
      .filter(Boolean);
    const { data: currentDirections, error: directionError } =
      offeringIds.length
        ? await db
            .from("academic_offering_curriculum_directions")
            .select("academic_offering_id")
            .eq("course_id", release.course_id)
            .eq("status", "active")
            .in("academic_offering_id", offeringIds)
        : { data: [], error: null };
    if (directionError) throw new Error(directionError.message);
    const directedOfferingIds = new Set(
      (currentDirections ?? []).map(
        (direction: any) => direction.academic_offering_id
      )
    );

    for (const offering of offerings ?? []) {
      const pathway = String(
        offering.pathway ?? offering.enrollment_type ?? "school_term"
      );
      const ownsIndependentDirection = pathway !== "school_term";
      if (ownsIndependentDirection && directedOfferingIds.has(offering.id)) {
        // Online School and duration-based programmes own their curriculum
        // direction. A later Regular School publication must not replace it.
        independentPathwaysPreserved += 1;
        continue;
      }
      const { error } = await db.rpc("publish_offering_curriculum_direction", {
        p_academic_offering_id: offering.id,
        p_course_id: release.course_id,
        p_release_id: release.id,
        p_actor_id: input.actorId,
      });
      if (error) throw new Error(error.message);
      offeringAppliedCount += 1;
      offeringAppliedByPathway[pathway] =
        (offeringAppliedByPathway[pathway] ?? 0) + 1;
    }
  }

  // ── Intelligent Real-Time Auto-Instantiation ──────────────────────────────
  // Immediately trigger academic readiness across all classes adopting this course
  // so teaching plans are instantiated in real-time without requiring manual clicks.
  let readinessReport: unknown = null;
  try {
    const { runAcademicReadinessAutomation } = await import(
      "@/lib/academic/readiness-automation"
    );
    readinessReport = await runAcademicReadinessAutomation(db, {
      courseId: release.course_id,
    });
  } catch (err) {
    console.error("[applyCurriculumRollout] Real-time plan instantiation warning:", err);
  }

  return {
    ...preview,
    applied_count: applied.length,
    offering_applied_count: offeringAppliedCount,
    offering_applied_by_pathway: offeringAppliedByPathway,
    independent_pathways_preserved: independentPathwaysPreserved,
    total_applied_count: applied.length + offeringAppliedCount,
    readiness_report: readinessReport,
  };
}

