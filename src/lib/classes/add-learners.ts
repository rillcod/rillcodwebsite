import { bandCoversGrade, canonicalGrade, SINGLE_GRADES, type CanonicalBand } from '@/lib/classes/naming';
import { gradeLast, parseBulkGrade, readGradeHeading } from '@/lib/students/bulk-grade';
import { rankLearners } from '@/lib/students/learner-match';
import { matchesStudentQuery } from '@/lib/students/smart-name-match';

/**
 * What happens to each name a teacher types or ticks when adding learners to a class.
 * The add page shows this plan and the server follows the same name rule, so a teacher
 * is never told one thing while another is done.
 */
export type ClassLearner = {
  id: string;
  full_name: string;
  grade?: string | null;
  class_id?: string | null;
  current_class_name?: string | null;
  current_teacher_name?: string | null;
  sister_school_name?: string | null;
  requires_transfer_request?: boolean;
  pending_transfer_request_id?: string | null;
  is_feeder_promotion?: boolean;
};

export type AddRow = {
  key: string;
  /** The line as typed, which is what the server is sent for a new account. */
  line: string;
  name: string;
  grade: string | null;
  email: string | null;
  /** The arm written with the grade: C in JSS 2C. */
  arm: string | null;
  /**
   * here   already in this class
   * move   a learner the school has; they will join this class
   * locked with another teacher this term, who must agree first
   * ask    the teacher has to say who it is
   * new    nobody by that name; a new account will be made
   */
  status: 'here' | 'move' | 'locked' | 'ask' | 'new';
  person: ClassLearner | null;
  options: ClassLearner[];
  /** False when a learner has exactly this name, because two accounts could not be told apart. */
  canBeNew: boolean;
};

export const NEW_LEARNER = '__new__';

/** Keep the grade when the class covers it; otherwise the nearest grade the class has. */
export function gradeThatFits(current: string | null | undefined, band: CanonicalBand | null | undefined): string | null {
  const grade = canonicalGrade(current);
  if (!band) return grade;
  if (grade && bandCoversGrade(band, grade)) return grade;
  const order = SINGLE_GRADES as readonly string[];
  const top = `${band.lvl} ${band.high}`;
  return grade && order.indexOf(top) >= 0 && order.indexOf(grade) > order.indexOf(top) ? top : `${band.lvl} ${band.low}`;
}

const EMAIL = /[^\s,<]+@[^\s,>]+\.[^\s,>]+/;
const GRADE = /(?:\s*[-–—|,(]\s*|\s+)((?:jss|sss|ss|js|basic|primary|pry|grade|kg|nursery|year)\s*\d+(?:\s*[a-d])?)\)?\s*$/i;

/** One entry per learner. A grade alone on a line, or an arm under it (JSS 2, then C), belongs to the names below. Numbers and bullets are dropped; an email stays with its name. */
export function splitTypedNames(text: string): string[] {
  const lines: string[] = [];
  const seen = new Set<string>();
  let heading = '';
  let headingGrade: string | null = null;
  for (const line of text.split(/[\n;]+/)) {
    const title = readGradeHeading(line, headingGrade);
    if (title) {
      headingGrade = title.grade;
      heading = title.grade ? `${title.grade}${title.arm ?? ''}` : '';
    }
    const piece = title ? title.names : line;
    const parts: string[] = [];
    for (const raw of piece.split(',')) {
      const part = raw.replace(/^\s*(?:\d+[.)-]\s*|[-*•]\s*)/, '').trim();
      if (!part) continue;
      const belongsToName = EMAIL.test(part) || Boolean(canonicalGrade(part) && /\d/.test(part));
      if (belongsToName && parts.length) parts[parts.length - 1] += `, ${part}`;
      else parts.push(part);
    }
    for (const written of parts) {
      const entry = gradeLast(written);
      const part = heading && !readTypedLine(entry).grade ? `${entry} - ${heading}` : entry;
      const key = part.toLowerCase();
      if (entry.length < 2 || seen.has(key)) continue;
      seen.add(key);
      lines.push(part);
    }
  }
  return lines;
}

/** A pasted table or a paragraph, rather than one name on each line. */
export function looksUntidy(text: string): boolean {
  return text.split('\n').some((line) => /\t|\d{7,}/.test(line) || line.split(',').some((part) => part.trim().split(/\s+/).length > 6));
}

export function readTypedLine(line: string): { name: string; grade: string | null } {
  const text = line.replace(EMAIL, ' ').replace(/[<>]/g, ' ').replace(/[\s,]+$/, '').trim();
  const found = text.match(GRADE);
  if (!found) return { name: text, grade: null };
  const name = text.slice(0, found.index).replace(/[-–—|,\s]+$/, '').trim();
  return name.length >= 2 ? { name, grade: canonicalGrade(found[1]) } : { name: text, grade: null };
}

/**
 * Who the teacher probably means while still typing. Part of a name, a small misspelling, a grade
 * or a class name all find people. Those most likely to join this class come first.
 */
export function suggestLearners<T extends ClassLearner>(typed: string, people: readonly T[], band: CanonicalBand | null | undefined, inClass: ReadonlySet<string> = new Set(), limit = 6): T[] {
  const query = typed.trim().toLowerCase();
  if (query.length < 2) return [];
  const score = (p: T) => {
    const name = p.full_name.toLowerCase();
    const starts = query.split(/\s+/).every((q) => name.split(/[\s-]+/).some((w) => w.startsWith(q)));
    return (name.startsWith(query) ? 30 : starts ? 20 : name.includes(query) ? 10 : 0)
      + (inClass.has(p.id) ? -5 : p.is_feeder_promotion ? 6 : !p.class_id ? 4 : 0)
      + (band && p.grade && bandCoversGrade(band, p.grade) ? 3 : 0)
      - (p.requires_transfer_request ? 2 : 0);
  };
  return people
    // An initial on its own would match nearly anything typed.
    .filter((p) => matchesStudentQuery({ full_name: p.full_name.replace(/(^|\s)\S(?=\s|$)/g, ' '), grade: p.grade, current_class_name: p.current_class_name }, query))
    .map((p) => ({ p, n: score(p) }))
    .sort((a, b) => b.n - a.n || a.p.full_name.localeCompare(b.p.full_name))
    .slice(0, limit).map((x) => x.p);
}

export function planAdditions(input: {
  text: string;
  school: readonly ClassLearner[];
  roster: readonly ClassLearner[];
  /** The teacher's own answers, by row key: a learner id, or NEW_LEARNER. */
  answers?: Readonly<Record<string, string>>;
  /** Possible people named by the server or the list reader. They are offered, never assumed. */
  hints?: Readonly<Record<string, readonly string[]>>;
  /** The school lets teachers take a learner without asking the other teacher. */
  mayTake?: boolean;
}): AddRow[] {
  const inClass = new Set(input.roster.map((r) => r.id));
  const everyone = [...input.roster, ...input.school.filter((s) => !inClass.has(s.id))];
  const byId = new Map(everyone.map((s) => [s.id, s]));

  return splitTypedNames(input.text).map((line) => {
    const key = line.toLowerCase();
    const { name, grade } = readTypedLine(line);
    const matches = rankLearners(name, everyone, { limit: 8 });
    const strong = matches.filter((m) => m.level !== 'maybe');
    const canBeNew = !strong.some((m) => m.score === 100);
    const base = { key, line, name, grade, email: line.match(EMAIL)?.[0] ?? null, arm: grade ? parseBulkGrade(line.replace(EMAIL, ' '))?.arm ?? null : null, canBeNew };
    const chosen = (person: ClassLearner, options: ClassLearner[] = []): AddRow => ({
      ...base,
      person,
      options,
      status: inClass.has(person.id) ? 'here' : person.requires_transfer_request && !input.mayTake ? 'locked' : 'move',
    });

    const answer = input.answers?.[key];
    if (answer === NEW_LEARNER && canBeNew) return { ...base, status: 'new', person: null, options: matches.map((m) => m.learner) };
    const answered = answer ? byId.get(answer) : undefined;
    if (answered) return chosen(answered, matches.map((m) => m.learner));

    const hinted = (input.hints?.[key] ?? []).map((id) => byId.get(id)).filter((p): p is ClassLearner => Boolean(p));
    if (!hinted.length) {
      if (strong[0]?.level === 'sure') return chosen(strong[0].learner, matches.map((m) => m.learner));
      if (strong.length === 1 && strong[0].sameWords) return chosen(strong[0].learner, matches.map((m) => m.learner));
    }
    let found = (strong.length ? strong : matches).map((m) => m.learner);
    // Part of a name, such as "Sam" or "Samuel Ag", finds everyone it could be.
    if (!found.length) {
      const typed = name.toLowerCase().split(/\s+/);
      found = name.length < 3 ? [] : everyone.filter((p) => {
        const words = p.full_name.toLowerCase().split(/[\s-]+/);
        return typed.every((t) => words.some((w) => w.startsWith(t)));
      }).slice(0, 8);
    }
    // One wrong letter in a single name, such as "Chinedo", is asked about rather than made a new account.
    if (!found.length && name.length >= 4 && !/\s/.test(name)) found = suggestLearners(name, everyone.map((p) => ({ ...p, grade: null, current_class_name: null })), null).map((p) => byId.get(p.id)!);
    const options = [...new Map([...hinted, ...found].map((p) => [p.id, p])).values()];
    return { ...base, status: options.length ? 'ask' : 'new', person: null, options };
  });
}
