import { gradeCbtSubmission } from '@/lib/cbt/grading';
import { logAudit } from '@/lib/audit/log';
import { waitsForMarking } from '@/lib/cbt/final-score';

type Db = any;

const DONE_FIELDS = 'id, score, status, needs_grading, manual_scores, grading_notes, end_time';
/** Slow networks get this long after the bell. */
export const GRACE_MS = 30_000;

export function cbtDeadlineMs(session: { start_time?: string | null }, exam: { duration_minutes?: number | null; end_date?: string | null }) {
  const deadlines: number[] = [];
  if (session.start_time && exam.duration_minutes) {
    const start = new Date(session.start_time).getTime();
    if (Number.isFinite(start)) deadlines.push(start + Number(exam.duration_minutes) * 60_000);
  }
  if (exam.end_date) {
    const end = new Date(exam.end_date).getTime();
    if (Number.isFinite(end)) deadlines.push(end);
  }
  return deadlines.sort((a, b) => a - b)[0] ?? null;
}

export function hasAnswers(answers: unknown): answers is Record<string, unknown> {
  return !!answers && typeof answers === 'object' && !Array.isArray(answers) && Object.keys(answers).length > 0;
}

/**
 * The one door from an exam to the learner's draft result.
 * Handing in, running out of time, a teacher's marking and a re-mark all come through here.
 * It never stops the exam work itself: a result that could not be filled is logged, not thrown.
 */
export async function passScoreToResult(
  admin: Db,
  sitting: { user_id?: string | null; score?: unknown; status?: unknown; needs_grading?: unknown; answers?: unknown },
  examRow: any,
): Promise<string | undefined> {
  if (!sitting.user_id || waitsForMarking(sitting) || sitting.score == null) return undefined;
  if (examRow?.metadata?.result_eligible === false) return undefined;
  try {
    const { syncCbtScoreToDraftReport } = await import('@/lib/reports/auto-sync-cbt');
    const outcome = await syncCbtScoreToDraftReport(admin, {
      studentId: sitting.user_id,
      examRow,
      scorePercent: Number(sitting.score),
      answers: sitting.answers,
    });
    if (outcome.action === 'skipped') console.info('[exam-to-result] not filled:', outcome.reason);
    return outcome.reason;
  } catch (cause) {
    console.error('[exam-to-result] failed:', cause instanceof Error ? cause.message : cause);
    return undefined;
  }
}

/** Marks a paper whose time is up, from the answers already saved. */
export async function finalizeExpiredSession(admin: Db, existing: any, examRow: any) {
  const { data: questionRows, error: questionsErr } = await admin
    .from('cbt_questions')
    .select('id, question_type, options, correct_answer, points, metadata')
    .eq('exam_id', examRow.id)
    .order('order_index');

  if (questionsErr) throw new Error(questionsErr.message);
  if (!questionRows || questionRows.length === 0) {
    throw new Error('This exam has no questions configured');
  }

  // Once the deadline has elapsed, only answers persisted by the 10-second
  // autosave are admissible. Accepting a fresh request body here would allow
  // answers to be supplied after time expired.
  const cleanAnswers = hasAnswers(existing.answers) ? existing.answers : {};
  const grading = gradeCbtSubmission(examRow, questionRows, cleanAnswers);
  const gradingNotes = [
    grading.needsGrading ? `Awaiting instructor review for ${grading.manualQuestionCount} subjective question(s).` : null,
    'Auto-finalized by the server when the exam deadline elapsed.',
  ].filter(Boolean).join(' ');

  const { data, error } = await admin
    .from('cbt_sessions')
    .update({
      end_time: new Date().toISOString(),
      score: grading.score,
      status: grading.status,
      answers: cleanAnswers,
      manual_scores: grading.manualScores,
      grading_notes: gradingNotes,
      needs_grading: grading.needsGrading,
      updated_at: new Date().toISOString(),
    })
    .eq('id', existing.id)
    .eq('user_id', existing.user_id)
    .eq('status', 'in_progress')
    .select(DONE_FIELDS)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) {
    const { data: finalized, error: finalizedError } = await admin
      .from('cbt_sessions')
      .select(DONE_FIELDS)
      .eq('id', existing.id)
      .eq('user_id', existing.user_id)
      .maybeSingle();
    if (finalizedError) throw new Error(finalizedError.message);
    if (!finalized) throw new Error('The exam session is no longer available');
    return { ...finalized, expired: true, alreadyFinalized: true };
  }
  await logAudit(admin, {
    action: 'auto_finalize_expired_cbt_session',
    actorId: existing.user_id,
    resourceType: 'cbt_session',
    resourceId: existing.id,
    tableName: 'cbt_sessions',
    oldValues: { status: existing.status ?? null },
    newValues: { status: data.status, score: data.score, needs_grading: data.needs_grading, exam_id: examRow.id },
  }).catch(() => {});
  await passScoreToResult(admin, { ...data, user_id: existing.user_id, answers: cleanAnswers }, examRow);
  return {
    ...data,
    correct: grading.correct,
    passed: grading.score >= Number(examRow.passing_score ?? 70),
    expired: true,
  };
}

/**
 * Learners whose phone went off never come back to press submit, so their paper stayed open for
 * months and no teacher saw it. This closes them. An exam with no time limit is left alone.
 */
export async function finishForgottenSittings(admin: Db, limit = 25): Promise<{ closed: number; failed: number }> {
  const { data, error } = await admin
    .from('cbt_sessions')
    .select('id, user_id, status, start_time, answers, cbt_exams!inner(id, title, class_id, course_id, term_id, school_id, duration_minutes, end_date, passing_score, metadata)')
    .eq('status', 'in_progress')
    .lt('start_time', new Date(Date.now() - 60 * 60_000).toISOString())
    .order('start_time', { ascending: true })
    .limit(limit);
  if (error) throw new Error(error.message);
  let closed = 0;
  let failed = 0;
  for (const row of data ?? []) {
    const exam = Array.isArray(row.cbt_exams) ? row.cbt_exams[0] : row.cbt_exams;
    const deadline = cbtDeadlineMs(row, exam);
    if (!deadline || Date.now() <= deadline + GRACE_MS) continue;
    try {
      await finalizeExpiredSession(admin, row, exam);
      closed += 1;
    } catch (cause) {
      failed += 1;
      console.error('[forgotten-exam]', row.id, cause instanceof Error ? cause.message : cause);
    }
  }
  return { closed, failed };
}
