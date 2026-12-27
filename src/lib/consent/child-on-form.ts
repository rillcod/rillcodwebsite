import { cleanStudentName } from '@/lib/students/clean-name';
import { nameWords, oneSlip, rankLearners } from '@/lib/students/learner-match';

/**
 * What a consent form may say about a child we already have.
 *
 * The parent is right about the child's name and gender, so the form corrects them.
 * Class and grade are ours: a form can be a year old and the learner has moved up since.
 * Nothing is taken from a line that names a different child, so a brother is never renamed.
 */
export type ChildOnForm = { name: string; gender: string; age: string; dob: string; className: string };

export function childOnForm(responseData: Record<string, unknown> | null | undefined, index: number): ChildOnForm {
  const rd = responseData ?? {};
  const row = (Array.isArray(rd.children) ? (rd.children as Array<Record<string, unknown>>)[index] : null) ?? {};
  // The single-child answers describe the first child only, never a brother or sister.
  const say = (key: string) => String(row[key] ?? '').trim() || (index === 0 ? String(rd[`child_${key}`] ?? '').trim() : '');
  return { name: say('name'), gender: say('gender'), age: say('age'), dob: say('dob'), className: say('class') };
}

/** Every word of the shorter name is in the longer one, allowing one slip in spelling. */
export function sameChild(formName: string, learnerName: string | null | undefined): boolean {
  const [best] = rankLearners(formName, [{ id: '', full_name: learnerName ?? '' }]);
  return Boolean(best) && best.level !== 'maybe' && best.reason !== 'Initial fits this name';
}

const sameLetters = (a: string, b: string) => [...a].sort().join('') === [...b].sort().join('');

/** The name to save, or null when ours is already as good. A name is never made shorter. */
export function correctedName(formName: string, ourName: string | null | undefined): string | null {
  const theirs = nameWords(formName);
  const ours = nameWords(ourName);
  if (theirs.length < 2 || theirs.length < ours.length || !sameChild(formName, ourName)) return null;
  if (theirs.length > ours.length) return cleanStudentName(formName);
  // Same number of words: keep our order and take only the spelling. Two letters
  // changing places is a typing mistake, so that one stays ours.
  const spelt = ours.map((word) => (theirs.includes(word) ? word
    : theirs.find((t) => !ours.includes(t) && oneSlip(t, word) && !sameLetters(t, word)) ?? word));
  return spelt.join(' ') === ours.join(' ') ? null : cleanStudentName(spelt.join(' '));
}

const joined = (name: string | null | undefined) => nameWords(name).join('');

/** Which learner each line of the form is about. A line that fits nobody, or two people, is left out. */
export function slotsForChildren(
  names: readonly string[],
  children: ReadonlyArray<{ id: string; full_name: string | null }>,
): Map<number, string> {
  const slots = new Map<number, string>();
  const used = new Set<string>();
  const inside = (a: string, b: string) => Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a));
  const sharesTwo = (a: string, b: string | null) => {
    const other = nameWords(b);
    return nameWords(a).filter((w) => other.some((o) => oneSlip(w, o))).length >= 2;
  };
  const tests: Array<(name: string, child: string | null) => boolean> = [
    sameChild,
    (name, child) => inside(joined(name), joined(child)),
    sharesTwo,
  ];
  for (const fits of tests) {
    names.forEach((name, index) => {
      if (slots.has(index) || !name.trim()) return;
      const left = children.filter((c) => !used.has(c.id) && fits(name, c.full_name));
      if (left.length !== 1) return;
      slots.set(index, left[0].id);
      used.add(left[0].id);
    });
  }
  return slots;
}
