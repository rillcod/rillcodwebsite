/**
 * Instant, honest teacher remarks.
 *
 * Built from the learner's score band, the course and ONLY the work actually
 * recorded, so a remark never mentions something that was not assessed. The
 * score itself is already printed on the card, so it is never repeated here:
 * no percentages, no brackets, just what a teacher would say to a parent.
 */

export interface SmartRemarksInput {
  studentName?: string | null;
  courseName?: string | null;
  currentModule?: string | null;
  nextModule?: string | null;
  overallScore: number;
  recordedLabels?: string[];
}

export interface SmartRemarksOutput {
  keyStrengths: string;
  areasForGrowth: string;
}

export type RemarkBand = 'top' | 'strong' | 'steady' | 'pass' | 'support';

/** Scores in the same band get the same kind of remark. */
export function remarkBand(score: number): RemarkBand {
  if (score >= 85) return 'top';
  if (score >= 70) return 'strong';
  if (score >= 55) return 'steady';
  if (score >= 40) return 'pass';
  return 'support';
}

function firstNameOf(fullName?: string | null): string {
  const clean = String(fullName ?? '').trim().replace(/\s+/g, ' ');
  if (!clean) return 'The learner';
  return clean.split(' ')[0] || 'The learner';
}

function stableVariant(seed: string, count: number): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % Math.max(1, count);
}

/** "the First Test and Examination", "practical work", "this term's work". */
function formatBasis(labels?: string[]): string {
  const words = [...new Set((labels ?? []).map((raw) => {
    const label = raw.replace(/\([^)]*\)/g, '').replace(/&/g, 'and').replace(/\s+/g, ' ').trim();
    if (!label || /attendance/i.test(label)) return '';
    if (/practical|project/i.test(label)) return 'practical work';
    if (/homework|assignment/i.test(label)) return 'homework';
    if (/in-class|classwork|exercise/i.test(label)) return 'class exercises';
    return label;
  }).filter(Boolean))];
  if (words.length === 0 || words.length > 2) return "this term's work";
  const text = words.join(' and ');
  return /test|exam|assessment/i.test(words[0]) ? `the ${text}` : text;
}

const STRENGTHS: Record<RemarkBand, string[]> = {
  top: [
    '{name} did very well in {basis} and understands {topic} with real confidence.',
    '{name} has had an excellent term. The result in {basis} shows how well {topic} has been understood.',
    'We are very proud of {name}, whose result in {basis} shows careful work and a clear understanding of {topic}.',
    '{name} worked to a very high standard in {basis} and has a firm hold on {topic}.',
  ],
  strong: [
    '{name} did well in {basis} and has a good understanding of {topic}.',
    '{name} has had a strong term. The result in {basis} shows that most of {topic} is well understood.',
    'Well done to {name} for a strong result in {basis}. The main ideas in {topic} are clear.',
    '{name} should be pleased with {basis}. It shows a good grasp of {topic}.',
  ],
  steady: [
    '{name} is making steady progress and showed in {basis} that the main ideas in {topic} are coming together.',
    '{name} has a fair understanding of {topic}, and the result in {basis} gives us something good to build on.',
    '{name} can handle the basics of {topic}, as {basis} showed.',
    'The result in {basis} shows that {name} understands a good part of {topic}.',
  ],
  pass: [
    '{name} understands some of the basics of {topic} and is beginning to put them together.',
    '{name} passed {basis} and has made a start with {topic}.',
    'In {basis}, {name} showed that some of the first ideas in {topic} are clear.',
    '{name} has picked up the starting points of {topic} and can build on them with more practice.',
  ],
  support: [
    '{name} took part in {basis}, and we now know which parts of {topic} to work on together.',
    '{name} completed {basis}, which shows us clearly where to begin helping with {topic}.',
    '{name} found {topic} difficult this term, but took part in {basis} and can improve with support.',
  ],
};

const GROWTH: Record<RemarkBand, string[]> = {
  top: [
    'The next step is to try harder tasks without help {next}.',
    'We would like to see {name} take on a bigger project {next}.',
    'Keep the same good habits, and start explaining ideas to classmates {next}.',
    'A small personal project at home would be a good challenge {next}.',
  ],
  strong: [
    'Checking work carefully before handing it in will help {name} reach the very top grades {next}.',
    'A little more practice on the harder questions will make a clear difference {next}.',
    'Going over corrected work each week will help {name} avoid repeating small mistakes {next}.',
    'We encourage {name} to try the harder questions first and ask for help after {next}.',
  ],
  steady: [
    'Going over class notes for a few minutes each week will help {name} feel more confident {next}.',
    'We encourage {name} to ask a question whenever a step is not clear {next}.',
    'Regular practice at home, a little at a time, will bring better results {next}.',
    'Redoing two or three class exercises at home each week will help {next}.',
  ],
  pass: [
    '{name} needs more regular practice on the basics, with help from the teacher {next}.',
    'Short practice at home, two or three times a week, will help {name} catch up {next}.',
    'Please encourage {name} to go over the class examples again and ask for help early {next}.',
  ],
  support: [
    '{name} needs extra help with the basics. Short daily practice at home and time with the teacher will help {next}.',
    'We will go back over the first lessons with {name}, one step at a time. Practice at home will help {next}.',
    'Working on one basic idea at a time, with the teacher and at home, will help {name} grow in confidence {next}.',
  ],
};

export function buildSmartStudentRemarks(input: SmartRemarksInput): SmartRemarksOutput {
  const name = firstNameOf(input.studentName);
  const course = String(input.courseName ?? '').trim() || 'the programme';
  const curMod = String(input.currentModule ?? '').trim();
  const nextMod = String(input.nextModule ?? '').trim();
  const score = Math.max(0, Math.min(100, Math.round(Number(input.overallScore) || 0)));
  const band = remarkBand(score);
  const fill = (template: string) => template
    .replace(/\{name\}/g, name)
    .replace(/\{basis\}/g, formatBasis(input.recordedLabels))
    .replace(/\{topic\}/g, curMod && curMod !== course ? `${curMod} in ${course}` : course)
    .replace(/\{next\}/g, nextMod && !/complete/i.test(nextMod) ? `as we move on to ${nextMod}` : 'next term');
  const seed = `${name}|${course}|${score}`;
  return {
    keyStrengths: fill(STRENGTHS[band][stableVariant(seed, STRENGTHS[band].length)]),
    areasForGrowth: fill(GROWTH[band][stableVariant(`${seed}|growth`, GROWTH[band].length)]),
  };
}
