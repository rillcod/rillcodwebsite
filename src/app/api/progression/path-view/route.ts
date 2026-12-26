import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { learnerCourses } from "@/lib/server/learner-courses";

export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const admin = createAdminClient() as any;
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: profile } = await supabase
    .from("portal_users")
    .select("id, role, email")
    .eq("id", user.id)
    .single();
  if (
    !profile ||
    !["student", "parent", "teacher", "admin", "school"].includes(
      profile.role ?? ""
    )
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(req.url);
  const childId = url.searchParams.get("child_id");
  const studentId = url.searchParams.get("student_id");

  let targetStudentIds: string[] = [];
  let childOptions: Array<{
    id: string;
    full_name: string;
    user_id: string | null;
  }> = [];

  if (profile.role === "student") {
    targetStudentIds = [profile.id];
  } else if (profile.role === "parent") {
    const parentEmail = String(profile.email ?? "")
      .trim()
      .toLowerCase();
    let linkedIds: string[] = [];
    try {
      const { data: links } = await admin
        .from("parent_student_links")
        .select("student_id")
        .eq("parent_id", profile.id);
      linkedIds = (links ?? [])
        .map((x: { student_id: string }) => x.student_id)
        .filter(Boolean);
    } catch {
      linkedIds = [];
    }

    let q = admin
      .from("students")
      .select("id, full_name, user_id, parent_email")
      .order("full_name", { ascending: true });
    if (parentEmail && linkedIds.length > 0) {
      q = q.or(
        `parent_email.ilike.${parentEmail},id.in.(${linkedIds.join(",")})`
      );
    } else if (parentEmail) {
      q = q.ilike("parent_email", parentEmail);
    } else if (linkedIds.length > 0) {
      q = q.in("id", linkedIds);
    } else {
      return NextResponse.json({ data: { children: [], paths: [] } });
    }
    const { data: children } = await q;
    childOptions = (children ?? []).map((c: any) => ({
      id: c.id,
      full_name: c.full_name,
      user_id: c.user_id,
    }));
    const filtered = childId
      ? childOptions.filter((c) => c.id === childId)
      : childOptions;
    targetStudentIds = filtered
      .map((c) => c.user_id)
      .filter(Boolean) as string[];
  } else {
    if (!studentId) {
      return NextResponse.json(
        { error: "student_id is required for staff view" },
        { status: 400 }
      );
    }
    targetStudentIds = [studentId];
  }

  if (targetStudentIds.length === 0) {
    return NextResponse.json({ data: { children: childOptions, paths: [] } });
  }

  try {
    const paths = await learnerCourses(admin, targetStudentIds);
    return NextResponse.json({ data: { role: profile.role, children: childOptions, paths } });
  } catch (error) {
    console.error("[path-view]", error);
    return NextResponse.json({ error: "Progress could not be loaded. Please try again." }, { status: 500 });
  }
}
