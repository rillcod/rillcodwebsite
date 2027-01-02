import { isClosedClass } from '@/lib/classes/naming';
import { resultWord } from '@/lib/classes/class-list';
import type { ClassFigures, DraftPile, Figures, TeacherFigures, Group, Person, SchoolFigures } from './types';

/**
 * Every number on the Accountability page is counted here, from one list of people.
 * A learner is counted once and stands in one group: here this session, not checked yet, or left.
 * What needs doing is only ever counted for learners who are here.
 */
export const isLearner = (p: Pick<Person, 'role'>) => String(p.role ?? '').trim().toLowerCase() === 'student';
/** What each part of the score is worth. Together they make 100. */
export const WORTH = { placed: 30, published: 30, reach: 40 } as const;
/** How many learners a result is expected for this term. */
export const expected = (f: Pick<Figures, 'here' | 'fresh'>) => f.here - f.fresh;
export const pointsOf = (part: keyof typeof WORTH, f: Figures) => { const of = part === 'published' ? expected(f) : f.here; return of ? (f[part] / of) * WORTH[part] : 0; };
export const inGroup = (people: readonly Person[], group: Group) => people.filter((p) => isLearner(p) && p.group === group);

/** What is missing for one person. Someone who left is asked for nothing. Someone not checked yet is only asked about that. */
export function missingFor(p: Omit<Person, 'flags'> & { flags?: string[] | null }): string[] {
  if (!isLearner(p)) return p.is_active ? [] : ['inactive'];
  if (p.group === 'left') return ['withdrawn'];
  const noClass = p.class_id || p.class_from_roster ? [] : ['no_class'];
  if (p.group === 'check') return ['not_checked', ...noClass];
  const word = resultWord(p.reports_published, p.reports_draft);
  return [
    ...noClass,
    ...(p.flags ?? []).filter((f) => f === 'class_mismatch' || f === 'no_enrolment_type'),
    ...(word === 'Draft' ? ['draft_pending'] : word === 'None' && !p.after_term ? ['no_report'] : []),
    ...(p.has_parent_contact ? [] : ['no_parent_phone']),
    ...(p.has_parent_email ? [] : ['no_parent_email']),
  ];
}

const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** Counts learners, never papers, so results published, waiting and not written always add up to the learners here. */
export function countFigures(people: readonly Person[]): Figures {
  const f: Figures = { here: 0, check: 0, left: 0, placed: 0, published: 0, waiting: 0, none: 0, fresh: 0, apart_published: 0, apart_waiting: 0, phone: 0, email: 0, reach: 0, score: null };
  for (const p of people) {
    if (!isLearner(p)) continue;
    f[p.group] += 1;
    const word = resultWord(p.reports_published, p.reports_draft);
    if (p.group !== 'here') {
      if (word === 'Published') f.apart_published += 1; else if (word === 'Draft') f.apart_waiting += 1;
      continue;
    }
    if (p.class_id || p.class_from_roster) f.placed += 1;
    f[word === 'Published' ? 'published' : word === 'Draft' ? 'waiting' : p.after_term ? 'fresh' : 'none'] += 1;
    if (p.has_parent_contact) f.phone += 1;
    if (p.has_parent_email) f.email += 1;
    if (p.has_parent_contact || p.has_parent_email) f.reach += 1;
  }
  // No learners means nothing to score. A made-up number would put an empty school among the poor ones.
  // Where no result is due yet, the score is made from the other two parts alone.
  if (f.here) f.score = Math.round((pointsOf('placed', f) + pointsOf('published', f) + pointsOf('reach', f)) * (expected(f) ? 1 : 100 / (100 - WORTH.published)));
  return f;
}

export const shareOf = (part: number, f: Figures) => percent(part, f.here);

/** Why this page may say fewer results than another: some belong to learners nobody has checked yet. Empty when there are none. */
export function resultsApart(f: Pick<Figures, 'published' | 'waiting' | 'apart_published' | 'apart_waiting'>): string {
  const apart = f.apart_published + f.apart_waiting, all = apart + f.published + f.waiting;
  if (!apart) return '';
  return `${all} learner${all === 1 ? ' has' : 's have'} a result this term: ${f.published + f.apart_published} published, ${f.waiting + f.apart_waiting} not. ${apart} of them ${apart === 1 ? 'has' : 'have'} not been checked as here, so ${apart === 1 ? 'that one is' : 'those are'} not in the count above.`;
}

type ClassRow = { id: string; name: string; school_id: string | null; teacher_id: string | null; status: string | null };

export const isOpenClass = (c: { status: string | null }) => !isClosedClass(c) && !['archived', 'deleted', 'inactive'].includes(String(c.status ?? 'active').toLowerCase());

/** One line for each open class, and for any closed class that still has learners who are here. */
export function countClasses(people: readonly Person[], classes: readonly ClassRow[], schoolName: ReadonlyMap<string, string>, teacherName: ReadonlyMap<string, string>): ClassFigures[] {
  const inside = new Map<string, Person[]>();
  for (const p of people) if (isLearner(p) && p.class_id) inside.set(p.class_id, [...(inside.get(p.class_id) ?? []), p]);
  return classes
    .map((c) => ({
      id: c.id, name: c.name, open: isOpenClass(c), school_id: c.school_id,
      school: (c.school_id && schoolName.get(c.school_id)) || null,
      teacher_id: c.teacher_id,
      teacher: (c.teacher_id && teacherName.get(c.teacher_id)) || null,
      ...countFigures(inside.get(c.id) ?? []),
    }))
    .filter((c) => c.open || c.here > 0)
    .sort((a, b) => (a.school ?? '').localeCompare(b.school ?? '') || a.name.localeCompare(b.name));
}

/** Each teacher's open classes added together, from the same class lines the page shows. */
export function countTeachers(classes: readonly ClassFigures[], lastLogin: ReadonlyMap<string, string | null>, now = Date.now(), phone: ReadonlyMap<string, string | null> = new Map(), remindedAt: ReadonlyMap<string, string> = new Map()): TeacherFigures[] {
  const daysSince = (at: string | null | undefined) => { const t = Date.parse(at ?? ''); return Number.isNaN(t) ? null : Math.max(0, Math.floor((now - t) / 86_400_000)); };
  const sum = new Map<string, TeacherFigures>();
  for (const c of classes) {
    if (!c.open || !c.teacher_id || !c.teacher) continue;
    const t = sum.get(c.teacher_id) ?? { id: c.teacher_id, name: c.teacher, here: 0, check: 0, published: 0, waiting: 0, none: 0, fresh: 0, days: daysSince(lastLogin.get(c.teacher_id)), phone: phone.get(c.teacher_id) ?? null, reminded: daysSince(remindedAt.get(c.teacher_id)) };
    for (const key of ['here', 'check', 'published', 'waiting', 'none', 'fresh'] as const) t[key] += c[key];
    sum.set(c.teacher_id, t);
  }
  return [...sum.values()].sort((a, b) => a.name.localeCompare(b.name));
}

type SchoolRow = { id: string; name: string; city: string | null; state: string | null; status: string | null };

export function countSchools(people: readonly Person[], schools: readonly SchoolRow[], classes: readonly ClassFigures[]): SchoolFigures[] {
  const byschool = new Map<string, Person[]>();
  for (const p of people) if (isLearner(p)) byschool.set(p.school_id ?? '', [...(byschool.get(p.school_id ?? '') ?? []), p]);
  const known = new Set(schools.map((s) => s.id));
  const lost = [...byschool].filter(([id]) => !known.has(id)).flatMap(([, list]) => list);
  const rows = schools.map((s) => {
    const f = countFigures(byschool.get(s.id) ?? []);
    const open = classes.filter((c) => c.school_id === s.id && c.open);
    const teachers = [...new Set(open.map((c) => c.teacher).filter((t): t is string => !!t))].sort();
    const partner = s.status === 'approved';
    const kind: SchoolFigures['kind'] = !partner && !f.here && !f.check ? 'prospect' : f.here ? 'here' : f.check ? 'check' : 'empty';
    const todo: string[] = [];
    if (kind !== 'prospect' && !open.length) todo.push('No open class');
    if (open.some((c) => !c.teacher)) todo.push('A class has no teacher');
    if (f.check) todo.push(`${f.check} not checked yet`);
    if (f.here > f.placed) todo.push(`${f.here - f.placed} with no class`);
    if (f.waiting) todo.push(`${f.waiting} result${f.waiting === 1 ? '' : 's'} not published`);
    return { ...s, ...f, kind, classes: open.length, teachers, todo };
  });
  // Learners whose account names no school are still counted, so the schools add up to the total.
  if (lost.length) rows.push({ id: '', name: 'No school on the account', city: null, state: null, status: null, ...countFigures(lost), kind: lost.some((p) => p.group === 'here') ? 'here' : lost.some((p) => p.group === 'check') ? 'check' : 'empty', classes: 0, teachers: [], todo: lost.some((p) => p.group !== 'left') ? ['Choose a school for each one'] : [] });
  const rank = { here: 0, check: 1, empty: 2, prospect: 3 };
  return rows.sort((a, b) => rank[a.kind] - rank[b.kind] || b.here - a.here || b.check - a.check || a.name.localeCompare(b.name));
}

type DraftRow = { student_id: string | null; teacher_id: string | null; instructor_name: string | null; course_name: string | null; term_id: string | null; created_at: string | null };

/** Results written but not published, by teacher and term. The term always carries its year. */
export function pileDrafts(
  drafts: readonly DraftRow[],
  terms: ReadonlyMap<string, { label: string; current: boolean }>,
  teacherName: ReadonlyMap<string, string>,
  groups: ReadonlyMap<string, Group>,
  now = Date.now(),
): DraftPile[] {
  const piles = new Map<string, DraftPile>();
  for (const d of drafts) {
    const term = terms.get(d.term_id ?? '') ?? { label: 'No term', current: false };
    const teacher = teacherName.get(d.teacher_id ?? '') || d.instructor_name?.trim() || 'No teacher named';
    const key = `${teacher}|${term.label}`;
    const pile = piles.get(key) ?? { teacher, term: term.label, current: term.current, courses: [], results: 0, not_here: 0, oldest_days: null };
    pile.results += 1;
    if (groups.get(d.student_id ?? '') !== 'here') pile.not_here += 1;
    if (d.course_name && !pile.courses.includes(d.course_name)) pile.courses.push(d.course_name);
    const age = d.created_at ? Math.max(0, Math.floor((now - Date.parse(d.created_at)) / 86_400_000)) : null;
    if (age !== null && age > (pile.oldest_days ?? -1)) pile.oldest_days = age;
    piles.set(key, pile);
  }
  return [...piles.values()].sort((a, b) => Number(b.current) - Number(a.current) || b.results - a.results || a.teacher.localeCompare(b.teacher));
}
