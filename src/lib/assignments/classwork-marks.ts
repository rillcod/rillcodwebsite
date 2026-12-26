/** Marks from exercise books: the teacher types what is written in the book, and the system keeps its own scale. */
export type Classwork = { id: string; title: string; max_points?: number | null; due_date?: string | null; is_active?: boolean | null };
export type SavedMark = { id: string; assignment_id: string; portal_user_id?: string | null; user_id?: string | null; grade: number | null; version?: number; feedback?: string | null };

export const OUT_OF_CHOICES = [5, 10, 20, 50, 100];

const fullMark = (work: Classwork) => (Number(work.max_points) > 0 ? Number(work.max_points) : 100);

/** Work set for 100 is still marked out of 10 in the book, so start there. */
export function startOutOf(work: Classwork): number {
  const max = fullMark(work);
  return max === 100 ? 10 : max;
}

/** 8 out of 10 in the book is 80 of 100 on record. */
export function toRecord(typed: string, outOf: number, work: Classwork): number | null {
  if (!typed.trim() || bookMarkError(typed, outOf)) return null;
  return Math.round((Number(typed) / outOf) * fullMark(work));
}

/** The record shown the way the teacher marks. */
export function toBook(grade: number | null | undefined, outOf: number, work: Classwork): string {
  if (grade === null || grade === undefined) return '';
  const exact = (grade / fullMark(work)) * outOf;
  // The record is a whole number, so 1 of 15 is kept as 7 of 100. Give back the 1 that was typed, not 1.1.
  const whole = Math.round(exact);
  return String(toRecord(String(whole), outOf, work) === grade ? whole : Math.round(exact * 10) / 10);
}

export function bookMarkError(typed: string, outOf: number): string | null {
  if (!typed.trim()) return null;
  const mark = Number(typed);
  if (!Number.isFinite(mark) || mark < 0) return 'Use a number.';
  return mark > outOf ? `The most is ${outOf}.` : null;
}

export function markOf(marks: SavedMark[], workId: string, learnerId: string): SavedMark | undefined {
  return marks.find((row) => row.assignment_id === workId && (row.portal_user_id === learnerId || row.user_id === learnerId));
}

/** The newest work the class should have done by now, so the teacher rarely has to choose. */
export function likelyWork(works: Classwork[], now = Date.now()): string {
  const dated = works.filter((work) => work.due_date).sort((a, b) => Date.parse(a.due_date!) - Date.parse(b.due_date!));
  const done = dated.filter((work) => Date.parse(work.due_date!) <= now);
  return (done[done.length - 1] ?? dated[0] ?? works[0])?.id ?? '';
}
