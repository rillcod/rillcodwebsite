import { openTaughtWork } from "@/lib/academic/open-taught-week";
import { parseLiveTeachingLink } from "@/lib/live-sessions/teaching-link";

type DbClient = {
  from: (table: string) => any;
  rpc: (name: string, args: Record<string, unknown>) => Promise<{
    data: unknown;
    error: { message: string } | null;
  }>;
};

export type LiveDeliveryAutomationResult =
  | { status: "not_linked" }
  | { status: "no_student_attendance" }
  | { status: "recorded"; delivery: unknown }
  | { status: "failed"; error: string };

/**
 * Completion alone is not proof that teaching happened. Record delivery only
 * for a workspace-linked session that has at least one learner attendance row.
 */
export async function recordCompletedLiveTeaching(input: {
  db: DbClient;
  liveSessionId: string;
  notes: unknown;
  actorId: string;
}): Promise<LiveDeliveryAutomationResult> {
  const link = parseLiveTeachingLink(input.notes);
  if (!link) return { status: "not_linked" };

  const { data: attendance, error: attendanceError } = await input.db
    .from("live_session_attendance")
    .select(
      "portal_user_id,portal_users!live_session_attendance_portal_user_id_fkey(role)"
    )
    .eq("session_id", input.liveSessionId);
  if (attendanceError) {
    return { status: "failed", error: attendanceError.message };
  }

  const hasStudent = (attendance ?? []).some((row: any) => {
    const person = Array.isArray(row.portal_users)
      ? row.portal_users[0]
      : row.portal_users;
    return person?.role === "student";
  });
  if (!hasStudent) return { status: "no_student_attendance" };

  const { data, error } = await input.db.rpc("record_class_lesson_delivery", {
    p_lesson_plan_id: link.lessonPlanId,
    p_week_number: link.week,
    p_lesson_id: link.lessonId,
    p_status: "delivered",
    p_actor_id: input.actorId,
    p_notes: `Automatically recorded from completed live session ${input.liveSessionId}`,
    p_class_session_id: null,
    p_session_number: link.session,
  });
  if (error) return { status: "failed", error: error.message };
  await openTaughtWork(input.db, link.lessonPlanId, [{ week: link.week, session: link.session }]);
  return { status: "recorded", delivery: data };
}
