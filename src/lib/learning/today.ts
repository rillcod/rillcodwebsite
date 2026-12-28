/**
 * What a learner should do now. One thing at a time, chosen by the system from what is really waiting,
 * so a child never has to read a list of tools and guess.
 */
import { learnerSubmissionState } from '@/lib/assignments/learner-state';
import { parseGrade } from '@/lib/classes/naming';
import { playLevel } from '@/lib/practice/steps';

export type Task = { key: string; kind: 'exam' | 'fix' | 'lesson' | 'late' | 'work' | 'team' | 'cards'; title: string; about: string; button: string; href: string };
type Work = { id: string; title: string; due_date: string | null; assignment_type?: string | null; assignment_submissions?: Array<{ status?: string | null }> | null };
export type Waiting = {
  exams?: ReadonlyArray<{ id: string; title: string; duration_minutes: number | null; start_date: string | null; session_status: string | null }>;
  lesson?: { id: string; title: string } | null;
  works?: readonly Work[];
  team?: { path: string; name: string; next: string | null; role: string | null } | null;
  cards?: number;
};

/** Younger learners get bigger pictures and fewer words. An unknown grade keeps the calm look. */
export const kidLook = (grade: string | null | undefined): boolean => Boolean(grade) && (Boolean(parseGrade(grade)) || /nursery|kg|kindergarten|reception/i.test(grade!)) && playLevel(grade) !== 'older';

const DAY = 86_400_000;
const dayOf = (time: number) => Math.floor((time + 3_600_000) / DAY);
/** When work is due, the way a person says it. */
export function dueWords(due: string | null, now: number): string {
  const at = due ? Date.parse(due) : NaN;
  if (!Number.isFinite(at)) return 'No last day';
  const days = dayOf(at) - dayOf(now);
  if (at < now) return days === 0 ? 'It was for today' : days === -1 ? 'It was for yesterday' : `${-days} days late`;
  return days === 0 ? 'For today' : days === 1 ? 'For tomorrow' : days < 7 ? `For ${new Date(at).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Africa/Lagos' })}` : `For ${new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' })}`;
}

/** Everything waiting, the most pressing first. */
export function whatNow({ exams = [], lesson, works = [], team, cards = 0 }: Waiting, now: number): Task[] {
  const open = exams.filter((exam) => exam.session_status === 'in_progress' || (!exam.session_status && !(Date.parse(exam.start_date ?? '') > now)))
    .sort((a, b) => Number(b.session_status === 'in_progress') - Number(a.session_status === 'in_progress'));
  const status = (work: Work) => work.assignment_submissions?.[0]?.status ?? 'missing';
  const waiting = works.filter((work) => learnerSubmissionState(status(work)) === 'action');
  const time = (work: Work) => { const at = Date.parse(work.due_date ?? ''); return Number.isFinite(at) ? at : Infinity; };
  const back = (work: Work) => status(work) === 'returned_for_revision';
  const task = (work: Work, kind: Task['kind']): Task => ({
    key: `work-${work.id}`, kind, title: work.title, href: work.assignment_type === 'project' ? `/dashboard/projects/${work.id}` : `/dashboard/assignments/${work.id}`,
    about: kind === 'fix' ? 'Your teacher asked for a change' : dueWords(work.due_date, now), button: kind === 'fix' ? 'Make it better' : work.assignment_type === 'project' ? 'Do my project' : 'Do my assignment',
  });
  const sorted = [...waiting].sort((a, b) => time(a) - time(b));
  const late = sorted.filter((work) => !back(work) && time(work) < now);
  return [
    ...open.map((exam): Task => ({ key: `exam-${exam.id}`, kind: 'exam', title: exam.title, about: exam.session_status ? 'You have started. Your answers are saved' : `It takes ${exam.duration_minutes ?? 60} minutes`, button: exam.session_status ? 'Go on with my exam' : 'Start my exam', href: `/dashboard/cbt/${exam.id}/take` })),
    ...sorted.filter(back).map((work) => task(work, 'fix')),
    ...(lesson ? [{ key: `lesson-${lesson.id}`, kind: 'lesson', title: lesson.title, about: 'Your lesson this week', button: 'Open my lesson', href: `/dashboard/lessons/${lesson.id}` } satisfies Task] : []),
    ...late.map((work) => task(work, 'late')),
    ...sorted.filter((work) => !back(work) && !late.includes(work)).map((work) => task(work, 'work')),
    ...(team?.next ? [{ key: 'team', kind: 'team', title: team.next, about: `With ${team.name}${team.role ? `. You are the ${team.role.toLowerCase()}` : ''}`, button: 'Work with my team', href: team.path } satisfies Task] : []),
    ...(cards > 0 ? [{ key: 'cards', kind: 'cards', title: `${cards} practice card${cards === 1 ? '' : 's'}`, about: 'A few minutes, so you do not forget', button: 'Practise now', href: '/dashboard/flashcards' } satisfies Task] : []),
  ];
}
