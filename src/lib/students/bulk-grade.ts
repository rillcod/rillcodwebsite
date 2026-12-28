import { canonicalGrade, cleanGrade, SINGLE_GRADES } from '@/lib/classes/naming';

// Canonical school-grade tokens accepted in pasted bulk-registration text.
// The final optional letter/number is the arm and is stored separately.
const BULK_GRADE_RE =
  /\b((?:NURSERY|NUR|KINDERGARTEN|KG|RECEPTION|BASIC|PRIMARY|PRY|GRADE|JSS|JS|SSS|SS)\s*[1-6])\s*([A-D])?\b/i;

export type ParsedBulkGrade = {
  grade: string;
  arm: string | null;
};

export function parseBulkGrade(text: string): ParsedBulkGrade | null {
  const match = text.match(BULK_GRADE_RE);
  if (!match) return null;
  const grade = cleanGrade(match[1]);
  if (!grade) return null;
  return { grade, arm: match[2]?.toUpperCase() ?? null };
}

const LEVEL = '(?:nursery|nur|kindergarten|kg|basic|primary|pry|grade|year|junior\\s+secondary(?:\\s+school)?|senior\\s+secondary(?:\\s+school)?|j\\.?\\s?s\\.?(?:\\s?s\\.?)?|s\\.?\\s?s\\.?(?:\\s?s\\.?)?)';
const NUMBER = '(?:[1-6]|one|two|three|four|five|six|iii|ii|iv|vi|v|i)';
const STARTS_WITH_GRADE = new RegExp('^[^\\p{L}\\d]*(?:class\\b[^\\p{L}\\d]*)?(' + LEVEL + ')[\\s.\\-–—]*(' + NUMBER + ')(?:[\\s.\\-–—]*([a-d]))?(?![\\p{L}\\d])(.*)$', 'iu');
const MORE_GRADES = new RegExp('^\\s*(?:-|–|—|to|&|and|,|/)\\s*(?:' + LEVEL + '\\s*)?[1-6](?![\\p{L}\\d])', 'iu');
const NUMBERS: Record<string, number> = { one: 1, i: 1, two: 2, ii: 2, three: 3, iii: 3, four: 4, iv: 4, five: 5, v: 5, six: 6, vi: 6 };
/** Words that sit beside a class in a heading and are never a learner. */
const HEADING_WORDS = new Set('student students learner learners pupil pupils list lists name names class classes boy boys girl girls arm section register roll set session term first second third total number of the and for in gold silver diamond ruby emerald blue red green yellow white purple pink orange'.split(' '));

export type GradeHeading = {
  /** Null when the heading names several classes ("JSS 1-3"), so nobody is given a guess. */
  grade: string | null;
  arm: string | null;
  /** Names written on the heading line itself: "JSS 2: Ada Obi, Sam Agha". */
  names: string;
};

function startingGrade(line: string) {
  const m = line.match(STARTS_WITH_GRADE);
  if (!m) return null;
  const letters = m[1].toLowerCase().replace(/[^a-z]/g, '');
  const level = letters.startsWith('js') || letters.startsWith('junior') ? 'JSS'
    : letters.startsWith('ss') || letters.startsWith('senior') ? 'SS' : letters;
  const number = NUMBERS[m[2].toLowerCase()] ?? Number(m[2]);
  const grade = canonicalGrade(level + ' ' + number);
  return {
    grade: grade && (SINGLE_GRADES as readonly string[]).includes(grade) ? grade : null,
    arm: m[3]?.toUpperCase() ?? null,
    rest: m[4],
  };
}

/**
 * A line that says which class the names under it belong to: "JSS2", "J.S.S 2 STUDENTS",
 * "JSS TWO:", "JSS 2 (15)", or "C" and "3B" once a class has been given.
 * A missed heading would become a learner, and the names below would get the class above.
 */
export function readGradeHeading(line: string, current?: string | null): GradeHeading | null {
  if (current) {
    const arm = line.match(/^\W*(?:(?:arm|class|section)\W*)?([1-6])?\s*([a-d])\W*$/i);
    if (arm) {
      return { grade: arm[1] ? canonicalGrade(current.replace(/\d+/, arm[1])) : current, arm: arm[2].toUpperCase(), names: '' };
    }
  }
  const found = startingGrade(line);
  if (!found) return null;
  const several = found.rest.match(MORE_GRADES);
  const rest = several ? found.rest.slice(several[0].length) : found.rest;
  const words = rest.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  const heading = { grade: several ? null : found.grade, arm: several ? null : found.arm };
  if (words.every((w) => HEADING_WORDS.has(w))) return { ...heading, names: '' };
  const colon = rest.match(/^([^:]*):\s*(.+)$/);
  if (colon && colon[1].toLowerCase().split(/[^\p{L}]+/u).filter(Boolean).every((w) => HEADING_WORDS.has(w))) {
    return { ...heading, names: colon[2] };
  }
  return null;
}

/** "JSS 2 Ada Obi" has the grade first. Written as "Ada Obi - JSS 2" so every reader agrees. */
export function gradeLast(line: string): string {
  const found = startingGrade(line);
  const name = found?.rest.replace(/^[^\p{L}]+/u, '').trim();
  return found?.grade && name && name.length > 1 ? name + ' - ' + found.grade + (found.arm ?? '') : line;
}

const ENDS_WITH_GRADE = new RegExp('^(.*\\p{L}{2}.*?)[\\s\\-–—|,(]+(?:in\\s+)?((?:class\\s+)?' + LEVEL + '[\\s.\\-–—]*' + NUMBER + '(?:[\\s.\\-–—]*[a-d])?)[\\s).]*$', 'iu');

/** "Ada Obi JSS Two B" and "Ada Obi in j.s.s 2" are written as "Ada Obi - JSS 2B" so every reader agrees. */
export function tidyGradeAtEnd(line: string): string {
  const m = line.match(ENDS_WITH_GRADE);
  const found = m && startingGrade(m[2]);
  return m && found?.grade ? `${m[1].replace(/(?:[\s\-–—|,(]+(?:in|class))*[\s\-–—|,(]*$/i, '')} - ${found.grade}${found.arm ?? ''}` : line;
}

const SEX_AT_END = /(?:[\s,|(\-–—]+(male|female|boy|girl)|\s*[,|(\t]\s*(m|f)|(?<=\d\s*[a-d]?)\s+(m|f))\)?\s*$/i;

/** Class lists often carry a column for boy or girl. It is taken off the end of the line so it never becomes part of a name. */
export function takeSex(line: string): { line: string; sex: 'male' | 'female' | null } {
  const m = line.match(SEX_AT_END);
  if (!m || !m.index) return { line, sex: null };
  return { line: line.slice(0, m.index).trim(), sex: /^(m|male|boy)$/i.test(m[1] ?? m[2] ?? m[3]) ? 'male' : 'female' };
}

export function isBulkGradeHeader(line: string): boolean {
  const heading = readGradeHeading(line);
  return Boolean(heading && !heading.names);
}

export function stripBulkGrade(text: string): string {
  return text.replace(BULK_GRADE_RE, '').replace(/\s{2,}/g, ' ').trim();
}

