import { compareClassNames } from '@/lib/cards/exportRoster';
import { resultWord } from '@/lib/classes/class-list';
import { shortClass } from '@/lib/timetable/class-times';
import { countFigures, expected, isLearner } from './figures';
import type { ClassFigures, Figures, Person } from './types';

/** The class is JSS 1 or Basic 4. The section is the teaching group they sit in. */
export type Level = 'school' | 'class' | 'section';
export type Branch = { key: string; label: string; f: Figures; /** Only a section has one. */ section?: { id: string; teacher: string | null } };
export type SchoolTree = Array<Branch & { inside: Array<Branch & { people: Person[] }> }>;

/** The one question asked of the list. Last session's children are a question of their own and never part of another. */
export const SHOWS = {
  here: 'Everyone here this term', published: 'Result published', waiting: 'Written, not published', none: 'No result yet', contact: 'Parent we cannot reach', check: 'From last session, not checked',
} as const;
export type Show = keyof typeof SHOWS;
export const asShow = (value: string | null): Show => (value && value in SHOWS ? value as Show : 'here');
const WORD = { published: 'Published', waiting: 'Draft', none: 'None' } as const;

export function fits(p: Person, show: Show): boolean {
  if (!isLearner(p) || p.group !== (show === 'check' ? 'check' : 'here')) return false;
  if (show === 'contact') return !p.has_parent_contact && !p.has_parent_email;
  if (show === 'none' && p.after_term) return false;
  return show === 'here' || show === 'check' || resultWord(p.reports_published, p.reports_draft) === WORD[show];
}

export type Scope = { /** '' means learners whose account names no school. */ school?: string; /** Only learners in this teacher's open classes. */ teacher?: string };
/** The learners a page is about, before any question is asked. Counted the same way as the figures beside them. */
export function inScope(people: readonly Person[], scope: Scope, classes: readonly ClassFigures[]): Person[] {
  const theirs = scope.teacher ? new Set(classes.filter((c) => c.open && c.teacher_id === scope.teacher).map((c) => c.id)) : null;
  return people.filter((p) => isLearner(p) && (scope.school === undefined || (p.school_id ?? '') === scope.school) && (!theirs || theirs.has(p.class_id ?? '')));
}

const NO: Record<Level, string> = { school: 'No school on the account', class: 'No class written', section: 'Not in a section' };
const nameIn = (p: Person, level: Level) => (level === 'school' ? p.school_name?.trim() : level === 'class' ? p.grade?.trim().replace(/\s+/g, ' ') : p.class_from_roster?.trim()) || '';
const keyIn = (p: Person, level: Level) => (level === 'section' ? p.class_id || nameIn(p, level) : level === 'school' ? p.school_id || nameIn(p, level) : nameIn(p, level));

function split(people: readonly Person[], level: Level, sections: ReadonlyMap<string, ClassFigures>): Array<Branch & { people: Person[] }> {
  const piles = new Map<string, Person[]>();
  for (const p of people) piles.set(keyIn(p, level), [...(piles.get(keyIn(p, level)) ?? []), p]);
  return [...piles].map(([key, list]) => {
    const name = nameIn(list[0], level), section = level === 'section' ? sections.get(key) : undefined;
    return { key: key || 'none', label: name ? (level === 'section' ? shortClass(name) : name) : NO[level], f: countFigures(list), ...(section && { section: { id: section.id, teacher: section.teacher } }), people: list };
  // Whoever has none comes last, where the eye ends.
  }).sort((a, b) => Number(a.key === 'none') - Number(b.key === 'none') || (level === 'school' ? a.label.localeCompare(b.label) : compareClassNames(a.label, b.label)));
}

/** The learners who answer one question, two steps deep, each of them once. */
export function learnerTree(scoped: readonly Person[], show: Show, levels: readonly [Level, Level], classes: readonly ClassFigures[]): SchoolTree {
  const list = scoped.filter((p) => fits(p, show)).sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? ''));
  const sections = new Map(classes.map((c) => [c.id, c]));
  return split(list, levels[0], sections).map(({ people: inside, ...branch }) => ({ ...branch, inside: split(inside, levels[1], sections) }));
}

/** Open sections of a school with no child of this term or last in them. */
export function emptySections(people: readonly Person[], schoolId: string, classes: readonly ClassFigures[]): ClassFigures[] {
  const used = new Set(people.filter((p) => p.group !== 'left').map((p) => p.class_id));
  return classes.filter((c) => c.open && (c.school_id ?? '') === schoolId && !used.has(c.id));
}

const kids = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'child' : 'children'}`;
/** What the numbers mean, said the way a person would say it. */
export function inPlainWords(f: Figures): string[] {
  const out: string[] = [];
  if (f.here) {
    out.push(`${kids(f.here)} ${f.here === 1 ? 'is' : 'are'} here this term.`);
    if (!expected(f)) out.push('This school joined after the term ended, so no result is expected yet.');
    else out.push(f.published === expected(f) ? 'Every one has a published result.' : f.published ? `Families of ${f.published.toLocaleString()} can see a result.` : 'No family can see a result yet.');
    if (f.waiting) out.push(`${f.waiting.toLocaleString()} ${f.waiting === 1 ? 'result is written and only needs' : 'results are written and only need'} publishing.`);
    if (f.none) out.push(`${f.none.toLocaleString()} still ${f.none === 1 ? 'has' : 'have'} no result written.`);
  } else out.push('Nobody has been marked as here this term.');
  return out;
}
