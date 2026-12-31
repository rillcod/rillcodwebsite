import { gradeCbtWithManualScores, type CbtGradeQuestion } from './grading';
import { isPaperCaptureAnswers } from './paper-capture';
import { passScoreToResult } from './finish-sitting';

const HANDED_IN = new Set(['completed', 'passed', 'failed', 'pending_grading']);
const plain = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

export type MarkChange = { session_id: string; user_id: string; student_name: string; old_score: number | null; new_score: number; delta: number; old_status: string | null; new_status: string; published: boolean };
export type Remarked = { checked: number; changes: MarkChange[]; improved: number; lowered: number; kept: number; oldAverage: number | null; newAverage: number | null };

/**
 * Marks every paper of an exam again from the answers the learners gave. A corrected answer and the
 * nightly check both come through here, so they can never mark differently.
 * `neverLower` is for corrections the system makes by itself: a mistake of ours takes no mark away from a child.
 */
export async function remarkSittings(db: any, exam: any, questions: CbtGradeQuestion[], { save, neverLower = false }: { save: boolean; neverLower?: boolean }): Promise<Remarked> {
  const { data: sessions, error } = await db
    .from('cbt_sessions')
    .select('id, user_id, status, score, answers, manual_scores, grading_notes, portal_users!cbt_sessions_user_id_fkey(full_name)')
    .eq('exam_id', exam.id);
  if (error) throw new Error(error.message);
  const out: Remarked = { checked: 0, changes: [], improved: 0, lowered: 0, kept: 0, oldAverage: null, newAverage: null };
  let before = 0, after = 0;
  for (const session of sessions ?? []) {
    const status = String(session.status ?? '').toLowerCase();
    // Marks copied from a paper exam were given by a person.
    if (!HANDED_IN.has(status) || isPaperCaptureAnswers(session.answers)) continue;
    out.checked += 1;
    const again = gradeCbtWithManualScores(exam, questions, plain(session.answers), plain(session.manual_scores));
    const old = typeof session.score === 'number' ? session.score : null;
    if (neverLower && old !== null && again.score < old) { out.kept += 1; before += old; after += old; continue; }
    before += old ?? again.score;
    after += again.score;
    if (old === again.score && status === again.status) continue;
    const delta = old === null ? 0 : again.score - old;
    if (delta > 0) out.improved += 1; else if (delta < 0) out.lowered += 1;
    let published = false;
    if (save) {
      const waiting = /^Awaiting instructor review[^.]*\.\s*/i;
      const { error: saveError } = await db.from('cbt_sessions').update({
        score: again.score,
        status: again.status,
        needs_grading: again.needsGrading,
        ...(!again.needsGrading && waiting.test(session.grading_notes ?? '') ? { grading_notes: session.grading_notes.replace(waiting, '') || null } : {}),
      }).eq('id', session.id);
      if (saveError) throw new Error(`The paper of one learner was not saved: ${saveError.message}`);
      published = (await passScoreToResult(db, { user_id: session.user_id, score: again.score, status: again.status, needs_grading: again.needsGrading, answers: session.answers }, exam)) === 'already_published';
    }
    const person = Array.isArray(session.portal_users) ? session.portal_users[0] : session.portal_users;
    out.changes.push({ session_id: session.id, user_id: session.user_id, student_name: person?.full_name || 'Learner', old_score: old, new_score: again.score, delta, old_status: session.status, new_status: again.status, published });
  }
  out.changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.student_name.localeCompare(b.student_name));
  if (out.checked) { out.oldAverage = Math.round(before / out.checked); out.newAverage = Math.round(after / out.checked); }
  return out;
}
