import type { SupabaseClient } from '@supabase/supabase-js';
import { analyzeCbtExamQuestions } from '@/lib/cbt/key-audit';
import { answersAreOut, mostMissed } from '@/lib/cbt/practice';
import { termAverages, type TermAverage } from '@/lib/reports/term-averages';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';

export type ExamInsight = {
  id: string;
  title: string;
  className: string | null;
  schoolName: string | null;
  wrote: number;
  toMark: number;
  /** Null until at least one learner's mark is finished. */
  average: number | null;
  passed: number;
  finished: number;
  /** Questions whose saved answer looks wrong. Marks change when they are corrected. */
  doubtful: number;
  /** Null while the answers are still kept from the person looking. */
  missed: Array<{ text: string; missed: number; of: number }> | null;
};
export type LearningInsights = { terms: Array<{ id: string; name: string }>; termId: string | null; exams: ExamInsight[]; averages: TermAverage[] };
/** Undefined means every school. An empty list means nothing. `teacherId` also opens tests the teacher set without a class. */
export type InsightScope = { schoolIds?: string[]; classIds?: string[]; teacherId?: string; sees: 'staff' | 'school' };

const SENT = (s: any) => s.status !== 'in_progress';
const plain = (text: unknown) => String(text ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export function examInsight(exam: any, questions: any[], sessions: any[], sees: InsightScope['sees']): ExamInsight {
  const sent = sessions.filter(SENT);
  const done = sent.filter((s) => !s.needs_grading && s.status !== 'pending_grading' && s.score != null);
  const audit = analyzeCbtExamQuestions(questions, sent);
  return {
    id: exam.id,
    title: exam.title,
    className: exam.classes?.name ?? null,
    schoolName: exam.schools?.name ?? null,
    wrote: sent.length,
    toMark: sent.length - done.length,
    average: done.length ? Math.round(done.reduce((sum, s) => sum + Number(s.score), 0) / done.length) : null,
    passed: done.filter((s) => Number(s.score) >= (exam.passing_score ?? 50)).length,
    finished: done.length,
    doubtful: audit.flaggedCount,
    missed: sees === 'school' && !answersAreOut(exam) ? null
      : mostMissed(questions, audit).map((row) => ({ text: plain(row.question.question_text), missed: row.missed, of: row.of })),
  };
}

/** What learners found hard, from the tests they really wrote, and how results move from term to term. */
export async function loadLearningInsights(db: SupabaseClient<any>, scope: InsightScope, termId: string | null): Promise<LearningInsights> {
  const inScope = (query: any) => {
    if (scope.schoolIds) query = query.in('school_id', scope.schoolIds);
    if (scope.classIds) query = query.in('class_id', scope.classIds);
    return query;
  };
  const read = async (query: any): Promise<any[]> => {
    const { data, error } = await allRows<any>(query);
    if (error) throw new Error(error.message);
    return data ?? [];
  };
  const columns = 'id, title, term_id, class_id, school_id, passing_score, is_active, end_date, metadata, created_at, classes(name), schools(name)';
  const [own, setByMe, reports] = await Promise.all([
    read(inScope(db.from('cbt_exams').select(columns))),
    scope.teacherId ? read(db.from('cbt_exams').select(columns).eq('created_by', scope.teacherId).is('class_id', null)) : [],
    read(inScope(db.from('student_progress_reports').select('id, report_term, report_period, overall_score, theory_score, practical_score').eq('is_published', true))),
  ]);
  const exams = [...new Map([...own, ...setByMe].map((exam) => [exam.id, exam])).values()];
  const some = async (table: string, select: string, ids: string[]) => {
    // Each exam is read on its own pages, so a big class is never cut short.
    const rows = await Promise.all(ids.map((id) => read(db.from(table).select(select).eq('exam_id', id))));
    return rows.flat();
  };
  const counts = await fetchRowsByIds<any>(exams.map((e) => e.id), (batch) => allRows<any>(db.from('cbt_sessions').select('id, exam_id, status').in('exam_id', batch) as any) as any);
  if (counts.error) throw new Error(counts.error.message);
  const written = new Set(counts.data.filter(SENT).map((s) => s.exam_id));
  const used = exams.filter((exam) => written.has(exam.id));
  const { data: allTerms, error } = await db.from('academic_terms').select('id, term_label, academic_year').order('start_date', { ascending: false });
  if (error) throw new Error(error.message);
  const terms = (allTerms ?? []).filter((t: any) => used.some((e) => e.term_id === t.id)).map((t: any) => ({ id: t.id, name: `${t.term_label} ${t.academic_year}` }));
  const chosen = terms.find((t) => t.id === termId)?.id ?? terms[0]?.id ?? null;
  const shown = used.filter((exam) => exam.term_id === chosen);
  const ids = shown.map((exam) => exam.id);
  const [questions, sessions] = await Promise.all([some('cbt_questions', '*', ids), some('cbt_sessions', 'id, exam_id, score, status, needs_grading, answers', ids)]);
  return {
    terms,
    termId: chosen,
    exams: shown
      .map((exam) => examInsight(exam, questions.filter((q) => q.exam_id === exam.id), sessions.filter((s) => s.exam_id === exam.id), scope.sees))
      .sort((a, b) => (a.average ?? 101) - (b.average ?? 101) || a.title.localeCompare(b.title)),
    averages: termAverages(reports),
  };
}
