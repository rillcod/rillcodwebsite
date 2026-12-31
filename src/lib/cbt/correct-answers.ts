import { logAudit } from '@/lib/audit/log';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { cbtKeyPlaces, getCbtQuestionKeyPolicy, isManualCbtQuestion } from './grading';
import { analyzeCbtExamQuestions, type CbtExamAuditReport } from './key-audit';
import { normalizeCbtOptions } from './print-utils';
import { answersLookUnchosen } from './question-check';
import { remarkSittings } from './remark';
import { secondOpinion, type AskedQuestion } from './second-opinion';

export const CORRECTED = 'cbt_answers_corrected';
/** A few exams a night keeps the free AI within its limit. Exams learners have sat go first. */
const EXAMS_A_NIGHT = 10;
const PATIENCE = 45_000;
const ONE_EXAM = 30_000;
export type Fix = { id: string; answer?: string; leaveOut?: true; was: string };
export type Settled = { fixes: Fix[]; right: string[]; ask: Array<{ id: string; saved: string; says: string }> };

/**
 * What to do about each question, once it has been worked out twice.
 * A line that is no question is left out of the marks. A wrong answer is changed without asking only when it is certain:
 * most learners gave the same answer that was worked out, or nobody had chosen the answers of this exam in the first place.
 * Otherwise a person is asked. An answer a person has set is never touched.
 */
export function settleAnswers(questions: AskedQuestion[], report: CbtExamAuditReport, opinion: ReadonlyMap<string, number>, confirmed = false): Settled {
  const out: Settled = { fixes: [], right: [], ask: [] };
  const worked = questions.filter((q) => opinion.has(q.id));
  const rightNow = worked.filter((q) => cbtKeyPlaces(q, normalizeCbtOptions(q.options, q.question_type)).includes(opinion.get(q.id)!)).length;
  // All in one place AND mostly wrong. A teacher who always writes the right answer first is not a mistake.
  const unchosen = !confirmed && !!answersLookUnchosen(questions) && rightNow * 2 < worked.length;
  for (const q of questions) {
    const found = report.byQuestionId[q.id];
    if (!found || q.metadata?.answer_by === 'person') continue;
    const was = String(q.correct_answer ?? '');
    if (found.anomalies.includes('not_a_question')) { out.fixes.push({ id: q.id, leaveOut: true, was }); continue; }
    if (isManualCbtQuestion(q) || ['award_all', 'exclude'].includes(getCbtQuestionKeyPolicy(q).mode ?? '')) continue;
    const place = opinion.get(q.id);
    if (place === undefined) continue;
    const options = normalizeCbtOptions(q.options, q.question_type), key = cbtKeyPlaces(q, options);
    if (key.includes(place)) { out.right.push(q.id); continue; }
    const most = [...found.optionStats].sort((a, b) => b.count - a.count);
    const learnersAgree = most[0]?.index === place && most[0].count >= 2 && most[0].count > (most[1]?.count ?? 0) && most[0].pct >= 40;
    if (learnersAgree || unchosen || !key.length) out.fixes.push({ id: q.id, answer: options[place], was });
    else if (!confirmed) out.ask.push({ id: q.id, saved: was, says: options[place] });
  }
  return out;
}

/** Every exam of this term is checked once, and again when more learners have sat it. */
export async function correctExamAnswers(db: any, now = new Date()): Promise<{ corrected: Array<{ title: string; questions: number; learners: number }>; ask: number }> {
  const nothing = { corrected: [], ask: 0 };
  const { data: term, error: termError } = await db.from('academic_terms').select('id, start_date').eq('is_current', true).limit(1).maybeSingle();
  if (termError) throw new Error(termError.message);
  if (!term?.start_date) return nothing;
  const { data: sat, error: satError } = await allRows<any>(db.from('cbt_sessions').select('id, exam_id, status, answers').gte('start_time', term.start_date));
  if (satError) throw new Error(satError.message);
  const byExam = new Map<string, any[]>();
  for (const one of sat ?? []) if (['completed', 'passed', 'failed', 'pending_grading'].includes(one.status)) byExam.set(one.exam_id, [...(byExam.get(one.exam_id) ?? []), one]);
  const { data: all, error } = await allRows<any>(db.from('cbt_exams').select('id, title, is_active, passing_score, class_id, course_id, term_id, school_id, metadata, cbt_questions(*)').gte('created_at', term.start_date));
  if (error) throw new Error(error.message);
  const exams = (all ?? []).filter((exam: any) => (byExam.has(exam.id) || exam.is_active) && exam.cbt_questions?.length).sort((a: any, b: any) => (byExam.get(b.id)?.length ?? 0) - (byExam.get(a.id)?.length ?? 0));

  const corrected: Array<{ title: string; questions: number; learners: number }> = [];
  let ask = 0, looked = 0;
  for (const exam of exams) {
    const questions = [...exam.cbt_questions].sort((a: any, b: any) => (a.order_index ?? 0) - (b.order_index ?? 0)) as AskedQuestion[], sittings = byExam.get(exam.id) ?? [];
    const waiting = () => { const now = analyzeCbtExamQuestions(questions, sittings); return now.brokenKeyCount + now.likelyWrongKeyCount; };
    if (exam.metadata?.answers_checked?.sittings === sittings.length || looked >= EXAMS_A_NIGHT || Date.now() - now.getTime() > PATIENCE) { ask += waiting(); continue; }
    looked += 1;
    const open = questions.filter((q) => q.metadata?.answer_by !== 'person' && q.metadata?.answer_right !== String(q.correct_answer ?? ''));
    const opinion = await Promise.race([secondOpinion(open), new Promise<Map<string, number>>((done) => setTimeout(() => done(new Map()), ONE_EXAM))]);
    const { fixes, right, ask: left } = settleAnswers(questions, analyzeCbtExamQuestions(questions, sittings), opinion, !!exam.metadata?.answers_confirmed_at);
    const write = async (id: string, change: { correct_answer?: string }, note: Record<string, unknown>) => {
      const q = questions.find((one) => one.id === id)!;
      const { answer_doubt: _old, ...kept } = (q.metadata ?? {}) as Record<string, unknown>;
      const next = { ...change, metadata: { ...kept, ...note } };
      const { error: saveError } = await db.from('cbt_questions').update(next).eq('id', id).eq('exam_id', exam.id);
      if (saveError) throw new Error(saveError.message);
      Object.assign(q, next);
    };
    for (const fix of fixes) {
      if (fix.leaveOut) await write(fix.id, {}, { answer_by: 'check', key_policy: { mode: 'exclude', updated_at: now.toISOString() } });
      else await write(fix.id, { correct_answer: fix.answer }, { answer_by: 'check', answer_was: fix.was, answer_right: fix.answer });
    }
    for (const id of right) await write(id, {}, { answer_right: String(questions.find((q) => q.id === id)?.correct_answer ?? '') });
    for (const one of left) await write(one.id, {}, { answer_doubt: { saved: one.saved, says: one.says } });
    ask += waiting();
    if (fixes.length) {
      const done = await remarkSittings(db, exam, questions, { save: true, neverLower: true });
      corrected.push({ title: exam.title, questions: fixes.length, learners: done.changes.length });
      await logAudit(db, {
        action: CORRECTED, resourceType: 'cbt_exam', resourceId: exam.id, tableName: 'cbt_questions',
        oldValues: { answers: fixes.map((f) => ({ question: f.id, answer: f.was })), marks: done.changes.map((c) => ({ session: c.session_id, score: c.old_score, status: c.old_status })) },
        newValues: { answers: fixes.map((f) => ({ question: f.id, answer: f.answer ?? 'left out of the marks' })), marks: done.changes.map((c) => ({ session: c.session_id, score: c.new_score, status: c.new_status })), kept_higher_mark: done.kept },
      });
    }
    // When the AI could not be reached nothing is remembered, so the next night tries again.
    const choose = open.some((q) => !isManualCbtQuestion(q));
    if (!choose || opinion.size) {
      const { error: markError } = await db.from('cbt_exams').update({ metadata: { ...(exam.metadata ?? {}), answers_checked: { sittings: sittings.length, at: now.toISOString() } } }).eq('id', exam.id);
      if (markError) console.error('[exam answers]', markError.message);
    }
  }
  return { corrected, ask };
}
