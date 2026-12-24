import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { releaseHeadline } from "@/lib/curriculum/release-plan";
import { releaseOverview } from "@/lib/server/release-overview";

export const dynamic = "force-dynamic";

async function requireTeacher() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const admin = createAdminClient() as any;
  const { data: profile } = await admin
    .from("portal_users")
    .select("id, role, school_id")
    .eq("id", user.id)
    .single();
  if (!profile || !["admin", "teacher", "school"].includes(profile.role)) return null;
  return profile;
}

// GET /api/curricula/official-status?course_id=... — the published official
// edition for a course, plus (for school-attached staff) whether their
// school currently has it adopted. Powers the "Official Curriculum" status
// banner on the Curriculum Guide page.
export async function GET(req: NextRequest) {
  const caller = await requireTeacher();
  if (!caller)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const courseId = new URL(req.url).searchParams.get("course_id");
  if (!courseId)
    return NextResponse.json(
      { error: "course_id is required" },
      { status: 400 }
    );

  const admin = createAdminClient() as any;

  const { data: release } = await admin
    .from("academic_curriculum_releases")
    .select(
      "id, title, release_number, change_summary, published_at, academic_session, effective_term_number, audience_label, grade_key"
    )
    .eq("course_id", courseId)
    .eq("status", "published")
    .order("published_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let adoption: any = null;
  if (caller.school_id) {
    const { data } = await admin
      .from("academic_curriculum_adoptions")
      .select("id, release_id, academic_session, effective_term_number")
      .eq("school_id", caller.school_id)
      .eq("course_id", courseId)
      .eq("status", "active")
      .order("effective_term_number", { ascending: false })
      .limit(1)
      .maybeSingle();
    adoption = data ?? null;
  }

  // For the office: whether what is written here has reached schools yet. The same answer
  // the release screen gives, so the two can never disagree.
  let waiting: { step: string; title: string } | null = null;
  const curriculumId = new URL(req.url).searchParams.get("curriculum_id");
  if (caller.role === "admin" && curriculumId) {
    const found = await releaseOverview(admin, { curriculumId }).catch((error) => {
      console.error("[official-status] release comparison failed:", error);
      return null;
    });
    if (found && found.overview.step !== "done")
      waiting = { step: found.overview.step, title: releaseHeadline(found.overview).title };
  }

  return NextResponse.json({
    waiting,
    release: release ?? null,
    adoption,
    is_school_scoped: !!caller.school_id,
  });
}
