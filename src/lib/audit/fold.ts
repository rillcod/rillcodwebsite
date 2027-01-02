import { changeOf } from './changes';
import { formatAuditDetail, type AuditLike } from './humanize';

type Line = AuditLike & { id: string; created_at: string; about_school?: string | null; };
export type Folded<T> = T & { /** The other lines of the same piece of work, newest first. */ more?: T[] };

const SITTING = 30 * 60_000, ONE_PRESS = 10_000;
/** One press that saves a line for each child. */
const EACH_CHILD = new Set(['student_direct_claimed_to_class', 'student_reinstated_to_class']);
const bySelf = (l: Line) => changeOf(l.action) !== null;

/**
 * One press of a button can save many lines: one for each child, or one for each list it touched.
 * They are shown as one line with the rest inside it, led by the line that says most. Nothing is dropped.
 */
export function foldLines<T extends Line>(lines: readonly T[]): Array<Folded<T>> {
  const piles: Array<{ lines: T[]; last: number }> = [];
  for (const line of lines) {
    const at = Date.parse(line.created_at);
    const pile = piles.find((p) => {
      const first = p.lines[0], gap = p.last - at;
      if ((first.user_id ?? '') !== (line.user_id ?? '')) return false;
      if (EACH_CHILD.has(line.action) && p.lines.some((l) => l.action === line.action && l.new_values?.to_class_id === line.new_values?.to_class_id)) return gap <= SITTING;
      if (gap > ONE_PRESS || (!bySelf(line) && !p.lines.every(bySelf))) return false;
      const school = p.lines.find((l) => l.about_school)?.about_school;
      return !school || !line.about_school || school === line.about_school;
    });
    if (pile) { pile.lines.push(line); pile.last = Math.min(pile.last, at); } else piles.push({ lines: [line], last: at });
  }
  return piles.map(({ lines: [...all] }) => {
    const lead = all.find((l) => !bySelf(l)) ?? all.reduce((a, b) => (Number(b.new_values?.rows ?? 1) > Number(a.new_values?.rows ?? 1) ? b : a));
    const more = all.filter((l) => l !== lead);
    return { ...lead, ...(more.length && { more }) };
  });
}

/** What a line says on the screen: the children by name, then the details. */
export function sayLine(line: Folded<Line>): string | null {
  const names = learnerNames(line), detail = formatAuditDetail(line);
  return [names.length > 1 ? `${names.length} learners: ${names.join(', ')}` : names[0], detail].filter(Boolean).join('. ') || null;
}

/** The children a line is about, each once. */
export const learnerNames = (line: Folded<Line>): string[] =>
  [...new Set([line, ...(line.more ?? [])].filter((l) => EACH_CHILD.has(l.action)).map((l) => String(l.new_values?.student_name ?? '').trim() || l.about?.learner || '').filter(Boolean))];
