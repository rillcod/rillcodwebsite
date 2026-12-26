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
import { classMemory, guidedBy, joinGuide } from "@/lib/lessons/lesson-writing";
import { planWeekGuide, withGuide } from "@/lib/workbook/lesson-guide";
import { validateLessonPlanForGeneration } from "@/lib/api-guards";
import {
  parseRequestSession,
  planRowMeetingSession,
  teachingMeetingLabel,
} from "@/lib/academic/session-identity";
import { reuseWeekContent } from "@/lib/academic/content-reuse-server";
import { isCustomised } from "@/lib/academic/content-reuse";
import {
  extractTeachingPlanWeeks,
  filterPlanOperationWeeks,
  parseWeekTermRefs,
  planWeekSessionMetadata,
} from "@/lib/progression/lessonPlanOperation";
import {
  canAccessLessonScope,
  requireStaffUser,
} from "@/app/api/lesson-plans/authz";
import { getTeacherSchoolIds } from "@/lib/auth-utils";
import { createSSEResponse } from "@/lib/sse-stream";
import { nextGenerationIncidentMetadata } from "@/lib/operations/generation-incidents";
import { extractCronSecret, isValidCronSecret } from "@/lib/server/cron-auth";
import { relinkTeachingWeekAssets } from "@/lib/academic/teaching-scope";
import {
  existingMeetingAsset,
  generatedLessonIsUsable,
  keepPreparedMeetingContent,
  weekSessionLookupKey,
} from "@/lib/academic/week-package";
import {
  weekAlreadyGeneratedStatus,
  weekCopiedFromClassStatus,
} from "@/lib/academic/teaching-workspace";
import {
  contentTypeForLessonMode,
  inferLessonGenerationMode,
} from "@/lib/lesson-plans/lesson-generation-mode";
import { titlesAlreadyTaughtThisWeek } from "@/lib/academic/generation-ops";
import { cadenceForTeachingPlan } from "@/lib/academic/school-programme-standing";
import { parseLessonHook } from "@/lib/lessons/lesson-hook";

const ALLOWED_LESSON_TYPES = [
  "lesson",
  "video",
  "interactive",
  "hands-on",
  "hands_on",
  "workshop",
  "coding",
  "reading",
  "quiz",
  "assignment",
  "article",
  "project",
  "lab",
  "live",
  "practice",
  "checkpoint",
  "robotics",
  "electronics",
  "mechanics",
  "design",
  "iot",
  "ai",
];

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

    // Identity comes from the session client above; the data work runs on the
    // admin client, exactly as generate-slides does. A cron run has no browser
    // session, so an RLS-scoped read returned zero rows and the plan looked
    // deleted — automated generation reported "Lesson plan not found" for
    // plans that were sitting right there. Scope is still enforced, in code,
    // by canAccessLessonScope below.
    const supabase = createAdminClient();

    const { data: plan, error: planErr } = await supabase
      .from("lesson_plans")
      .select(
        "*, courses(title, programs(name)), classes!lesson_plans_class_id_fkey(name,teacher_id,schools(sessions_per_week)), official_curriculum:academic_curriculum_releases!lesson_plans_curriculum_release_id_fkey(content, release_number, title), curriculum:course_curricula(content, version)"
      )
      .eq("id", id)
      .single();

    const validationError = validateLessonPlanForGeneration(
      planErr ? null : plan
    );
    if (validationError) {
      // Pass the whole block through — reason/detail/action let the caller stop
      // the run once with a fixable message instead of failing every step.
      const { status, ...payload } = validationError;
      return NextResponse.json(payload, { status });
    }
    if (!isCron && staff.role !== "admin") {
      const klass = Array.isArray((plan as any)?.classes)
        ? (plan as any).classes[0]
        : (plan as any)?.classes;
      const teacherSchoolIds =
        staff.role === "teacher"
          ? await getTeacherSchoolIds(staff.id, staff.school_id)
          : [];
      const allowed = canAccessLessonScope(
        staff,
        {
          school_id: (plan as any)?.school_id ?? null,
          created_by: (plan as any)?.created_by ?? null,
          class_id: (plan as any)?.class_id ?? null,
          class_teacher_id: klass?.teacher_id ?? null,
        },
        teacherSchoolIds
      );
      if (!allowed)
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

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
    // Auto-publish generated lessons by default (visible to students immediately).
    // Opt-in publish: anything other than an explicit true stays draft for review.
    const lessonStatus = body.auto_publish === true ? "active" : "draft";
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
    const weeks = extractTeachingPlanWeeks(
      plan!.plan_data,
      sessionsPerWeek,
    ) as Array<{
      week: number;
      topic: string;
      objectives?: string;
      activities?: string;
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

    const planCourseId = plan!.course_id as string;
    const planSchoolId = plan!.school_id as string;

    const { data: existingLessonRows } = await supabase
      .from("lessons")
      .select(
        "id, title, lesson_plan_id, curriculum_week_number, session_number, metadata, content, content_layout, description, lesson_notes"
      )
      .eq("course_id", planCourseId)
      .eq("school_id", planSchoolId)
      .eq("lesson_plan_id", id);
    const existingLessons = existingLessonRows ?? [];

    const lessonSkipOptions = { usable: generatedLessonIsUsable };

    const projectedSkips = targetWeeks.filter((w) =>
      keepPreparedMeetingContent(
        existingLessons,
        Number(w.week),
        planRowMeetingSession(w as unknown as Record<string, unknown>),
        lessonSkipOptions,
      ),
    ).length;

    if (dryRun) {
      return NextResponse.json({
        data: {
          dry_run: true,
          total_weeks: targetWeeks.length,
          projected_generations: targetWeeks.length - projectedSkips,
          projected_skips: projectedSkips,
          target: "lessons",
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

    const curriculumContent = canonicalPlanCurriculum(plan!)?.content as
      | SyllabusContentImport
      | undefined;
    const allCurriculumTopics: string[] = curriculumContent?.terms
      ? curriculumContent.terms.flatMap(
          (t: { weeks?: { topic?: string }[] }) =>
            t.weeks
              ?.map((w) => w.topic)
              .filter(
                (topic): topic is string =>
                  typeof topic === "string" && topic.trim().length > 0
              ) ?? []
        )
      : [];
    const programName =
      (plan!.courses as { programs?: { name?: string | null } | null } | null)
        ?.programs?.name ||
      (curriculumContent as { course_title?: string } | undefined)
        ?.course_title ||
      undefined;
    const courseName =
      (plan!.courses as { title?: string | null } | null)?.title || undefined;
    const termNum = partPlace(partOfPlan(plan!.plan_data, inferTermNumberFromPlanTerm(plan!.term))).term;

    return createSSEResponse(async (emit) => {
      let generated = 0;
      let skipped = 0;
      const total = targetWeeks.length;
      const titlesThisRun: string[] = [];
      const failures: { week: number; topic: string; reason: string }[] = [];
      const learnt = await recentRules(supabase);

      for (const week of targetWeeks) {
        try {
          emit({
            generated,
            total,
            current: week.week,
            status: `Generating lesson for ${teachingMeetingLabel(week.week, planRowMeetingSession(week as unknown as Record<string, unknown>), sessionsPerWeek)}: ${week.topic}...`,
          });

          if (
            keepPreparedMeetingContent(
              existingLessons,
              Number(week.week),
              planRowMeetingSession(week as unknown as Record<string, unknown>),
              lessonSkipOptions,
            )
          ) {
            emit({
              generated,
              total,
              current: week.week,
              status: weekAlreadyGeneratedStatus(
                week.week,
                planRowMeetingSession(week as unknown as Record<string, unknown>),
                sessionsPerWeek,
              ),
            });
            skipped++;
            continue;
          }

          const emptyShell = existingMeetingAsset(
            existingLessons,
            Number(week.week),
            planRowMeetingSession(week as unknown as Record<string, unknown>),
          ) as { id?: string; metadata?: Record<string, unknown> | null } | undefined;
          if (emptyShell?.id && !isCustomised(emptyShell as any)) {
            await supabase.from("lessons").delete().eq("id", emptyShell.id);
            const idx = existingLessons.findIndex(
              (row: { id?: string }) => row.id === emptyShell.id,
            );
            if (idx >= 0) existingLessons.splice(idx, 1);
          }

          // Before asking the AI, look for this week already written for this
          // curriculum by another class.
          //
          // 26 classes across 14 schools adopted the same release, so without
          // this the same Week 3 lesson is generated 26 times — identical
          // teaching, 26 sets of minutes and quota, against a free tier already
          // returning 429. Copying costs a single insert.
          //
          // Nothing is shared: the copy belongs to this plan and this class
          // exactly as a generated lesson would, so visibility, editing and
          // locking behave as they always have. If anything about the source
          // looks wrong, decideReuse says generate and the AI path below runs
          // unchanged — which is why this cannot half-break.
          const planReleaseId = (plan as { curriculum_release_id?: string | null })?.curriculum_release_id ?? null;
          const session =
            planRowMeetingSession(
              week as unknown as Record<string, unknown>
            ) || 1;
          const reuse = await reuseWeekContent({
            // Cast: reuseWeekContent takes a structural { from(table: string) }
            // so one helper can serve four tables. A Supabase client's `from` is
            // typed to its own table union and does not match that shape.
            db: supabase as never,
            table: "lessons",
            releaseId: planReleaseId,
            week: week.week,
            session,
            targetPlanId: id,
            classId: (plan as { class_id?: string | null })?.class_id ?? null,
            // Exactly the identity the AI path below writes, so a copied week
            // and a generated one are indistinguishable to every other surface.
            // school_name stays null because the generated path never sets it.
            scope: {
              schoolId: planSchoolId,
              schoolName: null,
              termId: (plan!.term_id as string | null) ?? null,
              courseId: planCourseId,
              createdBy: (isCron ? plan!.created_by : staff.id) as string | null,
              offeringId: (plan!.academic_offering_id as string | null) ?? null,
              periodId: (plan!.offering_period_id as string | null) ?? null,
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
                undefined,
                session,
                sessionsPerWeek,
              ),
            });
            continue;
          }

          const alreadyTaughtThisWeek = titlesAlreadyTaughtThisWeek({
            week: Number(week.week),
            session,
            lessons: existingLessons,
          });
          const siblingLessons = [
            ...alreadyTaughtThisWeek,
            ...allCurriculumTopics.filter((t: string) => t !== week.topic),
          ];
          const meetingsThisWeek = weeks.filter(
            (row) => Number(row.week) === Number(week.week),
          ).length;
          const { yearNumber, effectiveTermNum } = parseWeekTermRefs(
            week,
            termNum,
            (plan!.plan_data as any)?.curriculum_year ?? 1
          );
          const syllabusWeek = findSyllabusWeek(
            curriculumContent,
            effectiveTermNum,
            week.week,
            yearNumber
          );
          // The same guide the teacher and the activity book use, so online work matches the lesson.
          const guide = planWeekGuide(plan!, Number(week.week));
          const syllabusReference = withGuide(buildSyllabusAnchorText(syllabusWeek), guide);
          const lessonMode = inferLessonGenerationMode(week);
          const durationFromSyllabus =
            syllabusWeek?.lesson_plan?.duration_minutes;
          const durationMinutes =
            typeof durationFromSyllabus === "number" &&
            Number.isFinite(durationFromSyllabus)
              ? Math.min(180, Math.max(15, durationFromSyllabus))
              : 60;

          let aiData: { success: true; data: unknown };
          try {
            const ask = {
              type: "lesson",
              patient: true,
              topic: week.topic,
              gradeLevel: plan!.classes?.name || "Basic 1–SS3",
              subject: courseName || "Coding & Technology",
              durationMinutes,
              courseName,
              programName,
              siblingLessons: siblingLessons.slice(0, 10),
              weekNumber: Number(week.week),
              classMeeting: session,
              meetingsThisWeek,
              alreadyTaughtThisWeek,
              syllabusReference,
              planWeekObjectives:
                typeof week.objectives === "string" ? week.objectives : "",
              planWeekActivities:
                typeof week.activities === "string" ? week.activities : "",
              lessonMode,
              contentType: contentTypeForLessonMode(lessonMode),
              sourceMaterial:
                typeof (week as { notes?: unknown }).notes === "string"
                  ? String((week as { notes?: string }).notes).slice(0, 4000)
                  : undefined,
              priorLessonTitlesThisRun: [...titlesThisRun],
              classMemory: classMemory(existingLessons, Number(week.week), session, weeks[weeks.indexOf(week) + 1]?.topic),
              guided: session <= 1 ? guidedBy(guide?.blocks) : undefined,
              learnt,
            };
            aiData = await fetchAIGenerate(ask);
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
          const savedLessonHook = parseLessonHook(d.lesson_hook);
          const { data: savedLesson, error: insertErr } = await supabase
            .from("lessons")
            .insert({
              created_by: isCron ? plan!.created_by : staff.id,
              academic_term_id: plan!.term_id,
              course_id: planCourseId,
              class_id: plan!.class_id,
              school_id: planSchoolId,
              lesson_plan_id: id,
              curriculum_week_number: week.week,
              session_number: session,
              title: (d.title || week.topic) as string,
              description: (d.description || "") as string,
              lesson_notes: (d.lesson_notes || "") as string,
              // Opens with the same guided work as the book page. The second meeting of a week builds on it.
              content_layout: joinGuide(
                Array.isArray(d.content_layout) ? d.content_layout : [],
                session <= 1 ? guide?.blocks ?? [] : [],
              ) as unknown as [],
              duration_minutes: (d.duration_minutes || 60) as number,
              lesson_type: (ALLOWED_LESSON_TYPES.includes(
                d.lesson_type as string
              )
                ? d.lesson_type
                : "lesson") as string,
              status: lessonStatus,
              metadata: {
                source: "lesson-plan-bulk",
                generated_from: "progression_lesson_route",
                ai_lesson_mode: lessonMode,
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
                ...(savedLessonHook ? { lesson_hook: savedLessonHook } : {}),
                // The slides, cards, assignment and project carry on with the same story.
                ...(d.story ? { story: d.story as Record<string, string> } : {}),
                // What the second reader found: a rule for the next lessons, and what a teacher should look at here.
                ...((d.learnt as string[] | undefined)?.length ? { learnt: d.learnt as string[] } : {}),
                ...((d.to_check as string[] | undefined)?.length ? { to_check: d.to_check as string[] } : {}),
              },
            })
            .select("id, title, lesson_plan_id, curriculum_week_number, session_number, metadata, content, content_layout, description, lesson_notes")
            .single();

          if (insertErr) {
            console.error(
              `Failed to save lesson for week ${week.week}:`,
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

          await relinkTeachingWeekAssets(supabase, {
            lessonPlanId: id,
            curriculumWeekNumber: week.week,
            lessonId: savedLesson.id,
            session: Number(
              (week as { session?: number }).session ??
                (week as { session_number?: number }).session_number ??
                0
            ) || null,
          });

          // The next week written in this run knows about this one.
          existingLessons.push(savedLesson);
          titlesThisRun.push((d.title || week.topic) as string);
          generated++;
          emit({
            generated,
            total,
            current: week.week,
            status: `Generated Week ${week.week}`,
          });
          if (maxWeeks && generated >= maxWeeks) break;
        } catch (err: unknown) {
          console.error(`Error generating lesson for week ${week.week}:`, err);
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
          metadata: nextGenerationIncidentMetadata((plan as any)?.metadata, "lessons", failures),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any)
        .eq("id", id);
      if (incidentError) {
        console.error("Could not update lesson generation incident state:", incidentError);
        emit({ warning: "The lessons finished, but their health status could not be refreshed." });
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
    console.error("Bulk lesson generation error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Generation failed" },
      { status: 500 }
    );
  }
}
