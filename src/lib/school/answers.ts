import { helpReason, type PartKey, type SchoolLearner, type SchoolPictureData } from './picture';

/** The questions a school owner asks, answered in one plain line each, only from what is recorded. */
export const PART_NAMES: Record<PartKey, string> = {
  theory: 'Exams', assessment: 'Tests', practical: 'Practical work and projects', classwork: 'Class work', assignments: 'Homework', attendance: 'Attendance',
};
const ORDER: PartKey[] = ['theory', 'assessment', 'practical', 'classwork', 'assignments'];
/** Fewer than this many learners says nothing about the school. */
const FEWEST = 3;
const mean = (all: number[]) => Math.round(all.reduce((a, b) => a + b, 0) / all.length);
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-NG')} ${n === 1 ? one : many}`;
const listed = (all: string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
export const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`;
export const longDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export type PartScore = { key: PartKey; name: string; average: number; learners: number };
export function partScores(learners: readonly SchoolLearner[]): PartScore[] {
  return ORDER.flatMap((key) => {
    const marks = learners.flatMap((l) => (l.parts[key] == null ? [] : [l.parts[key]!]));
    return marks.length < FEWEST ? [] : [{ key, name: PART_NAMES[key], average: mean(marks), learners: marks.length }];
  });
}

export type Presence = { percent: number; learners: number; from: 'register' | 'report cards' };
/** The register when lessons were marked; otherwise the attendance the teacher wrote on the report cards. */
export function presence(learners: readonly SchoolLearner[]): Presence | null {
  const marked = learners.filter((l) => l.attendance && l.attendance.marked > 0);
  const held = marked.reduce((n, l) => n + l.attendance!.marked, 0);
  if (held) return { percent: Math.round((marked.reduce((n, l) => n + l.attendance!.came, 0) / held) * 100), learners: marked.length, from: 'register' };
  const written = learners.flatMap((l) => (l.parts.attendance == null ? [] : [l.parts.attendance]));
  return written.length < FEWEST ? null : { percent: mean(written), learners: written.length, from: 'report cards' };
}

export type Answer = { ask: string; say: string };
type Key = 'done' | 'result' | 'better' | 'parts' | 'come' | 'help' | 'best' | 'teachers' | 'money' | 'book' | 'topics' | 'next';

/** A question with nothing recorded behind it has no answer here; `stillToCome` names it instead. */
export function schoolAnswers(data: SchoolPictureData): Partial<Record<Key, Answer>> {
  const { learners, change, history, more } = data;
  const out: Partial<Record<Key, Answer>> = {};
  const scored = learners.filter((l) => l.score != null);
  const passed = scored.filter((l) => l.score! >= 50).length;
  if (scored.length) out.result = { ask: 'How are our learners doing?', say: passed === scored.length ? `Every learner with a result scored 50 or more.` : `${passed} of ${scored.length} learners with a result scored 50 or more.` };

  const { reports, exams, works, lessons } = data.activity;
  const doneHere = [reports && count(reports, 'report card'), exams && `${count(exams, 'exam')} written`, works && `${count(works, 'piece', 'pieces')} of class work`, lessons && `${count(lessons, 'lesson')} with a register`].filter((x): x is string => !!x);
  if (doneHere.length) out.done = { ask: 'What has been done?', say: `${listed(doneHere)}.` };

  if (change) {
    const by = change.after - change.before;
    const who = `The ${change.learners} learners with results in both terms`;
    out.better = { ask: 'Are they getting better?', say: by > 0 ? `Yes. ${who} went up by ${by}.` : by < 0 ? `Not this time. ${who} went down by ${-by}.` : `They held steady. ${who} kept the same average.` };
  } else if (history.length) out.better = { ask: 'Are they getting better?', say: history.length > 1 ? `Too few learners have results in both terms to say yet.` : `${history[0].label} is the first term on record. The next one will show it.` };

  const parts = partScores(learners);
  if (parts.length > 1) {
    const [high, low] = [[...parts].sort((a, b) => b.average - a.average)[0], [...parts].sort((a, b) => a.average - b.average)[0]];
    out.parts = { ask: 'What are they good at?', say: high.average === low.average ? `They do equally well in everything, at ${high.average}%.` : `${high.name}, at ${high.average}%. ${low.name} ${low.key === 'theory' || low.key === 'assessment' ? 'need' : 'needs'} the most work, at ${low.average}%.` };
  }

  const came = presence(learners);
  if (came) out.come = { ask: 'Do they come to class?', say: came.percent >= 75 ? `Yes. Attendance is ${came.percent}%.` : came.percent >= 50 ? `Not always. Attendance is ${came.percent}%.` : `Too many lessons are missed. Attendance is ${came.percent}%.` };

  const help = learners.filter((l) => helpReason(l));
  if (scored.length || came) out.help = { ask: 'Who needs our help?', say: help.length ? `${count(help.length, 'learner')}. Press a name to see why.` : 'Nobody stands out from the records.' };

  const top = Math.max(0, ...scored.map((l) => l.score!));
  if (top >= 50) {
    const first = scored.filter((l) => l.score === top).map((l) => l.name);
    out.best = { ask: 'Who is doing best?', say: first.length > 2 ? `${first.length} learners share the top score, ${top}%.` : `${listed(first)}, with ${top}%.` };
  }

  if (more.topics?.classes.length) {
    const now = [...new Set(more.topics.classes.flatMap((c) => c.weeks.filter((w) => w.when === 'now').map((w) => w.topic)))];
    const taught = more.topics.classes.reduce((n, c) => n + c.weeks.filter((w) => w.when === 'taught').length, 0);
    out.topics = {
      ask: 'What are they learning?',
      say: now.length === 1 ? `This week: ${now[0]}.` : now.length ? `This week there are ${now.length} different topics across the classes.`
        : more.topics.state === 'finished' ? `${more.topics.term} is over. ${taught ? `${count(taught, 'week')} of lessons marked as taught.` : 'These were its topics.'}` : `These are the topics for ${more.topics.term}.`,
    };
  }
  if (more.teachers?.length) {
    const first = more.teachers[0];
    out.teachers = { ask: 'Who teaches them?', say: more.teachers.length === 1 ? `${first.name}${first.classes.length > 1 ? `, in all ${first.classes.length} classes` : ''}.` : `${more.teachers.length} teachers: ${listed(more.teachers.map((t) => t.name))}.` };
  }
  if (more.money) {
    const { owed, invoices, late, due } = more.money;
    out.money = { ask: 'Do we owe anything?', say: !invoices ? 'No. There is nothing to pay.' : `Yes, ${naira(owed)} on ${count(invoices, 'invoice')}.${due ? ` ${late ? 'It was due' : 'It is due'} on ${longDay(due)}.` : ''}` };
  }
  if (more.book) out.book = { ask: 'Is there a full report to keep?', say: `Yes. The school report for ${more.book.term} is ready.` };
  if (more.nextTerm) out.next = { ask: 'What comes next?', say: `${more.nextTerm.label} starts on ${longDay(more.nextTerm.starts)}.` };
  return out;
}

/** What an owner would expect and does not have yet, said plainly. */
export function stillToCome(data: SchoolPictureData): string[] {
  const { more } = data;
  return [
    data.waiting && data.currentTerm && `Results for ${data.currentTerm}`,
    !data.waiting && !data.learners.some((l) => l.score != null) && `Results for ${data.term.label}`,
    !presence(data.learners) && `Attendance for ${data.term.label}`,
    !more.book && !more.failed.includes('report book') && 'The full school report',
    more.photos && !more.photos.length && 'Photos of your classes at work',
  ].filter((x): x is string => !!x);
}
