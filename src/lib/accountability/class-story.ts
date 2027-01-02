import { leftBeforeTermEnd, takenOffRegister } from '@/lib/reports/term-students';
import type { Standing } from '@/lib/academic/standing';

/**
 * One class, term by term: whose names were on the list, what shows they were really there,
 * who put them on it, and who taught them. A list nobody checked is said to be unchecked, never counted as true.
 */
export type ClassLearner = {
  id: string; name: string;
  /** sure: something shows they were there. unsure: only a name on the list. */
  state: 'sure' | 'unsure' | 'moved' | 'left';
  how: string;
};
export type ClassTerm = {
  id: string; label: string; current: boolean;
  sure: number; unsure: number; moved: number; left: number;
  /** Of the children on the list: families can see a result, or one is only written. */
  published: number; waiting: number;
  /** Who put names on the list or said they are still here. */
  by: Array<{ name: string; n: number; from: string; to: string }>;
  /** Who wrote this term's results for the class. */
  teachers: Array<{ name: string; n: number; /** False when the office typed them in for somebody. */ teaches: boolean }>;
  learners: ClassLearner[];
  /** That term's scheme of work. Missing when the class had no topics then. */
  weeks?: { taught: number; total: number; open: number };
};
export type ClassStory = {
  id: string; name: string; school_id: string | null; school: string | null; open: boolean; teacher_id: string | null; teacher: string | null;
  made: { at: string | null; by: string | null };
  terms: ClassTerm[];
  changes: Array<{ at: string; from: string | null; to: string | null; by: string | null }>;
};

/** A whole session: results published and weeks taught in all its terms, each term's own work counted once. */
export function sessionTotals(classes: readonly Pick<ClassStory, 'id' | 'terms'>[], termIds: readonly string[]): { published: number; taught: number; total: number } {
  const sum = { published: 0, taught: 0, total: 0 };
  for (const one of classes) for (const term of one.terms) if (termIds.includes(term.id)) {
    sum.published += term.published; sum.taught += term.weeks?.taught ?? 0; sum.total += term.weeks?.total ?? 0;
  }
  return sum;
}

export type RegisterRow = { student_id: string; class_id: string | null; class_name: string | null; school_id: string | null; term_id: string | null; status: string | null; started_at: string | null; ended_at: string | null; reinstated_at: string | null; created_by: string | null; updated_by: string | null };
type Raw = {
  classes: Array<{ id: string; name: string; school_id: string | null; school: string | null; open: boolean; teacher_id: string | null; created_at: string | null }>;
  terms: Array<{ id: string; label: string; current: boolean; start: string | null; end: string | null }>;
  /** Every register row of every learner who was ever in these classes, so a move can be told from a leaving. */
  register: RegisterRow[];
  learners: ReadonlyMap<string, { name: string; class_id: string | null; standing: Standing }>;
  reports: Array<{ student_id: string | null; class_id: string | null; term_id: string | null; teacher_id: string | null; is_published?: boolean | null }>;
  marks: Array<{ student_id: string; term_id: string | null; came: boolean }>;
  staff: ReadonlyMap<string, { name: string; role: string }>;
  classNames: ReadonlyMap<string, string>;
  audit: Array<{ action: string; class_id: string; at: string; actor: string | null; from: string | null; to: string | null }>;
};

const day = (at: string | null) => (at && !Number.isNaN(Date.parse(at)) ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' }) : '');
const on = (at: string | null) => (day(at) ? ` on ${day(at)}` : '');

export function classStories(raw: Raw): ClassStory[] {
  const isStaff = (id: string | null) => (id && ['admin', 'teacher', 'school'].includes(raw.staff.get(id)?.role ?? '') ? raw.staff.get(id)!.name : null);
  /** Somebody marked as here again was put back by the last hand on the row. A plain row belongs to whoever made it. */
  const hand = (row: RegisterRow) => {
    const back = row.reinstated_at && row.started_at && Date.parse(row.reinstated_at) - Date.parse(row.started_at) > 60_000;
    return { name: isStaff(back ? row.updated_by : row.created_by) ?? isStaff(back ? row.created_by : row.updated_by), at: row.reinstated_at || row.started_at };
  };
  const key = (student: string, term: string | null) => `${student}|${term}`;
  const written = new Set(raw.reports.map((r) => key(r.student_id ?? '', r.term_id)));
  const shownTo = new Set(raw.reports.filter((r) => r.is_published).map((r) => key(r.student_id ?? '', r.term_id)));
  const lessons = new Map<string, number>();
  for (const m of raw.marks) if (m.came) lessons.set(key(m.student_id, m.term_id), (lessons.get(key(m.student_id, m.term_id)) ?? 0) + 1);
  const rowsOf = new Map<string, RegisterRow[]>();
  for (const row of raw.register) rowsOf.set(key(row.student_id, row.term_id), [...(rowsOf.get(key(row.student_id, row.term_id)) ?? []), row]);

  const proof = (student: string, term: string): string[] => {
    const came = lessons.get(key(student, term)) ?? 0;
    return [...(written.has(key(student, term)) ? ['has a result'] : []), ...(came ? [`came to ${came} lesson${came === 1 ? '' : 's'}`] : [])];
  };

  return raw.classes.map((c) => {
    const terms = raw.terms.map((t): ClassTerm => {
      const by = new Map<string, { name: string; n: number; from: string; to: string }>();
      const learners: ClassLearner[] = [];
      const add = (id: string, state: ClassLearner['state'], how: string) => learners.push({ id, name: raw.learners.get(id)!.name, state, how });
      const credit = (who: ReturnType<typeof hand>) => {
        if (!who.name || !who.at) return;
        const one = by.get(who.name) ?? { name: who.name, n: 0, from: who.at, to: who.at };
        one.n += 1; if (who.at < one.from) one.from = who.at; if (who.at > one.to) one.to = who.at;
        by.set(who.name, one);
      };
      const mine = new Map(raw.register.filter((r) => r.class_id === c.id && r.term_id === t.id && raw.learners.has(r.student_id)).map((r) => [r.student_id, r]));
      const settle = (id: string, row: RegisterRow | undefined, sureNow: boolean | null) => {
        const who = row ? hand(row) : { name: null, at: null }, shown = proof(id, t.id);
        // An old list was often copied by machine. Only a named person during that term, a lesson or a result makes it true.
        const named = who.name && who.at && (sureNow || ((!t.start || who.at >= t.start) && (!t.end || who.at.slice(0, 10) <= t.end)));
        const sure = sureNow ?? Boolean(named || shown.length);
        if (sure && named) credit(who);
        add(id, sure ? 'sure' : 'unsure', sure
          ? [named ? `put on the list by ${who.name}${on(who.at)}` : null, ...shown].filter(Boolean).join(', ') || `put on the list by the system${on(who.at)}`
          : 'only a name on the list, nobody checked');
      };
      const gone = (id: string, row: RegisterRow) => {
        const next = (rowsOf.get(key(id, t.id)) ?? []).find((r) => r.class_id !== c.id && r.status !== 'withdrawn' && r.class_id);
        const who = isStaff(row.updated_by);
        if (next) add(id, 'moved', `moved to ${raw.classNames.get(next.class_id!) ?? next.class_name ?? 'another class'}${on(row.ended_at)}${who ? ` by ${who}` : ''}`);
        else add(id, 'left', `taken off the list${on(row.ended_at)}${who ? ` by ${who}` : ''}`);
      };
      if (t.current) {
        // The same children, in the same groups, as every other number on the page.
        for (const [id, one] of raw.learners) {
          if (one.class_id !== c.id) continue;
          if (one.standing === 'withdrawn') { const row = mine.get(id); if (row?.status === 'withdrawn') gone(id, row); else add(id, 'left', 'marked as left'); }
          else settle(id, mine.get(id), one.standing === 'confirmed_current');
        }
        for (const [id, row] of mine) if (raw.learners.get(id)!.class_id !== c.id && !takenOffRegister(row)) gone(id, row);
      } else {
        for (const [id, row] of mine) {
          if (takenOffRegister(row)) continue;
          if (leftBeforeTermEnd(row, t.end)) gone(id, row); else settle(id, row, null);
        }
      }
      const teachers = new Map<string, ClassTerm['teachers'][number]>();
      for (const r of raw.reports) if (r.class_id === c.id && r.term_id === t.id && r.teacher_id && raw.learners.has(r.student_id ?? '') && raw.staff.has(r.teacher_id)) {
        const { name, role } = raw.staff.get(r.teacher_id)!, one = teachers.get(name) ?? { name, n: 0, teaches: role === 'teacher' };
        one.n += 1; teachers.set(name, one);
      }
      const listed = learners.filter((l) => l.state === 'sure').map((l) => key(l.id, t.id));
      const n = (state: ClassLearner['state']) => learners.filter((l) => l.state === state).length;
      return {
        id: t.id, label: t.label, current: t.current, sure: n('sure'), unsure: n('unsure'), moved: n('moved'), left: n('left'),
        published: listed.filter((k) => shownTo.has(k)).length, waiting: listed.filter((k) => written.has(k) && !shownTo.has(k)).length,
        by: [...by.values()].sort((a, b) => b.n - a.n), teachers: [...teachers.values()].sort((a, b) => b.n - a.n),
        learners: learners.sort((a, b) => a.name.localeCompare(b.name)),
      };
    }).filter((t) => t.current || t.learners.length || t.teachers.length);

    // The database notes every change. The page that made it adds who did it, a moment later. They are one change.
    const changes: ClassStory['changes'] = [];
    for (const a of raw.audit.filter((one) => one.class_id === c.id && one.action === 'class.teacher_changed').sort((x, y) => x.at.localeCompare(y.at))) {
      const named = (id: string | null) => (id ? raw.staff.get(id)?.name ?? 'a teacher no longer here' : null);
      const last = changes.at(-1), next = { at: a.at, from: named(a.from), to: named(a.to), by: isStaff(a.actor) };
      if (last && last.to === next.to && Date.parse(next.at) - Date.parse(last.at) < 120_000) { last.by ??= next.by; continue; }
      changes.push(next);
    }
    const birth = raw.audit.find((a) => a.class_id === c.id && a.action === 'create_class');
    return { id: c.id, name: c.name, school_id: c.school_id, school: c.school, open: c.open, teacher_id: c.teacher_id, teacher: isStaff(c.teacher_id), made: { at: c.created_at, by: isStaff(birth?.actor ?? null) }, terms, changes: changes.reverse() };
  });
}

/** Can this list be trusted? Said once, the same way everywhere. */
export function trust(t: Pick<ClassTerm, 'sure' | 'unsure'>): { word: string; tone: 'good' | 'warn' | 'bad' | 'plain' } {
  if (!t.sure && !t.unsure) return { word: 'Nobody on the list', tone: 'plain' };
  if (!t.unsure) return { word: 'True list', tone: 'good' };
  return t.sure ? { word: `${t.unsure} of ${t.sure + t.unsure} not checked`, tone: 'warn' } : { word: 'Not checked', tone: 'bad' };
}

export type TermName = { id: string; term: string; year: string; current: boolean };
const listOf = (stories: readonly ClassStory[], term: string) => {
  const list = new Map<string, 'sure' | 'unsure'>();
  for (const c of stories) for (const l of c.terms.find((t) => t.id === term)?.learners ?? []) if (l.state === 'sure' || (l.state === 'unsure' && !list.has(l.id))) list.set(l.id, l.state);
  return list;
};
/** Every learner of one term once, even if they sat in two classes. */
export function termTotals(stories: readonly ClassStory[], term: string) {
  const list = listOf(stories, term), here = stories.map((c) => c.terms.find((t) => t.id === term)).filter((t): t is ClassTerm => !!t && t.sure + t.unsure > 0);
  const sure = [...list.values()].filter((s) => s === 'sure').length;
  return { sure, unsure: list.size - sure, classes: here.length, teachers: [...new Set(here.flatMap((t) => t.teachers.map((x) => x.name)))] };
}
/** What became of the children of one term by the next: on a true list, on a list nobody checked, or on no list. And who is new. */
export function between(stories: readonly ClassStory[], before: string, after: string) {
  const was = listOf(stories, before), now = listOf(stories, after), out = { from: was.size, stayed: 0, unsure: 0, gone: 0, fresh: 0 };
  for (const id of was.keys()) out[now.get(id) === 'sure' ? 'stayed' : now.has(id) ? 'unsure' : 'gone'] += 1;
  for (const id of now.keys()) if (!was.has(id)) out.fresh += 1;
  return out;
}
/** Whoever wrote most of the results taught the class that term. This term, with none written yet, it is the teacher it is given to now. */
export const taughtBy = (c: ClassStory, t: ClassTerm | undefined) => (t?.current ? c.teacher : null) ?? t?.teachers.find((x) => x.teaches)?.name ?? null;
/** The teacher of the term before, only when it was somebody else. */
export function teacherBefore(c: ClassStory, term: string): { name: string; label: string } | null {
  const at = c.terms.findIndex((t) => t.id === term), now = taughtBy(c, c.terms[at]);
  const last = at < 0 ? undefined : c.terms.slice(at + 1).find((t) => taughtBy(c, t));
  const name = taughtBy(c, last);
  return now && name && last && name !== now ? { name, label: last.label } : null;
}
