import { nameTokenKey } from './extract-finance-rows';

/** A learner this school already has, from the portal or from a list saved earlier. */
export interface KnownLearner {
  id: string | null;
  name: string;
  class_label: string;
  /** The session the class belongs to. A class from another session is never copied. */
  year: string;
}

export interface FillableRow {
  uid: string;
  student_name: string;
  class_label: string;
  academic_year: string;
  student_id?: string | null;
  on_system?: boolean;
  /** Someone the school has with almost the same name. A person says yes or no. */
  near?: { id: string | null; name: string; class_label: string };
}

/** Letters to change to turn one word into another, stopping once it is more than `most`. */
function lettersApart(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    if (Math.min(...next) > most) return most + 1;
    row = next;
  }
  return row[b.length];
}

/** One slip in a long word, or the same name with a middle name left out. */
export function isNearName(a: string, b: string): boolean {
  if (!a || !b || a === b) return false;
  const x = a.split(' ');
  const y = b.split(' ');
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length < 2) return false;
  if (short.length < long.length) return short.every((w) => long.includes(w));
  const different = short.filter((w) => !long.includes(w));
  const other = long.filter((w) => !short.includes(w));
  return different.length === 1 && other.length === 1
    && Math.min(different[0].length, other[0].length) >= 4
    && lettersApart(different[0], other[0], 1) <= 1;
}

/**
 * Uses what the school already has: joins a row to its learner when the name is the same, fills an
 * empty class from the same session, and points out names that are nearly the same. It never changes
 * anything that was written on the paper.
 */
export function fillFromKnown<T extends FillableRow>(rows: T[], known: KnownLearner[]): { rows: T[]; linked: number; classes: number } {
  const byName = new Map<string, KnownLearner[]>();
  for (const k of known) {
    const key = nameTokenKey(k.name);
    if (key) byName.set(key, [...(byName.get(key) ?? []), k]);
  }
  const written = new Set(rows.map((r) => nameTokenKey(r.student_name)));
  let linked = 0;
  let classes = 0;

  const filled = rows.map((row) => {
    const key = nameTokenKey(row.student_name);
    if (!key) return row;
    const same = byName.get(key) ?? [];
    if (same.length > 0) {
      const next = { ...row };
      const ids = [...new Set(same.map((k) => k.id).filter((id): id is string => Boolean(id)))];
      // Two learners with one name: the system cannot tell which, so it does not choose.
      if (!row.student_id && ids.length === 1) {
        next.student_id = ids[0];
        next.on_system = true;
        linked++;
      }
      const seen = [...new Set(same.filter((k) => k.year === row.academic_year && k.class_label).map((k) => k.class_label))];
      if (!row.class_label && ids.length < 2 && seen.length === 1) {
        next.class_label = seen[0];
        classes++;
      }
      return next;
    }
    const near = [...byName.entries()].filter(([k]) => !written.has(k) && isNearName(key, k));
    if (near.length !== 1) return row;
    const [, people] = near[0];
    if (new Set(people.map((p) => p.id).filter(Boolean)).size > 1) return row;
    const person = people.find((p) => p.id) ?? people[0];
    const cls = people.find((p) => p.year === row.academic_year && p.class_label)?.class_label ?? '';
    return { ...row, near: { id: person.id, name: person.name, class_label: cls } };
  });
  return { rows: filled, linked, classes };
}
