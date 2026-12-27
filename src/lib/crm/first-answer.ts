import { sameChild } from '@/lib/consent/child-on-form';

/**
 * One rule for every way in: the first answer stays, a later one only fills what is empty.
 * A later answer that says something else is not thrown away; it is kept beside the first
 * so a person can choose.
 */
type Fields = Record<string, unknown>;
export type AlsoSaid = { field: string; value: string; at: string };

const NOBODY = /^(parent|guardian|parent ?\/ ?guardian|a parent|unknown|n\/?a|none)$/i;
export const isBlank = (value: unknown) => value == null || (typeof value === 'string' && (!value.trim() || NOBODY.test(value.trim())));
const same = (a: unknown, b: unknown) => String(a).trim().toLowerCase().replace(/\s+/g, ' ') === String(b).trim().toLowerCase().replace(/\s+/g, ' ');

/** `fill` is what to save; `differs` is what the later answer says that the first did not. */
export function fillBlanks(first: Fields, later: Fields): { fill: Fields; differs: Fields } {
  const fill: Fields = {};
  const differs: Fields = {};
  for (const [key, value] of Object.entries(later)) {
    if (isBlank(value)) continue;
    if (isBlank(first[key])) fill[key] = value;
    else if (!same(first[key], value)) differs[key] = value;
  }
  return { fill, differs };
}

export function addAlsoSaid(before: unknown, differs: Fields, at: string): AlsoSaid[] {
  const list: AlsoSaid[] = Array.isArray(before) ? [...before] : [];
  for (const [field, value] of Object.entries(differs)) {
    if (isBlank(value) || typeof value === 'object' || list.some((s) => s.field === field && same(s.value, value))) continue;
    list.push({ field, value: String(value), at });
  }
  return list.slice(-20);
}

/** One entry for each child, found by the learner's record first and by name after. */
export function addChild(children: unknown, child: Fields | null | undefined): Fields[] {
  const list: Fields[] = Array.isArray(children) ? [...children] : [];
  if (!child || isBlank(child.name)) return list;
  const name = String(child.name);
  let at = child.learner_id ? list.findIndex((c) => c.learner_id === child.learner_id) : -1;
  if (at < 0) at = list.findIndex((c) => !(c.learner_id && child.learner_id) && same(c.name ?? '', name));
  if (at < 0) {
    const like = list.map((c, i) => ({ c, i })).filter(({ c }) => !(c.learner_id && child.learner_id) && sameChild(name, String(c.name ?? '')));
    // Two children who both fit is a question, not an answer.
    if (like.length === 1) at = like[0].i;
  }
  if (at < 0) return [...list, child];
  list[at] = { ...list[at], ...fillBlanks(list[at], child).fill };
  return list;
}
