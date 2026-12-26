import { NextRequest, NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { partOfPlan, partPlace } from "@/lib/academic/course-part";
import { canonicalPlanCurriculum } from "@/lib/curriculum/official-direction";

export const dynamic = "force-dynamic";
import {
  buildSyllabusAnchorText,
  findSyllabusWeek,
  inferTermNumberFromPlanTerm,
  type SyllabusContentImport,
} from "@/lib/lesson-plans/syllabusImport";
import { AIFetchError, fetchAIGenerate } from "@/lib/lesson-plans/ai-fetch";
import { recentRules } from "@/lib/lessons/lesson-review";
import { lessonForWriter } from "@/lib/lessons/lesson-writing";
import { planWeekGuide, withGuide } from "@/lib/workbook/lesson-guide";
import { validateLessonPlanForGeneration } from "@/lib/api-guards";
import { decideProjectSource, frameFor } from "@/lib/academic/project-canon";
import {
  capstoneForWeek,
  capstoneScope,
  capstoneSlots,
  levelBandFrom,
  shouldWriteProjectForMeeting,
} from "@/lib/academic/project-cadence";
import { reuseWeekContent } from "@/lib/academic/content-reuse-server";
import { parseRequestSession } from "@/lib/academic/session-identity";
import {
  extractTeachingPlanWeeks,
  filterPlanOperationWeeks,
  getPlanWeekSession,
  parseWeekTermRefs,
  planWeekSessionMetadata,
} from "@/lib/progression/lessonPlanOperation";
import {
  canAccessLessonScope,
  requireStaffUser,
} from "@/app/api/lesson-plans/authz";
import {
  indexFirstByWeekSession,
  keepPreparedMeetingContent,
  weekSessionLookupKey,
} from "@/lib/academic/week-package";
import {
  weekAlreadyGeneratedStatus,
  weekCopiedFromClassStatus,
} from "@/lib/academic/teaching-workspace";
import { getTeacherSchoolIds } from "@/lib/auth-utils";
import { cadenceForTeachingPlan } from "@/lib/academic/school-programme-standing";
import { createSSEResponse } from "@/lib/sse-stream";
import { nextGenerationIncidentMetadata } from "@/lib/operations/generation-incidents";
import { extractCronSecret, isValidCronSecret } from "@/lib/server/cron-auth";
import { dueDateForPlanWeek } from "@/lib/academic/plan-week-due-date";
import { withoutLegacyLessonPlanMetadata } from "@/lib/academic/content-identity";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  try {
    const sessionClient = await createServerClient();
    const cronSecret = extractCronSecret(req);
    const isCron = isValidCronSecret(cronSecret);
    const staff = isCron
      ? { id: "cron", role: "admin", school_id: null }
      : await requireStaffUser(sessionClient);
    if (!staff)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    // Identity from the session client, data work on the admin client — the
    // same split generate-slides uses. Without it a cron run has no session,
    // RLS returns zero rows, and a plan that exists reports as not found.
    const supabase = createAdminClient();

    const { data: plan, error: planErr } = await (supabase as any)
      .from("lesson_plans")
      .select(
        // classes.program_id is what links a plan to its project catalogue. The
        // registry is keyed by programme, and no plan carries a track — all 58
        // have metadata.track empty, so matching on track resolved nothing.
        "*, courses(title, programs(name)), classes!lesson_plans_class_id_fkey(name, program_id, teacher_id, schools(sessions_per_week)), official_curriculum:academic_curriculum_releases!lesson_plans_curriculum_release_id_fkey(content, release_number, title), curriculum:course_curricula(content, version)"
      )
      .eq("id", id)
      .single();

    const validationError = validateLessonPlanForGeneration(
      planErr ? null : plan
    );
    if (validationError) {
      const { status, ...payload } = validationError;
      return NextResponse.json(payload, { status });
    }
    if (!isCron && staff.role !== "admin") {
      const klass = Array.isArray(plan?.classes)
        ? plan.classes[0]
        : plan?.classes;
      const teacherSchoolIds =
        staff.role === "teacher"
          ? await getTeacherSchoolIds(staff.id, staff.school_id)
          : [];
      const allowed = canAccessLessonScope(
        staff,
        {
          school_id: plan?.school_id ?? null,
          created_by: plan?.created_by ?? null,
          class_id: plan?.class_id ?? null,
          class_teacher_id: klass?.teacher_id ?? null,
        },
        teacherSchoolIds
      );
      if (!allowed)
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const planCourseId = plan.course_id as string;
    const planSchoolId = plan.school_id as string;
    const { resolveAssignmentTermId } = await import(
      "@/lib/assignments/session"
    );
    const assignmentTermId = await resolveAssignmentTermId(supabase as any, {
      classId: (plan as { class_id?: string | null }).class_id ?? null,
      period: {
        class_id: (plan as { class_id?: string | null }).class_id ?? null,
        school_id: planSchoolId,
        academic_offering_id:
          (plan as { academic_offering_id?: string | null })
            .academic_offering_id ?? null,
        offering_period_id:
          (plan as { offering_period_id?: string | null }).offering_period_id ??
          null,
      },
    });

    const body = await req.json().catch(() => ({} as Record<string, unknown>));
    const dryRun = body.dry_run === true;
    const maxWeeks =
      typeof body.max_weeks === "number" && body.max_weeks > 0
        ? body.max_weeks
        : undefined;

    // Optional single-week (or subset) targeting, so a per-week UI can drive
    // the same grounded generator the bulk run uses.
    const onlyWeeks = Array.isArray((body as any).only_weeks)
      ? ((body as any).only_weeks as unknown[])
          .map((w) => Number(w))
          .filter((w) => Number.isFinite(w))
      : null;
    const onlySession = parseRequestSession(body as Record<string, unknown>);
    // Opt-in publish: anything other than an explicit true is held for approval.
    // Omitting is_active used to inherit the DB default (true), so unattended
    // sweeps with hold-for-approval still put projects in front of students.
    const projectActive = body.auto_publish === true;
    const planClass = Array.isArray((plan as any)?.classes)
      ? (plan as any).classes[0]
      : (plan as any)?.classes;
    const planSchool = Array.isArray(planClass?.schools)
      ? planClass.schools[0]
      : planClass?.schools;
    const sessionsPerWeek = cadenceForTeachingPlan({
      planSessionsPerWeek: (plan as { sessions_per_week?: unknown })
        .sessions_per_week,
      schoolSessionsPerWeek: planSchool?.sessions_per_week,
    });
    const weeks = extractTeachingPlanWeeks(plan.plan_data, sessionsPerWeek) as Array<{
      week: number;
      topic: string;
      objectives?: string;
      activities?: string;
      notes?: string;
      project?: {
        title?: string;
        description?: string;
        deliverables?: string[];
      };
      practical_assessment?: {
        skill_checkpoints?: string[];
        max_score?: number;
      };
      syllabus_ref?: {
        year_number?: number;
        term_number?: number;
        week_number?: number;
      };
    }>;
    const targetWeeks = filterPlanOperationWeeks(
      weeks as unknown as Array<Record<string, unknown>>,
      { onlyWeeks, onlySession }
    ) as typeof weeks;

    const [existingResult, linkedLessonResult] = await Promise.all([
      supabase
        .from("assignments")
        .select(
          "id,metadata,assignment_type,lesson_plan_id,curriculum_week_number,session_number"
        )
        .eq("assignment_type", "project")
        .eq("lesson_plan_id", id),
      supabase
        .from("lessons")
        .select("id,title,description,content_layout,lesson_notes,curriculum_week_number,session_number,metadata")
        .eq("lesson_plan_id", id)
        .order("created_at", { ascending: false }),
    ]);
    const existingProjects = existingResult.data ?? [];
    const lessonsByWeek = indexFirstByWeekSession<any>(
      linkedLessonResult.data ?? []
    );

    const projectedSkips = targetWeeks.filter((w) =>
      keepPreparedMeetingContent(
        existingProjects,
        Number(w.week),
        getPlanWeekSession(w as unknown as Record<string, unknown>) ||
          onlySession,
      ),
    ).length;

    if (dryRun) {
      return NextResponse.json({
        data: {
          dry_run: true,
          total_weeks: targetWeeks.length,
          projected_generations: targetWeeks.length - projectedSkips,
          projected_skips: projectedSkips,
          target: "projects",
        },
      });
    }

    if (targetWeeks.length === 0) {
      return NextResponse.json(
        {
          error: onlyWeeks?.length
            ? "That week is not in this teaching plan"
            : "No weeks defined in plan",
        },
        { status: 422 }
      );
    }

    const curriculumContent = canonicalPlanCurriculum(plan)?.content as
      | SyllabusContentImport
      | undefined;
    const termNum = partPlace(partOfPlan(plan.plan_data, inferTermNumberFromPlanTerm(plan.term))).term;
    const programName = (
      plan.courses as { programs?: { name?: string | null } | null } | null
    )?.programs?.name;
    const termStart = plan.term_start ? new Date(plan.term_start) : new Date();

    return createSSEResponse(async (emit) => {
      let generated = 0;
      let skipped = 0;
      const total = targetWeeks.length;
      const failures: { week: number; topic: string; reason: string }[] = [];
      const learnt = await recentRules(supabase);

      for (const week of targetWeeks) {
        try {
          emit({
            generated,
            total,
            current: week.week,
            status: `Generating project for Week ${week.week}: ${week.topic}...`,
          });

          if (
            keepPreparedMeetingContent(
              existingProjects,
              Number(week.week),
              getPlanWeekSession(week as unknown as Record<string, unknown>) ||
                onlySession,
            )
          ) {
            emit({
              generated,
              total,
              current: week.week,
              status: weekAlreadyGeneratedStatus(
                week.week,
                getPlanWeekSession(week as unknown as Record<string, unknown>) ||
                  onlySession,
                sessionsPerWeek,
              ),
            });
            skipped++;
            continue;
          }

          const dueDate = dueDateForPlanWeek(termStart, Number(week.week), {
            extraDays: 7,
          });

          // Copy this week's project from a class that already has it. Matched
          // on the project marker so this can only ever copy a project — the
          // assignments route shares this table and generates homework into it.
          const reuse = await reuseWeekContent({
            db: supabase as never,
            table: "assignments",
            releaseId: (plan as { curriculum_release_id?: string | null })?.curriculum_release_id ?? null,
            week: week.week,
            session:
              getPlanWeekSession(
                week as unknown as Record<string, unknown>
              ) || 1,
            targetPlanId: plan.id,
            classId: plan.class_id ?? null,
            match: { "metadata->>generated_from": "progression_project_route" },
            scope: {
              schoolId: planSchoolId,
              schoolName: null,
              termId: assignmentTermId,
              courseId: planCourseId,
              createdBy: (isCron ? plan.created_by : staff.id) as string | null,
              lessonId:
                lessonsByWeek.get(
                  weekSessionLookupKey(
                    Number(week.week),
                    getPlanWeekSession(week as unknown as Record<string, unknown>)
                  )
                )?.id ?? null,
              offeringId: (plan as any).academic_offering_id ?? null,
              periodId: (plan as any).offering_period_id ?? null,
            },
            overrides: {
              due_date: dueDate.toISOString(),
              is_active: projectActive,
            },
          });

          if (reuse.copied) {
            generated++;
            emit({
              generated,
              total,
              current: week.week,
              status: weekCopiedFromClassStatus(
                week.week,
                "project",
                getPlanWeekSession(week as unknown as Record<string, unknown>) ||
                  onlySession,
                sessionsPerWeek,
              ),
            });
            continue;
          }

          const { yearNumber, effectiveTermNum } = parseWeekTermRefs(
            week,
            termNum,
            (plan.plan_data as any)?.curriculum_year ?? 1
          );
          const syllabusWeek = findSyllabusWeek(
            curriculumContent,
            effectiveTermNum,
            week.week,
            yearNumber
          );
          // The same guide the teacher and the activity book use, so online work matches the lesson.
          const guide = planWeekGuide(plan, Number(week.week));
          const weekLesson = lessonsByWeek.get(
            weekSessionLookupKey(Number(week.week), getPlanWeekSession(week as unknown as Record<string, unknown>)),
          );
          const syllabusReference = [
            // The class plan may already name this project and what to hand in. That comes first.
            week.project?.title ? `The project in the class plan: ${week.project.title}. ${week.project.description ?? ""}` : "",
            Array.isArray(week.project?.deliverables) && week.project!.deliverables.length ? `To hand in: ${week.project!.deliverables.join("; ")}` : "",
            Array.isArray(week.practical_assessment?.skill_checkpoints) && week.practical_assessment!.skill_checkpoints.length ? `The teacher checks: ${week.practical_assessment!.skill_checkpoints.join("; ")}` : "",
            withGuide(buildSyllabusAnchorText(syllabusWeek), guide),
          ].filter(Boolean).join("\n\n");

          // A named class meeting gets the package project. Bulk term runs still
          // only write capstone hand-ins, so an unattended sweep cannot mint
          // eight unrelated builds.
          const capstone = capstoneForWeek(week.week, weeks.length);
          if (
            !shouldWriteProjectForMeeting({
              week: week.week,
              totalWeeks: weeks.length,
              targetedWeeks: onlyWeeks,
            })
          ) {
            emit({
              generated,
              total,
              current: week.week,
              status: `Week ${week.week} builds towards the capstone — no separate project`,
            });
            skipped++;
            continue;
          }

          const band = levelBandFrom(
            plan.classes?.name ?? plan.courses?.title ?? null
          );
          const scope = capstoneScope(band, capstone?.index ?? 1);
          const nextHandIn = capstoneSlots(weeks.length).find(
            (slot) => slot.week >= week.week,
          );
          const runUpTopics = weeks
            .filter((w) =>
              capstone
                ? capstone.buildsOn.includes(w.week)
                : w.week === week.week,
            )
            .map((w) => `Week ${w.week}: ${w.topic}`)
            .join(" · ");

          // Before asking the AI, look for a brief the Academic Office already
          // wrote for this week.
          //
          // curriculum_project_registry holds 21,354 authored slots and has
          // never been read once, while this route has invented a project per
          // class per week the whole time. Neither choice was right on its own:
          // an authored brief is better where it exists, and it does not exist
          // everywhere. So the canon wins when it is real and the AI covers the
          // rest — the same rule content-reuse.ts applies to lessons.
          //
          // 20,520 of those rows still hold a 71-character placeholder, which
          // is worse than what the AI writes, so decideProjectSource ignores
          // anything under SUBSTANTIVE_BRIEF_CHARS. Rewrite a shape in the
          // Project Library and every slot sharing it starts winning here
          // automatically — no flag, no migration between the two states.
          let canon: ReturnType<typeof decideProjectSource> = {
            source: "ai",
            reason: "no_match",
          };
          const planProgramId = (plan as any)?.classes?.program_id ?? null;
          if (planProgramId) {
            const { data: briefs } = await (supabase as any)
              .from("curriculum_project_registry")
              .select("id,title,classwork_prompt,estimated_minutes,concept_tags,difficulty_level")
              .eq("program_id", planProgramId)
              .ilike("title", `%Week ${week.week}:%`)
              .limit(10);
            canon = decideProjectSource(briefs ?? [], { week: week.week });
          }

          // The frame shapes the task; the model still writes it.
          //
          // This replaced the generated project outright at first, and reading
          // the result showed why that was wrong: one brief serves 9,720 slots,
          // so it cannot name the tool, cannot use the week's topic, and is
          // pitched at no particular age — Basic 1 received the same sentence
          // as SS 3. The model is the worse writer and the better informed one,
          // because it reads the syllabus week. So the registry supplies the
          // shape a Rillcod project takes and the model supplies this week,
          // and neither does the other's job.
          const frame = frameFor(canon);
          let aiData: { success: true; data: unknown };
          try {
            aiData = await fetchAIGenerate({
              type: "assignment",
              topic: week.topic,
              gradeLevel: plan.classes?.name || "Basic 1–SS3",
              subject: plan.courses?.title || "Coding & Technology",
              courseName: plan.courses?.title,
              assignmentType: "project",
              programName,
              syllabusReference,
              // What the class has already made, so the project is the next chapter and not the lesson again.
              lessonSummary: lessonForWriter(weekLesson, 4500),
              learnt,
              // The capstone brief. This is the whole of what makes the two
              // projects a term build on each other rather than repeat.
              projectFrame: [
                capstone
                  ? `This is capstone ${capstone.index} of two this term, handed in at week ${capstone.week}.`
                  : `This is this week's class project for week ${week.week}, not the term capstone${
                      nextHandIn
                        ? ` (that is handed in at week ${nextHandIn.week})`
                        : ""
                    }. Keep it finishable from this week's teaching.`,
                scope.shape,
                `Learners work in ${scope.grouping}.`,
                capstone && runUpTopics
                  ? `It must be assembled from what weeks ${capstone.buildsOn.join(", ")} taught — ${runUpTopics} — not from the hand-in week alone.`
                  : "",
                capstone?.extendsPrevious
                  ? "It EXTENDS the mid-term capstone rather than starting a new build: say plainly what is being added to what they already have."
                  : capstone
                    ? "It is the first build of the term, so it starts from nothing and must be finishable by every learner."
                    : "",
                frame?.frame ?? "",
              ]
                .filter(Boolean)
                .join(" "),
              projectFrameMinutes: scope.minutes,
              projectFrameDifficulty: frame?.difficulty ?? null,
              planWeekObjectives:
                typeof week.objectives === "string" ? week.objectives : "",
              planWeekActivities:
                typeof week.activities === "string" ? week.activities : "",
            });
          } catch (err) {
            const reason =
              err instanceof AIFetchError ? err.reason : "Unexpected AI error";
            failures.push({ week: week.week, topic: week.topic, reason });
            emit({
              generated,
              total,
              current: week.week,
              status: `Skipped Week ${week.week} — ${reason}`,
            });
            skipped++;
            continue;
          }

          const d = aiData.data as Record<string, unknown>;
          const { error: insertErr } = await supabase
            .from("assignments")
            .insert({
              course_id: planCourseId,
              lesson_id:
                lessonsByWeek.get(
                  weekSessionLookupKey(
                    Number(week.week),
                    getPlanWeekSession(
                      week as unknown as Record<string, unknown>
                    )
                  )
                )?.id ?? null,
              class_id: plan.class_id,
              // The join added by 20260929000005 and never once populated. It
              // is what turns "the catalogue is used" from a claim into a
              // countable fact.
              ...(canon.source === "canon"
                ? { project_template_id: canon.templateId }
                : {}),
              created_by: isCron ? plan.created_by : staff.id,
              school_id: planSchoolId,
              term_id: assignmentTermId,
              lesson_plan_id: plan.id,
              curriculum_release_id: plan.curriculum_release_id,
              academic_offering_id: plan.academic_offering_id,
              offering_period_id: plan.offering_period_id,
              curriculum_week_number: week.week,
              session_number:
                getPlanWeekSession(
                  week as unknown as Record<string, unknown>
                ) || 1,
              title: (d.title ||
                week.project?.title ||
                `${week.topic} Project`) as string,
              description: (d.description ||
                week.project?.description ||
                "") as string,
              instructions: (d.instructions ||
                (Array.isArray(week.project?.deliverables)
                  ? week.project!.deliverables.join("\n")
                  : "")) as string,
              assignment_type: "project",
              due_date: dueDate.toISOString(),
              max_points: week.practical_assessment?.max_score || 100,
              is_active: projectActive,
              metadata: {
                ...withoutLegacyLessonPlanMetadata(d.metadata),
                week: week.week,
                week_number: week.week,
                ...planWeekSessionMetadata(
                  week as unknown as Record<string, unknown>
                ),
                year_number:
                  Number.isFinite(yearNumber) && yearNumber > 0
                    ? yearNumber
                    : null,
                term_number:
                  Number.isFinite(effectiveTermNum) && effectiveTermNum > 0
                    ? effectiveTermNum
                    : null,
                generated_from: "progression_project_route",
                // Which of the two sources wrote this week, and why. Without it
                // an authored brief and a generated one are indistinguishable
                // afterwards, and there is no way to see whether rewriting the
                // catalogue is actually reaching classes.
                project_source: frame ? "frame" : "ai",
                ...(capstone
                  ? {
                      capstone_index: capstone.index,
                      capstone_builds_on: capstone.buildsOn,
                    }
                  : { weekly_package_project: true }),
                capstone_band: scope.band,
                ...(frame
                  ? { project_frame_id: frame.templateId }
                  : { canon_miss: canon.source === "ai" ? canon.reason : "unknown" }),
                ...(assignmentTermId ? { term_id: assignmentTermId } : {}),
              } as import("@/types/supabase").Json,
              questions: (d.questions ||
                []) as import("@/types/supabase").Json[],
            });

          if (insertErr) {
            console.error(
              `Failed to save project for week ${week.week}:`,
              insertErr
            );
            failures.push({
              week: week.week,
              topic: week.topic,
              reason: "Database save failed",
            });
            emit({
              generated,
              total,
              current: week.week,
              status: `Skipped Week ${week.week} — save error`,
            });
            skipped++;
            continue;
          }

          generated++;
          emit({
            generated,
            total,
            current: week.week,
            status: `Generated Week ${week.week}`,
          });
          if (maxWeeks && generated >= maxWeeks) break;
        } catch (err: unknown) {
          console.error(`Error generating project for week ${week.week}:`, err);
          failures.push({
            week: week.week,
            topic: week.topic,
            reason: "Unexpected error",
          });
          emit({
            generated,
            total,
            current: week.week,
            status: `Skipped Week ${week.week} — unexpected error`,
          });
          skipped++;
        }
      }

      const { error: incidentError } = await supabase
        .from("lesson_plans")
        .update({
          metadata: nextGenerationIncidentMetadata((plan as any)?.metadata, "projects", failures),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any)
        .eq("id", id);
      if (incidentError) {
        console.error("Could not update project generation incident state:", incidentError);
        emit({ warning: "The projects finished, but their health status could not be refreshed." });
      }

      emit({
        done: true,
        generated,
        skipped,
        total,
        failures,
        truncated: maxWeeks ? generated >= maxWeeks : false,
      });
    });
  } catch (err: unknown) {
    console.error("Bulk project generation error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Generation failed" },
      { status: 500 }
    );
  }
}
