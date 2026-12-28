import { compareClassNames } from '@/lib/cards/exportRoster';
import { shortClass } from '@/lib/timetable/class-times';
import { countFigures, isLearner } from './figures';
import type { ClassFigures, Figures, Person } from './types';

/** The class is JSS 1 or Basic 4. The section is the teaching group they sit in. */
export type Level = 'class' | 'section';
export type Branch = { key: string; label: string; f: Figures; /** Only a section has one. */ section?: { id: string; teacher: string | null } };
export type SchoolTree = Array<Branch & { inside: Array<Branch & { people: Person[] }> }>;

const NO: Record<Level, string> = { class: 'No class written', section: 'Not in a section' };
const nameIn = (p: Person, level: Level) => (level === 'class' ? p.grade?.trim().replace(/\s+/g, ' ') : p.class_from_roster?.trim()) || '';
const keyIn = (p: Person, level: Level) => (level === 'section' ? p.class_id || nameIn(p, level) : nameIn(p, level));

function split(people: readonly Person[], level: Level, sections: ReadonlyMap<string, ClassFigures>): Array<Branch & { people: Person[] }> {
  const piles = new Map<string, Person[]>();
  for (const p of people) piles.set(keyIn(p, level), [...(piles.get(keyIn(p, level)) ?? []), p]);
  return [...piles].map(([key, list]) => {
    const name = nameIn(list[0], level), section = level === 'section' ? sections.get(key) : undefined;
    return { key: key || 'none', label: name ? (level === 'section' ? shortClass(name) : name) : NO[level], f: countFigures(list), ...(section && { section: { id: section.id, teacher: section.teacher } }), people: list };
  // Whoever has none comes last, where the eye ends.
  }).sort((a, b) => Number(a.key === 'none') - Number(b.key === 'none') || compareClassNames(a.label, b.label));
}

/** One school opened up: class then section, or section then class, then the learners. Whoever left is only counted. */
export function schoolTree(people: readonly Person[], schoolId: string, first: Level, classes: readonly ClassFigures[]): { left: number; tree: SchoolTree; empty: ClassFigures[] } {
  const mine = people.filter((p) => isLearner(p) && (p.school_id ?? '') === schoolId);
  const now = mine.filter((p) => p.group !== 'left').sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? ''));
  const sections = new Map(classes.map((c) => [c.id, c]));
  const used = new Set(now.map((p) => p.class_id));
  const second: Level = first === 'class' ? 'section' : 'class';
  return {
    left: mine.length - now.length,
    tree: split(now, first, sections).map(({ people: inside, ...branch }) => ({ ...branch, inside: split(inside, second, sections) })),
    empty: classes.filter((c) => c.open && (c.school_id ?? '') === schoolId && !used.has(c.id)),
  };
}
