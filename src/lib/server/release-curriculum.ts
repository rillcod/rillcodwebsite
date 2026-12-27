import { applyCurriculumRollout } from "@/lib/curriculum/governance-server";
import { curriculumContentHash } from "@/lib/curriculum/governance";
import { humanAcademicSession, humanGradeLabel, humanTermLabel } from "@/lib/curriculum/humanLabels";
import { runAcademicQualityEngine } from "@/lib/qa/academicQualityEngine";

/** Who stands behind the curriculum. The screen sends the same when it releases. */
export const RELEASE_SOURCE = {
  name: "Rillcod Academic Office",
  framework: "Rillcod Coding and Robotics Academic Standard",
};

type Answer = { status: number; body: any };
const answer = (body: any, init?: { status: number }): Answer => ({ body, status: init?.status ?? 200 });
const relation = <T>(value: T | T[] | null | undefined): T | null =>
  Array.isArray(value) ? value[0] ?? null : value ?? null;

/** The one way a curriculum reaches schools, whether a person pressed Release or the daily job did. */
export async function releaseCurriculum(
  db: any,
  input: {
    curriculumId: string; academicSession: string; audienceLabel: string; gradeKey: string;
    effectiveTermNumber: number; changeSummary: string; source: any; actorId: string;
    /** The writing the office was told about. Anything newer is not sent. */
    expectedHash?: string;
  }
): Promise<Answer> {
  const { curriculumId, academicSession, audienceLabel, gradeKey, effectiveTermNumber, changeSummary, source } = input;
  const actor = { id: input.actorId };
  const { data: curriculum } = await db
    .from("course_curricula")
    .select("id, course_id, school_id, content, courses(title, programs(name))")
    .eq("id", curriculumId)
    .maybeSingle();
  if (!curriculum || curriculum.school_id) {
    return answer(
      { error: "Choose a central Academic Office curriculum draft." },
      { status: 404 }
    );
  }
  const quality = runAcademicQualityEngine(curriculum.content, {
    sourceMetadata: source,
    academicSession,
    audienceLabel,
  });
  if (quality.readiness === "not_ready") {
    return answer(
      {
        error: quality.heading,
        quality,
      },
      { status: 409 }
    );
  }

  const hash = curriculumContentHash(curriculum.content);
  if (input.expectedHash && input.expectedHash !== hash)
    return answer({ error: "The curriculum was changed a moment ago, so it was not released." }, { status: 409 });
  let duplicateQuery = db
    .from("academic_curriculum_releases")
    .select("*")
    .eq("course_id", curriculum.course_id)
    .eq("content_hash", hash)
    .eq("academic_session", academicSession)
    .eq("effective_term_number", effectiveTermNumber)
    .eq("status", "published");
  duplicateQuery = gradeKey
    ? duplicateQuery.eq("grade_key", gradeKey)
    : duplicateQuery.is("grade_key", null).eq("audience_label", audienceLabel);
  const { data: twins, error: twinError } = await duplicateQuery
    .order("release_number", { ascending: false })
    .limit(1);
  if (twinError)
    return answer({ error: twinError.message }, { status: 500 });
  let duplicate = twins?.[0] ?? null;
  if (!duplicate) {
    // The newest release for an earlier term of this session still serves this one. When it
    // already says the same thing, releasing again would only make a second copy of it.
    const { data: newest, error: newestError } = await db
      .from("academic_curriculum_releases")
      .select("*")
      .eq("course_id", curriculum.course_id)
      .eq("academic_session", academicSession)
      .eq("status", "published")
      .lte("effective_term_number", effectiveTermNumber)
      .order("effective_term_number", { ascending: false })
      .order("release_number", { ascending: false })
      .limit(1);
    if (newestError)
      return answer({ error: newestError.message }, { status: 500 });
    const held = newest?.[0];
    if (
      held?.content_hash === hash &&
      (held.grade_key ?? "") === gradeKey &&
      (gradeKey || held.audience_label === audienceLabel)
    )
      duplicate = held;
  }
  if (duplicate) {
    const assignment = await applyCurriculumRollout({
      releaseId: duplicate.id,
      actorId: actor.id,
    });
    await db
      .from("course_curricula")
      .update({ is_visible_to_school: true })
      .eq("id", curriculum.id);
    return answer({
      data: {
        direction: duplicate,
        quality,
        assignment,
        already_published: true,
        message:
          "“" +
          duplicate.title +
          "” is already released, so no second copy was made. " +
          assignment.applied_count +
          " schools have it. Class plans already made stay as they are.",
      },
    });
  }
  const { data: latest } = await db
    .from("academic_curriculum_releases")
    .select("release_number")
    .eq("course_id", curriculum.course_id)
    .order("release_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  const course: any = relation(curriculum.courses);
  const level = audienceLabel || humanGradeLabel(gradeKey);
  const title = `${course?.title ?? "Curriculum"} · ${humanAcademicSession(
    academicSession
  )} · ${level}`;
  const { data: direction, error } = await db
    .from("academic_curriculum_releases")
    .insert({
      course_id: curriculum.course_id,
      source_curriculum_id: curriculum.id,
      release_number: Number(latest?.release_number ?? 0) + 1,
      title,
      change_summary: changeSummary.slice(0, 2000),
      content: curriculum.content,
      content_hash: hash,
      source_metadata: source,
      status: "published",
      published_by: actor.id,
      academic_session: academicSession,
      effective_term_number: effectiveTermNumber,
      grade_key: gradeKey || null,
      audience_label: audienceLabel,
    })
    .select("*")
    .single();
  if (error)
    return answer({ error: error.message }, { status: 500 });

  await db.from("academic_curriculum_quality_runs").insert({
    curriculum_id: curriculum.id,
    release_id: direction.id,
    engine_version: quality.engineVersion,
    readiness: quality.readiness,
    score: quality.score,
    report: quality,
    checked_by: actor.id,
  });

  // Publishing is the single rollout action. Every school and matching active
  // programme offering receives the direction; existing plans stay immutable.
  const assignment = await applyCurriculumRollout({
    releaseId: direction.id,
    actorId: actor.id,
  });
  await db
    .from("course_curricula")
    .update({ is_visible_to_school: true })
    .eq("id", curriculum.id);
  return answer(
    {
      data: {
        direction,
        quality,
        assignment,
        message: `${humanTermLabel(effectiveTermNumber)} is released to ${
          assignment.applied_count
        } schools. Their classes are set up from it by themselves. Class plans already made stay as they are.`,
      },
    },
    { status: 201 }
  );
}
