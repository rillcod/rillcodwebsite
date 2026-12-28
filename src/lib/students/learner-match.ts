import { cleanStudentName, duplicateNameKey } from '@/lib/students/clean-name';

/**
 * One rule for "is this the same learner?", shared by pass-around, paste and adopt.
 *
 *   sure   — safe to link without asking
 *   likely — show it first, but a person must agree
 *   maybe  — only a search suggestion
 */
export type MatchLevel = 'sure' | 'likely' | 'maybe';
export type LearnerLike = { id: string; full_name: string | null; parent_phone?: string | null };
export type LearnerMatch<T extends LearnerLike> = { learner: T; level: MatchLevel; reason: string; score: number; /** Every word is spelt the same; one name is just longer. */ sameWords: boolean };

export const nameWords = (raw: string | null | undefined): string[] =>
  cleanStudentName(raw).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter((w) => w && !/^\d+$/.test(w));

/** Last ten digits, so 0803…, +234803… and 803… are the same number. */
export function phoneKey(raw: string | null | undefined): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

export function oneSlip(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  const swapped = a.length === b.length && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  return swapped || a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}

/** Two spellings of one word, as when a name is copied from handwriting: Delison and Deuson, Onyenze and Orgenze. */
export function misread(a: string, b: string): boolean {
  if (oneSlip(a, b)) return true;
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 2) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] <= 2;
}

/** How many names of the child on the form are on our learner too. A double surname like Kevwe-Madago is one name. */
export function sharedNames(formName: string, ourName: string | null | undefined): number {
  const left = nameWords(ourName);
  return formName.split(/\s+/).filter((part) => nameWords(part).filter((word) => {
    const at = left.findIndex((w) => misread(word, w));
    if (at >= 0) left.splice(at, 1);
    return at >= 0;
  }).length > 0).length;
}

/** Pairs every word of the shorter name with its own word in the longer one. */
function pairUp(a: string[], b: string[]): { paired: number; short: number; slips: number; initials: number } {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const left = [...long];
  let paired = 0; let slips = 0; let initials = 0;
  const take = (test: (x: string, y: string) => boolean, rest: string[], onHit: () => void) => rest.filter((w) => {
    const at = left.findIndex((x) => test(w, x));
    if (at < 0) return true;
    left.splice(at, 1); paired += 1; onHit();
    return false;
  });
  let rest = take((x, y) => x === y, short, () => undefined);
  rest = take(oneSlip, rest, () => { slips += 1; });
  take((x, y) => (x.length === 1 || y.length === 1) && x[0] === y[0], rest, () => { initials += 1; });
  return { paired, short: short.length, slips, initials };
}

/** One word is the other with more in front: Damilare and Oluwadamilare. */
const longForm = (a: string, b: string) => {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 5 && long.length > short.length && long.endsWith(short);
};

/** Every word has a partner once handwriting and long forms are allowed for. Only ever a reason to ask. */
function looksAlike(a: string[], b: string[]): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const left = [...long];
  return short.length >= 2 && [(x: string, y: string) => x === y, misread, longForm].reduce<string[]>((rest, test) => rest.filter((w) => {
    const at = left.findIndex((x) => test(w, x));
    if (at < 0) return true;
    left.splice(at, 1);
    return false;
  }), short).length === 0;
}

/** Best first. `phone` is optional extra proof; it never links two different names. */
export function rankLearners<T extends LearnerLike>(
  typed: string,
  pool: readonly T[],
  options: { phone?: string | null; limit?: number; /** Also offer badly copied spellings. For adding learners, where a person answers. */ lookalikes?: boolean } = {},
): Array<LearnerMatch<T>> {
  const q = nameWords(typed);
  if (q.join('').length < 2) return [];
  const key = duplicateNameKey(typed);
  const phone = phoneKey(options.phone);
  const found: Array<LearnerMatch<T>> = [];

  for (const learner of pool) {
    const w = nameWords(learner.full_name);
    if (!w.length) continue;
    const samePhone = Boolean(phone) && phoneKey(learner.parent_phone) === phone;
    const add = (level: MatchLevel, reason: string, score: number, sameWords = false) =>
      found.push({ learner, level, reason: samePhone && level !== 'sure' ? `${reason} · same parent phone` : reason, score: score + (samePhone ? 6 : 0), sameWords });

    if (q.length >= 2 && duplicateNameKey(learner.full_name) === key) { add('sure', 'Same name', 100, true); continue; }
    const { paired, short, slips, initials } = pairUp(q, w);
    // Every word of the shorter name is in the longer one. A different surname or
    // middle name fails here, which is what keeps brothers and sisters apart.
    if (short >= 2 && paired === short) {
      const extra = q.length !== w.length;
      if (samePhone && !initials) add('sure', 'Same name and parent phone', 96);
      else if (initials) add('likely', 'Initial fits this name', 74);
      else if (slips) add('likely', extra ? 'Spelling differs and one name is missing' : 'Spelling differs slightly', extra ? 78 : 88);
      else add('likely', 'Same name, one has an extra name', 86, true);
      continue;
    }
    if (options.lookalikes && looksAlike(q, w)) { add('likely', 'Spelling differs, may be the same child', 70); continue; }
    // Still typing: each word starts a word in the name.
    const name = w.join(' ');
    if (q.every((x) => w.some((y) => y.startsWith(x)))) add('maybe', 'Starts with what you typed', name.startsWith(q.join(' ')) ? 66 : 60);
    else if (samePhone) add('maybe', 'Different name', 40);
  }

  const sure = found.filter((m) => m.level === 'sure');
  if (sure.length > 1) {
    for (const m of sure) { m.level = 'likely'; m.reason = `${sure.length} learners have this name`; }
  }
  return found
    .sort((a, b) => b.score - a.score || String(a.learner.full_name).localeCompare(String(b.learner.full_name)))
    .slice(0, options.limit ?? 5);
}

/** The one learner this must be, or null when a person has to decide. */
export function sureLearner<T extends LearnerLike>(typed: string, pool: readonly T[], phone?: string | null): T | null {
  const best = rankLearners(typed, pool, { phone, limit: 3 }).filter((m) => m.level === 'sure');
  return best.length === 1 ? best[0].learner : null;
}

/** 0803 *** 4567 — enough to recognise your own number, useless to anyone else. */
export function maskPhone(raw: string | null | undefined): string {
  const ten = phoneKey(raw);
  return ten ? `0${ten.slice(0, 3)} *** ${ten.slice(-4)}` : '';
}
