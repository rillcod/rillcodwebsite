import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import {
  cbtOptionPlaces,
  type CbtQuestionKeyPolicy,
  type CbtQuestionKeyPolicyMode,
} from '@/lib/cbt/grading';
import { normalizeCbtOptions } from '@/lib/cbt/print-utils';
import { remarkSittings, type Remarked } from '@/lib/cbt/remark';
import { logAudit } from '@/lib/audit/log';

export const dynamic = 'force-dynamic';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

type Caller = { role: string; id: string; school_id: string | null };

async function getCaller(): Promise<Caller | null> {
  const supabase = await createServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;
  const { data: caller } = await adminClient()
    .from('portal_users')
    .select('role, id, school_id')
    .eq('id', user.id)
    .single();
  return (caller as Caller) ?? null;
}

async function callerCanRegradeExam(
  admin: ReturnType<typeof adminClient>,
  caller: Caller,
  exam: { created_by?: string | null; class_id?: string | null; school_id?: string | null },
): Promise<boolean> {
  if (caller.role === 'admin') return true;
  if (caller.role !== 'teacher') return false;
  if (exam.created_by && exam.created_by === caller.id) return true;
  if (exam.class_id) {
    const { data: cls } = await admin
      .from('classes')
      .select('teacher_id')
      .eq('id', exam.class_id)
      .maybeSingle();
    if (cls?.teacher_id === caller.id) return true;
  }
  if (exam.school_id && caller.school_id && exam.school_id === caller.school_id) {
    return true;
  }
  return false;
}

function sanitizeKeyPolicy(raw: unknown): CbtQuestionKeyPolicy | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const modeRaw = String(obj.mode ?? 'single');
  const mode: CbtQuestionKeyPolicyMode =
    modeRaw === 'multi' || modeRaw === 'award_all' || modeRaw === 'exclude'
      ? modeRaw
      : 'single';
  const accepted = Array.isArray(obj.accepted_answers)
    ? Array.from(
        new Set(
          obj.accepted_answers
            .map((v) => String(v ?? '').trim())
            .filter(Boolean),
        ),
      ).slice(0, 6)
    : [];
  return {
    mode,
    ...(mode === 'multi' ? { accepted_answers: accepted } : {}),
    ...(typeof obj.note === 'string' && obj.note.trim() ? { note: obj.note.trim().slice(0, 300) } : {}),
    updated_at: new Date().toISOString(),
  };
}

/**
 * POST /api/cbt/exams/[id]/regrade
 *
 * Allows a teacher/admin to:
 * 1. Correct one or more answer keys OR set fairness policies (accept multiple options,
 *    give full marks to all students, or exclude a flawed question) on a live/completed CBT exam.
 * 2. Preview exact before/after student score impacts (`preview: true`) without touching the DB.
 * 3. Automatically re-mark EVERY submitted student session in place without resetting any exam
 *    or asking any student to retake it.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const caller = await getCaller();
  if (!caller) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['admin', 'teacher'].includes(caller.role)) {
    return NextResponse.json(
      { error: 'Only teachers and admins can correct answer keys and re-mark sessions.' },
      { status: 403 },
    );
  }

  const { id: examId } = await context.params;
  const body = await request.json().catch(() => ({}));
  const previewOnly = Boolean(body?.preview);
  const rawCorrections: Array<{
    question_id?: unknown;
    correct_answer?: unknown;
    key_policy?: unknown;
  }> = Array.isArray(body?.corrections) ? body.corrections : [];
  const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : '';

  const admin = adminClient();

  const { data: exam, error: examErr } = await admin
    .from('cbt_exams')
    .select('id, title, passing_score, created_by, class_id, course_id, term_id, school_id, metadata, cbt_questions(*)')
    .eq('id', examId)
    .maybeSingle();

  if (examErr) return NextResponse.json({ error: examErr.message }, { status: 500 });
  if (!exam) return NextResponse.json({ error: 'Exam not found' }, { status: 404 });

  const allowed = await callerCanRegradeExam(admin, caller, exam);
  if (!allowed) {
    return NextResponse.json(
      { error: 'You do not have permission to re-mark this exam.' },
      { status: 403 },
    );
  }

  // Clone questions in memory so preview mode never mutates DB
  const questions: any[] = Array.isArray(exam.cbt_questions)
    ? exam.cbt_questions.map((q: any) => ({
        ...q,
        metadata:
          q.metadata && typeof q.metadata === 'object' && !Array.isArray(q.metadata)
            ? { ...q.metadata }
            : {},
      }))
    : [];
  const questionById = new Map(questions.map((q) => [String(q.id), q]));

  // 1. Apply answer-key & fairness-policy corrections (DB write skipped when preview === true)
  const appliedCorrections: Array<{
    question_id: string;
    old_answer: string;
    new_answer: string;
    policy_mode: CbtQuestionKeyPolicyMode;
  }> = [];

  for (const item of rawCorrections) {
    const qid = typeof item?.question_id === 'string' ? item.question_id.trim() : '';
    if (!qid) continue;
    const existing = questionById.get(qid);
    if (!existing) continue;

    const prevAnswer = String(existing.correct_answer ?? '').trim();
    const nextAnswer =
      typeof item?.correct_answer === 'string' && item.correct_answer.trim()
        ? item.correct_answer.trim()
        : prevAnswer;

    const nextPolicy = item?.key_policy !== undefined ? sanitizeKeyPolicy(item.key_policy) : null;
    const prevPolicyJson = JSON.stringify(existing.metadata?.key_policy ?? null);
    const nextPolicyJson = JSON.stringify(
      nextPolicy
        ? {
            mode: nextPolicy.mode,
            ...(nextPolicy.accepted_answers ? { accepted_answers: nextPolicy.accepted_answers } : {}),
            ...(nextPolicy.note ? { note: nextPolicy.note } : {}),
          }
        : existing.metadata?.key_policy ?? null,
    );

    const answerChanged = nextAnswer !== prevAnswer;
    const policyChanged = nextPolicy !== null && prevPolicyJson !== nextPolicyJson;
    if (!answerChanged && !policyChanged) continue;

    // An answer that is not one of the choices would mark everybody wrong.
    const choices = normalizeCbtOptions(existing.options, existing.question_type);
    if (answerChanged && choices.length && !cbtOptionPlaces(choices, nextAnswer).length) {
      return NextResponse.json({ error: 'The right answer must be one of the choices.' }, { status: 400 });
    }

    // An answer set by a person is never changed by the nightly check.
    const updatedMeta = {
      ...(existing.metadata && typeof existing.metadata === 'object' ? existing.metadata : {}),
      ...(nextPolicy ? { key_policy: nextPolicy } : {}),
      answer_by: 'person',
    };

    if (!previewOnly) {
      const updatePayload: Record<string, unknown> = {};
      if (answerChanged) updatePayload.correct_answer = nextAnswer;
      updatePayload.metadata = updatedMeta;

      const { error: updErr } = await admin
        .from('cbt_questions')
        .update(updatePayload)
        .eq('id', qid)
        .eq('exam_id', examId);

      if (updErr) {
        return NextResponse.json(
          { error: `Failed to update question key: ${updErr.message}` },
          { status: 500 },
        );
      }
    }

    existing.correct_answer = nextAnswer;
    existing.metadata = updatedMeta;
    appliedCorrections.push({
      question_id: qid,
      old_answer: prevAnswer,
      new_answer: nextAnswer,
      policy_mode: nextPolicy?.mode ?? existing.metadata?.key_policy?.mode ?? 'single',
    });
  }

  // 2. Mark every paper again through the one shared marker
  let done: Remarked;
  try {
    done = await remarkSittings(admin, exam, questions, { save: !previewOnly });
  } catch (cause) {
    return NextResponse.json({ error: cause instanceof Error ? cause.message : 'The papers were not marked again.' }, { status: 500 });
  }
  const { changes, checked: sessionsChecked, improved: improvedCount, lowered: loweredCount, oldAverage: avgOldScore, newAverage: avgNewScore } = done;

  if (!previewOnly) {
    await logAudit(admin, {
      action: 'cbt_exam.regrade_after_key_correction',
      resourceType: 'cbt_exam',
      resourceId: examId,
      actorId: caller.id,
      newValues: {
        examTitle: exam.title,
        actorRole: caller.role,
        reason: reason || null,
        correctionsCount: appliedCorrections.length,
        corrections: appliedCorrections,
        marks: changes.map((c) => ({ session: c.session_id, from: c.old_score, to: c.new_score })),
        sessionsChecked,
        sessionsChanged: changes.length,
        improvedCount,
        loweredCount,
        avgOldScore,
        avgNewScore,
      },
    }).catch(() => {});
  }

  return NextResponse.json({
    data: {
      preview: previewOnly,
      updatedQuestionsCount: appliedCorrections.length,
      sessionsChecked,
      sessionsChanged: changes.length,
      improvedCount,
      loweredCount,
      publishedNames: changes.filter((c) => c.published).map((c) => c.student_name),
      unchangedCount: Math.max(0, sessionsChecked - changes.length),
      avgOldScore,
      avgNewScore,
      changes,
      questions: questions.sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0)),
    },
  });
}
