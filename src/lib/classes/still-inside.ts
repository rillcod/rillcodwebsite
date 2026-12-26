import { classifyStudentSessionStatus, shouldReplaceRosterRow } from '@/lib/academic/session-scope';

/**
 * Who is really in a class. A learner taken off the register keeps their old
 * class on their account so they can be brought back, but they are not in it.
 * The class list counts the same way, so both always agree.
 */
export function stillInside(classId: string, learnerIds: string[], register: any[]): { inside: string[]; notBack: string[] } {
  const latest = new Map<string, any>();
  for (const row of register) {
    if (row.student_id && shouldReplaceRosterRow(latest.get(row.student_id), row, classId)) latest.set(row.student_id, row);
  }
  const left = (id: string) => classifyStudentSessionStatus({ is_active: true }, latest.get(id) ?? null) === 'withdrawn';
  return { inside: learnerIds.filter((id) => !left(id)), notBack: learnerIds.filter(left) };
}
