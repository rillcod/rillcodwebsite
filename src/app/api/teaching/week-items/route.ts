import { NextRequest, NextResponse } from "next/server";
import { getTeacherSchoolIds } from "@/lib/auth-utils";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { buildTeachingWeekRows } from "@/lib/academic/teaching-workspace";

export const dynamic = "force-dynamic";

const TABLES = { lesson: "lessons", assignment: "assignments", cards: "flashcard_decks" } as const;
const one = (value: any) => (Array.isArray(value) ? value[0] : value) ?? null;

/**
 * The week a lesson, assignment, project or card deck belongs to, and the other items of that week.
 * A register or a live class already knows its week: kind=plan&id=<plan>&week=&session=.
 */
export async function GET(req: NextRequest) {
  const auth = await createClient();
  const { data: { user } } = await auth.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const asked = new URL(req.url).searchParams;
  const kind = asked.get("kind") as keyof typeof TABLES;
  const id = asked.get("id") ?? "";
  const byPlan = asked.get("kind") === "plan";
  if ((!byPlan && !TABLES[kind]) || !id) return NextResponse.json({ error: "Say which item." }, { status: 400 });

  const db: any = createAdminClient();
  const [{ data: actor }, { data: item, error }] = await Promise.all([
    db.from("portal_users").select("id,role,school_id").eq("id", user.id).maybeSingle(),
    byPlan
      ? Promise.resolve({ data: { lesson_plan_id: id, curriculum_week_number: Number(asked.get("week")), session_number: Number(asked.get("session")) || 1 }, error: null })
      : db.from(TABLES[kind]).select("*").eq("id", id).maybeSingle(),
  ]);
  if (!["admin", "teacher", "school"].includes(actor?.role)) return NextResponse.json({ error: "Staff access required" }, { status: 403 });
  if (error) return NextResponse.json({ error: "The week could not be read." }, { status: 503 });
  if (!item) return NextResponse.json({ data: null });

  // Cards made from a lesson may only know the lesson.
  const home = !item.lesson_plan_id && item.lesson_id
    ? (await db.from("lessons").select("lesson_plan_id,curriculum_week_number,session_number,metadata").eq("id", item.lesson_id).maybeSingle()).data
    : item;
  const week = Number(home?.curriculum_week_number ?? home?.metadata?.week_number ?? home?.metadata?.week);
  if (!home?.lesson_plan_id || !Number.isInteger(week) || week < 1) return NextResponse.json({ data: null });

  const { data: plan } = await db.from("lesson_plans")
    .select("id,course_id,plan_data,classes!lesson_plans_class_id_fkey(id,name,school_id,teacher_id,program_id)").eq("id", home.lesson_plan_id).maybeSingle();
  const klass = one(plan?.classes);
  if (!klass) return NextResponse.json({ data: null });
  const allowed = actor.role === "admin"
    || (actor.role === "school" && klass.school_id === actor.school_id)
    || (actor.role === "teacher" && klass.teacher_id === actor.id && (await getTeacherSchoolIds(actor.id, actor.school_id)).includes(klass.school_id));
  if (!allowed) return NextResponse.json({ data: null });

  const { data: lessons } = await db.from("lessons")
    .select("id,title,description,content_layout,status,session_number,curriculum_week_number,lesson_plan_id,metadata")
    .eq("lesson_plan_id", plan.id).eq("curriculum_week_number", week);
  const lessonIds = (lessons ?? []).map((lesson: any) => lesson.id);
  const own = [`and(lesson_plan_id.eq.${plan.id},curriculum_week_number.eq.${week})`, ...(lessonIds.length ? [`lesson_id.in.(${lessonIds.join(",")})`] : [])].join(",");
  const [assignments, slides, decks] = await Promise.all([
    db.from("assignments").select("id,title,is_active,lesson_id,curriculum_week_number,session_number,metadata,assignment_type").or(own).order("created_at", { ascending: false }),
    db.from("lesson_materials").select("id,title,lesson_id,curriculum_week_number,session_number,is_public").or(own).eq("file_type", "slide-deck").order("created_at", { ascending: false }),
    db.from("flashcard_decks").select("id,title,lesson_id,curriculum_week_number,session_number,is_public").or(own).order("created_at", { ascending: false }),
  ]);
  const isProject = (row: any) => row.assignment_type === "project" && row.metadata?.source !== "week-ai-generator";
  const saved = (Array.isArray(plan.plan_data?.weeks) ? plan.plan_data.weeks : []).find((row: any) => Number(row.week) === week);
  const session = Number(home.session_number ?? home.metadata?.session_number ?? home.metadata?.session) || null;
  const sessions = [...new Set([session, ...(lessons ?? []).map((lesson: any) => Number(lesson.session_number) || null)])];
  const rows = buildTeachingWeekRows({
    planWeeks: sessions.map((number) => ({ ...saved, week, session: number, session_number: number })),
    lessons, assignments: (assignments.data ?? []).filter((row: any) => !isProject(row)), projects: (assignments.data ?? []).filter(isProject),
    slideDecks: slides.data, flashcardDecks: decks.data, exams: [], deliveries: [],
  });
  const row = rows.find((entry) => [entry.lesson, entry.assignment, entry.project, entry.flashcardDeck].some((found) => found?.id === id))
    ?? rows.find((entry) => entry.session === session) ?? rows[0];

  // Who has opened and finished the lesson, so nobody has to ask the class.
  let progress: { total: number; started: number; finished: number } | null = null;
  if (row.lesson && row.visibility.lesson === "live") {
    const { data: learners } = await db.from("portal_users").select("id").eq("class_id", klass.id).eq("role", "student").eq("is_active", true);
    const ids = (learners ?? []).map((learner: any) => learner.id);
    const { data: done } = ids.length
      ? await db.from("lesson_progress").select("portal_user_id,completed_at").eq("lesson_id", row.lesson.id).in("portal_user_id", ids)
      : { data: [] };
    const finished = (done ?? []).filter((entry: any) => entry.completed_at).length;
    progress = { total: ids.length, finished, started: (done ?? []).length - finished };
  }

  return NextResponse.json({
    data: {
      classId: klass.id, className: klass.name, schoolId: klass.school_id, programId: klass.program_id, courseId: plan.course_id, planId: plan.id,
      week, session: row.session, topic: row.topic,
      lesson: row.lesson?.id ?? null, slides: Boolean(row.slideDeck), cards: row.flashcardDeck?.id ?? null, assignment: row.assignment?.id ?? null, project: row.project?.id ?? null,
      waiting: row.visibilitySummary.heldCount, shared: row.visibilitySummary.liveCount > 0, progress,
    },
  });
}
