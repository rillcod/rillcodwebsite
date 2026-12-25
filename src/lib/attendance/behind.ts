/**
 * Who is falling behind, worked out from the register.
 *
 * The teacher taps the names of learners who did not finish. Everything after
 * that is automatic: who to help first next time, who is two lessons behind,
 * and the message to the school. Schools rarely sign in and most have no email
 * address on file, so the message is written for WhatsApp and a person sends it.
 */
export type LessonMark = { session_id: string | null; user_id: string | null; status: string | null; needs_help?: boolean | null };

export const BEHIND_AFTER = 2;

const missed = (mark: LessonMark) => mark.status === 'absent' || mark.status === 'excused' || mark.needs_help === true;

/**
 * How many lessons in a row, up to the newest, each learner missed or did not finish.
 * Lessons where a learner has no mark are passed over: no record is not a missed lesson.
 */
export function lessonsBehind(marks: readonly LessonMark[], newestFirst: readonly string[]): Map<string, number> {
  const order = new Map(newestFirst.map((id, index) => [id, index]));
  const byLearner = new Map<string, LessonMark[]>();
  for (const mark of marks) {
    if (!mark.user_id || !mark.session_id || !order.has(mark.session_id)) continue;
    byLearner.set(mark.user_id, [...(byLearner.get(mark.user_id) ?? []), mark]);
  }
  const behind = new Map<string, number>();
  for (const [learner, list] of byLearner) {
    list.sort((a, b) => order.get(a.session_id!)! - order.get(b.session_id!)!);
    const caughtUp = list.findIndex((mark) => !missed(mark));
    const count = caughtUp === -1 ? list.length : caughtUp;
    if (count > 0) behind.set(learner, count);
  }
  return behind;
}

export function joinNames(names: readonly string[]): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The whole message to the school, ready to send. */
export function behindMessage(input: {
  names: readonly string[]; className: string;
  /** What to do at home, already in words. */
  practice?: string | null;
}): string {
  const one = input.names.length === 1;
  return [
    `Good day. This is Rillcod Technologies, about ${input.className}.`,
    `${joinNames(input.names)} ${one ? 'has' : 'have'} missed or not finished the last ${BEHIND_AFTER} lessons. Please let the ${one ? 'parent' : 'parents'} know.`,
    input.practice || '',
    `We will help ${one ? 'this learner' : 'them'} first in the next lesson. For an online catch-up lesson, reply with a day and time.`,
  ].filter(Boolean).join('\n\n');
}
