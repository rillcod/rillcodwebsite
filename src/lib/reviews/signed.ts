/** The own words of a parent or a learner on our website. They agreed, then the office said yes. Nothing else can be shown. */
export type Review = { id: string; by: 'parent' | 'learner'; /** A parent's first name, or a learner's class level. */ name: string; rating: number | null; words: string; when: string };
export const MOST_WORDS = 600;

/** Only the first name, and never a title on its own. */
export function firstName(full: string | null | undefined): string {
  const parts = (full ?? '').trim().split(/\s+/).filter((w) => !/^(mr|mrs|ms|miss|dr|prof|pastor|rev|engr|barr|chief|alhaji|alhaja|sir|lady|parent)\.?$/i.test(w));
  return (parts[0] ?? '').replace(/[^\p{L}'’-]/gu, '').slice(0, 40);
}

/** Who may be shown, and as whom. Staff and schools cannot review us. */
export const REVIEWERS: Record<string, 'parent' | 'learner'> = { parent: 'parent', student: 'learner' };

/** "JSS 2", "Basic 4". Anything that is not plainly a class level is left out, because it could say who the child is. */
export function learnerLabel(grade: string | null | undefined): string {
  const found = /\b(nursery|basic|primary|jss|ss|sss)\s*([1-6])\b/i.exec(grade ?? '');
  if (!found) return 'Rillcod learner';
  const level = found[1].toLowerCase();
  return `${level.length <= 3 ? level.toUpperCase() : level[0].toUpperCase() + level.slice(1)} ${found[2]}`;
}

/** Does a learner's text carry their own name? It must be cut out before it goes public. */
export function carriesName(words: string, fullName: string | null | undefined): boolean {
  const said = new Set(words.toLowerCase().split(/[^\p{L}]+/u));
  return (fullName ?? '').toLowerCase().split(/[^\p{L}]+/u).some((part) => part.length > 2 && said.has(part));
}

/** "Testa, parent" or "Learner, JSS 2". */
export const signed = (r: Pick<Review, 'by' | 'name'>) => (r.by === 'parent' ? `${r.name}, parent` : r.name === 'Rillcod learner' ? r.name : `Learner, ${r.name}`);

const plain = (s: string) => s.replace(/\s+/g, ' ').trim();
/** The office may cut a review shorter, for a child's name or for length, and marks the cut with "…". It may not change a word. */
export function wordsProblem(original: string, shown: string): string | null {
  const words = plain(shown);
  if (!words) return 'Leave some of their words in.';
  if (words.length > MOST_WORDS) return `Please cut it to ${MOST_WORDS} letters or fewer.`;
  const from = plain(original);
  let at = 0;
  for (const piece of words.split(/…|\.\.\./).map(plain).filter(Boolean)) {
    const found = from.indexOf(piece, at);
    if (found < 0) return 'You can cut words out and put … in their place, but the words must stay theirs.';
    at = found + piece.length;
  }
  return null;
}
