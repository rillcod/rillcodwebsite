/**
 * Order-independent, typo-tolerant student search matcher.
 *
 * - Matches multi-word names in ANY order ("Chinedu Okafor" matches "Okafor, Chinedu Emmanuel").
 * - Allows a 1-character typo on words of length >= 4 ("Chinedo" matches "Chinedu").
 * - Also checks email, grade, and current class name.
 */

/** "Ọlá" and "ola" are the same name to someone typing in a hurry. */
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function normalizeTokens(text: string): string[] {
  return plain(text)
    .replace(/[^a-z0-9\s@._-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** Fast O(n) check for Levenshtein distance <= 1 (insert, delete, substitute, or adjacent swap). */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;

  // Adjacent transposition (e.g. "chinedu" vs "chiendu")
  if (la === lb) {
    let diff = 0;
    for (let i = 0; i < la; i++) {
      if (a[i] !== b[i]) {
        if (i + 1 < la && a[i] === b[i + 1] && a[i + 1] === b[i]) {
          i += 1;
          diff += 1;
        } else {
          diff += 1;
        }
        if (diff > 1) return false;
      }
    }
    return diff <= 1;
  }

  // Single insert or delete
  const [shorter, longer] = la < lb ? [a, b] : [b, a];
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i += 1;
      j += 1;
    } else {
      if (skipped) return false;
      skipped = true;
      j += 1;
    }
  }
  return true;
}

export function matchesStudentQuery(
  student: {
    full_name?: string | null;
    email?: string | null;
    grade?: string | null;
    section_class?: string | null;
    current_class_name?: string | null;
    sister_school_name?: string | null;
  },
  rawQuery: string,
): boolean {
  const q = plain(rawQuery.trim());
  if (!q) return true;

  const haystackRaw = plain([
    student.full_name,
    student.email,
    student.grade,
    student.section_class,
    student.current_class_name,
    student.sister_school_name,
  ]
    .filter(Boolean)
    .join(' '));

  if (haystackRaw.includes(q)) return true;

  const queryTokens = normalizeTokens(q);
  if (queryTokens.length === 0) return true;
  const targetTokens = normalizeTokens(haystackRaw);
  if (targetTokens.length === 0) return false;
  // "JSS 1" is also written "JSS1".
  targetTokens.push(...targetTokens.slice(1).flatMap((tt, i) => (/^\d+$/.test(tt) && /^[a-z]+$/.test(targetTokens[i]) ? [targetTokens[i] + tt] : [])));

  return queryTokens.every((qt) =>
    targetTokens.some((tt) => {
      // A grade must be that grade: "jss1" is not JSS 2, and "ss1" is not JSS 1.
      if (/^[a-z]{1,8}\d{1,2}$/.test(qt)) return tt.startsWith(qt);
      if (tt.includes(qt) || (tt.length >= 3 && qt.includes(tt))) return true;
      if (qt.length >= 4 && tt.length >= 4) {
        // Check prefix fuzzy match (e.g. typing "chinedo" against "chinedu")
        if (withinOneEdit(qt, tt)) return true;
        if (tt.length > qt.length && withinOneEdit(qt, tt.slice(0, qt.length))) return true;
      }
      return false;
    }),
  );
}

/** The people a teacher most likely means come first: names that start with what was typed, then the rest. */
export function searchPeople<T extends { name: string; note?: string; email?: string }>(rows: T[], query: string): T[] {
  const q = plain(query.trim());
  if (!q) return rows;
  const first = q.split(/\s+/)[0];
  const rank = (row: T) => {
    const name = plain(row.name);
    return name.startsWith(q) ? 0 : name.split(/\s+/).some((word) => word.startsWith(first)) ? 1 : name.includes(first) ? 2 : 3;
  };
  return rows
    .filter((row) => matchesStudentQuery({ full_name: row.name, email: row.email, current_class_name: row.note }, query))
    .map((row, at) => ({ row, at, rank: rank(row) }))
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .map(({ row }) => row);
}
