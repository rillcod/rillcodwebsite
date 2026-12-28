import { canonicalGrade, SINGLE_GRADES } from '@/lib/classes/naming';
import { nextPromotionGrade } from '@/lib/classes/class-promotion';
import { academicYearStart, liveAcademicSession } from '@/lib/reports/academic-period';
import { cleanStudentName } from '@/lib/students/clean-name';
import { misread, nameWords, oneSlip, rankLearners, sharedNames } from '@/lib/students/learner-match';

/**
 * What a consent form may say about a child we already have.
 *
 * The parent is right about the child's name and gender, so the form corrects them.
 * Class and grade are ours: a form can be a year old and the learner has moved up since.
 * Nothing is taken from a line that names a different child, so a brother is never renamed.
 */
export type ChildOnForm = { name: string; gender: string; age: string; dob: string; className: string;
  /** The day staff corrected this line. The class and age are true from then, not from the day the form was sent. */ correctedOn?: string };

export function childOnForm(responseData: Record<string, unknown> | null | undefined, index: number): ChildOnForm {
  const rd = responseData ?? {};
  const row = (Array.isArray(rd.children) ? (rd.children as Array<Record<string, unknown>>)[index] : null) ?? {};
  // The single-child answers describe the first child only, never a brother or sister.
  const say = (key: string) => String(row[key] ?? '').trim() || (index === 0 ? String(rd[`child_${key}`] ?? '').trim() : '');
  return { name: say('name'), gender: say('gender'), age: say('age'), dob: say('dob'), className: say('class'), ...(row.corrected_on ? { correctedOn: String(row.corrected_on) } : {}) };
}

const GRADE_WORDS = ['basic', 'primary', 'grade', 'class', 'year'];

/**
 * The class in school a parent typed. "Year 3" and a bare "4" say no level, so the child's age
 * tells primary from secondary. With no age, primary is taken only when the number allows nothing else.
 */
export function gradeOnForm(typed: string | null | undefined, age?: string | number | null): string | null {
  const text = String(typed ?? '').trim().toLowerCase();
  const loose = text.match(/^([a-z]*)\.?\s*0*(\d{1,2})\b/);
  if (loose) {
    const [, word, digits] = loose;
    const n = Number(digits);
    const years = Number.parseInt(String(age ?? ''), 10);
    if (!word || word === 'year' || word === 'yr' || word === 'class') {
      if (n >= 7 && n <= 12) return n <= 9 ? `JSS ${n - 6}` : `SS ${n - 9}`;
      if (n >= 1 && n <= 6) return n > 3 || (years > 0 && years < 11) ? `Basic ${n}` : years >= 11 ? `JSS ${n}` : null;
      return null;
    }
    if (n >= 1 && n <= 6 && GRADE_WORDS.some((w) => oneSlip(w, word))) return `Basic ${n}`;
  }
  const grade = canonicalGrade(typed);
  return grade && (SINGLE_GRADES as readonly string[]).includes(grade) ? grade : null;
}

export type ChildToday = {
  /** The class on the form, on the day it was sent. */ gradeThen: string | null;
  /** The class they should be in now. Null after SS 3, or when the form does not say. */ grade: string | null;
  /** A close guess: the form gives an age, not a birthday. */ age: number | null;
  /** School years that have begun since. */ sessions: number;
};

const ladder = SINGLE_GRADES as readonly string[];

/** A form stays as it was sent, but the child grows and moves up. This is the child today. */
export function childToday(child: Pick<ChildOnForm, 'className' | 'age' | 'correctedOn'>, formSentOn: string | Date | null | undefined, now = new Date()): ChildToday {
  const sentOn = child.correctedOn || formSentOn;
  const sent = sentOn ? new Date(sentOn) : now;
  const from = Number.isNaN(sent.getTime()) || sent > now ? now : sent;
  const year = (d: Date) => academicYearStart(liveAcademicSession(d).periodLabel);
  const sessions = Math.max(0, year(now) - year(from));
  const gradeThen = gradeOnForm(child.className, child.age);
  const age = Number.parseInt(child.age, 10);
  return {
    gradeThen,
    grade: gradeThen ? ladder[ladder.indexOf(gradeThen) + sessions] ?? null : null,
    age: age > 0 ? age + Math.round((now.getTime() - from.getTime()) / (365.25 * 86_400_000)) : null,
    sessions,
  };
}

/** Our class fits the form when it is the one then, the one now, or a step between. Some schools go from Basic 5 to JSS 1. */
export function gradesAgree(form: ChildToday, ours: string | null | undefined): boolean {
  const mine = canonicalGrade(ours);
  if (!form.gradeThen || !mine) return false;
  let skip: string | null = form.gradeThen;
  for (let i = 0; i <= form.sessions; i++) {
    if (mine === ladder[ladder.indexOf(form.gradeThen) + i] || mine === skip) return true;
    skip = nextPromotionGrade(skip);
  }
  return false;
}

/** Our class is still behind where the form puts the child now: they may not have been moved up. */
export function isBehind(form: ChildToday, ours: string | null | undefined): boolean {
  const mine = ladder.indexOf(canonicalGrade(ours) ?? '');
  return Boolean(form.grade) && mine >= 0 && mine < ladder.indexOf(form.grade!);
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

/**
 * The learner a form means when our own list has the name spelt badly. Two names must fit, the class must
 * fit, and nobody else in the school may fit. Anything less stays a question.
 */
export function misspeltLearner<T extends { full_name: string | null; grade?: string | null; gender?: string | null }>(child: ChildOnForm, sentOn: string | Date | null | undefined, pool: readonly T[]): T | null {
  const fits = pool.filter((l) => sharedNames(child.name, l.full_name) >= 2);
  if (fits.length !== 1) return null;
  const [one] = fits, theirs = child.gender.toLowerCase()[0], ours = String(one.gender ?? '').toLowerCase()[0];
  if (theirs && ours && theirs !== ours) return null;
  return gradesAgree(childToday(child, sentOn), one.grade) ? one : null;
}

/** The parent's spelling on our record. Names the form leaves out are kept. */
export function parentSpelling(formName: string, ourName: string | null | undefined): string | null {
  const theirs = nameWords(formName), ours = nameWords(ourName);
  if (theirs.length < 2 || sharedNames(formName, ourName) < 2) return null;
  const spelt = theirs.length >= ours.length ? theirs : ours.map((word) => theirs.find((t) => t === word) ?? theirs.find((t) => misread(t, word)) ?? word);
  return [...spelt].sort().join(' ') === [...ours].sort().join(' ') ? null : cleanStudentName(theirs.length >= ours.length ? formName : spelt.join(' '));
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
