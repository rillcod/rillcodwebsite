import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireGovernanceActor } from "@/lib/curriculum/governance-server";
import { validateSourceMetadata } from "@/lib/curriculum/governance";
import { autoReleaseState, holdRelease } from "@/lib/server/auto-release";
import { RELEASE_SOURCE, releaseCurriculum } from "@/lib/server/release-curriculum";
import { releaseOverview } from "@/lib/server/release-overview";
import { runAcademicQualityEngine } from "@/lib/qa/academicQualityEngine";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const actor = await requireGovernanceActor();
  if (!actor)
    return NextResponse.json(
      { error: "Staff access required." },
      { status: 401 }
    );
  if (actor.role !== "admin") {
    return NextResponse.json({
      data: {
        is_admin: false,
        message:
          "The Academic Office manages official curriculum direction. Your class workspace shows what to teach and lets you customise delivery.",
      },
    });
  }
  const db: any = createAdminClient();
  const params = new URL(req.url).searchParams;
  const curriculumId = params.get("curriculum_id");
  if (curriculumId) {
    // One curriculum: what releasing it would do, and whether it is good enough to release.
    try {
      const found = await releaseOverview(db, {
        curriculumId,
        session: params.get("session"),
        term: Number(params.get("term")) || null,
      });
      if (!found)
        return NextResponse.json(
          { error: "Choose the main curriculum, not a school copy." },
          { status: 404 }
        );
      const quality = runAcademicQualityEngine(found.content, {
        sourceMetadata: RELEASE_SOURCE,
        academicSession: found.overview.session,
        audienceLabel: params.get("audience") || "All assigned learner levels",
      });
      const auto = await autoReleaseState(db, found, quality);
      return NextResponse.json({ data: { overview: found.overview, quality, auto } });
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "The curriculum could not be compared.",
        },
        { status: 500 }
      );
    }
  }
  const [{ data: curricula }, { data: editions }, { count: suggestions }] =
    await Promise.all([
      db
        .from("course_curricula")
        .select("id, course_id, updated_at, courses(title, programs(name))")
        .is("school_id", null)
        .order("updated_at", { ascending: false }),
      db
        .from("academic_curriculum_releases")
        .select(
          "id, course_id, source_curriculum_id, content_hash, title, change_summary, status, academic_session, effective_term_number, grade_key, audience_label, quality_status, quality_report, published_at, source_metadata, courses(title, programs(name))"
        )
        .order("published_at", { ascending: false }),
      db
        .from("academic_curriculum_proposals")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
    ]);
  return NextResponse.json({
    data: {
      is_admin: true,
      curriculum_drafts: curricula ?? [],
      official_directions: editions ?? [],
      suggestions_waiting: suggestions ?? 0,
    },
  });
}

export async function POST(req: NextRequest) {
  const actor = await requireGovernanceActor();
  if (!actor)
    return NextResponse.json(
      { error: "Staff access required." },
      { status: 401 }
    );
  if (actor.role !== "admin") {
    return NextResponse.json(
      {
        error:
          "Only the Academic Office can publish an official academic direction.",
      },
      { status: 403 }
    );
  }
  const body = await req.json().catch(() => ({}));
  const curriculumId =
    typeof body.curriculum_id === "string" ? body.curriculum_id : "";
  const academicSession =
    typeof body.academic_session === "string"
      ? body.academic_session.trim()
      : "";
  const audienceLabel =
    typeof body.audience_label === "string" ? body.audience_label.trim() : "";
  const gradeKey =
    typeof body.grade_key === "string" ? body.grade_key.trim() : "";
  const effectiveTermNumber = [1, 2, 3].includes(
    Number(body.effective_term_number)
  )
    ? Number(body.effective_term_number)
    : 1;
  const changeSummary =
    typeof body.change_summary === "string" ? body.change_summary.trim() : "";
  if (!curriculumId || !academicSession || !audienceLabel || !changeSummary) {
    return NextResponse.json(
      {
        error:
          "Choose a curriculum and add the academic session, learner level, and a short explanation of what changed.",
      },
      { status: 400 }
    );
  }
  const sourceCheck = validateSourceMetadata(body.source_metadata);
  if (!sourceCheck.ok)
    return NextResponse.json({ error: sourceCheck.error }, { status: 400 });

  const done = await releaseCurriculum(createAdminClient(), {
    curriculumId, academicSession, audienceLabel, gradeKey, effectiveTermNumber, changeSummary,
    source: sourceCheck.source, actorId: actor.id,
  });
  return NextResponse.json(done.body, { status: done.status });
}

/** Hold a course back, or let it go out by itself again. */
export async function PATCH(req: NextRequest) {
  const actor = await requireGovernanceActor();
  if (actor?.role !== "admin")
    return NextResponse.json({ error: "Only the Academic Office can change this." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  if (typeof body.curriculum_id !== "string" || typeof body.held !== "boolean")
    return NextResponse.json({ error: "Choose a curriculum first." }, { status: 400 });
  try {
    await holdRelease(createAdminClient(), body.curriculum_id, body.held);
    return NextResponse.json({ data: { held: body.held } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "This could not be saved." }, { status: 500 });
  }
}
