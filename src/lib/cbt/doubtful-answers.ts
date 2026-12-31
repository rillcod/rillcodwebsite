import { allRows } from '@/lib/supabase/fetch-all-rows';
import { analyzeCbtExamQuestions } from './key-audit';

const DONE = new Set(['completed', 'passed', 'failed', 'pending_grading']);

/** For each exam learners have sat: how many questions look as if the wrong answer is saved. Never stops the list from opening. */
export async function countDoubtfulAnswers(db: any, exams: Array<{ id: string; cbt_sessions?: Array<{ status?: string | null }> | null }>): Promise<Map<string, number>> {
  const sat = exams.filter((exam) => (exam.cbt_sessions ?? []).some((one) => DONE.has(String(one.status ?? '')))).map((exam) => exam.id);
  const out = new Map<string, number>();
  if (!sat.length) return out;
  const [questions, sittings] = await Promise.all([
    allRows<any>(db.from('cbt_questions').select('id, exam_id, question_text, question_type, options, correct_answer, points, metadata').in('exam_id', sat).order('id')),
    allRows<any>(db.from('cbt_sessions').select('id, exam_id, status, answers').in('exam_id', sat).order('id')),
  ]);
  if (questions.error || sittings.error) {
    console.error('[exam answers]', (questions.error ?? sittings.error)?.message);
    return out;
  }
  for (const id of sat) {
    const found = analyzeCbtExamQuestions((questions.data ?? []).filter((q: any) => q.exam_id === id), (sittings.data ?? []).filter((s: any) => s.exam_id === id));
    out.set(id, found.brokenKeyCount + found.likelyWrongKeyCount + found.notQuestionCount);
  }
  return out;
}
