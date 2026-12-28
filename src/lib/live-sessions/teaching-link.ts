import { normalizeMeetingSession } from "@/lib/academic/session-identity";

export type LiveTeachingLink = {
  classId: string;
  courseId: string;
  lessonPlanId: string;
  lessonId: string | null;
  week: number;
  session: number;
};

export function parseLiveTeachingLink(notes: unknown): LiveTeachingLink | null {
  if (typeof notes !== "string" || !notes.trim()) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(notes) as Record<string, unknown>;
  } catch {
    return null;
  }

  const classId =
    typeof parsed.class_id === "string" ? parsed.class_id.trim() : "";
  const courseId =
    typeof parsed.course_id === "string" ? parsed.course_id.trim() : "";
  const lessonPlanId =
    typeof parsed.lesson_plan_id === "string"
      ? parsed.lesson_plan_id.trim()
      : "";
  const lessonId =
    typeof parsed.lesson_id === "string" && parsed.lesson_id.trim()
      ? parsed.lesson_id.trim()
      : null;
  const week = Number(parsed.week);
  if (
    !classId ||
    !courseId ||
    !lessonPlanId ||
    !Number.isInteger(week) ||
    week < 1 ||
    week > 53
  ) {
    return null;
  }

  return {
    classId,
    courseId,
    lessonPlanId,
    lessonId,
    week,
    session: normalizeMeetingSession(parsed.session) ?? 1,
  };
}

/** The class week a live class belongs to is saved with its notes. People only see and type the words. */
export function splitLiveNotes(notes: unknown): { link: string | null; text: string } {
  const saved = typeof notes === "string" ? notes : "";
  if (!parseLiveTeachingLink(saved)) return { link: null, text: saved };
  const { text, ...link } = JSON.parse(saved) as Record<string, unknown>;
  return { link: JSON.stringify(link), text: typeof text === "string" ? text : "" };
}

export function joinLiveNotes(link: string | null | undefined, text: string): string | null {
  const words = text.trim();
  if (!link) return words || null;
  return JSON.stringify({ ...JSON.parse(link), ...(words ? { text: words } : {}) });
}
