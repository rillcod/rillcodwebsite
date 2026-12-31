import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import {
  loadCbtStudentProfile,
  cbtExamOpenTo,
  cbtViews,
} from '@/lib/cbt/visibility';
import { hasCbtAttemptEvidence } from '@/lib/academic/record-retention';
import { hasMixedOrder, mixForLearner } from '@/lib/cbt/mixed-order';
import { answersAreOut } from '@/lib/cbt/practice';
import { logAudit } from '@/lib/audit/log';
import { openProblem, questionProblem } from '@/lib/cbt/question-check';
import { askBeforeOpening } from '@/lib/cbt/second-opinion';
import {
  loadCleanupPolicy,
  mayHardDeleteRebuildableContent,
  STRICT_CLEANUP_MESSAGE,
} from '@/lib/operations/cleanup-policy';

export const dynamic = 'force-dynamic';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

type Caller = { role: string; id: string; school_id: string | null };
const FINAL_CBT_STATUSES = new Set(['completed', 'passed', 'failed', 'pending_grading']);

function sanitizeQuestionMetadataForStudent(metadata: any) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const safe: Record<string, unknown> = {};
  for (const key of ['section', 'logic_sentence', 'logic_blocks', 'image_url', 'illustration_url', 'image_description', 'figure_caption', 'diagram_svg', 'motion_cue']) {
    if (key in metadata) safe[key] = metadata[key];
  }
  return Object.keys(safe).length > 0 ? safe : null;
}

async function getCaller(): Promise<Caller | null> {
  const supabase = await createServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  const { data: caller } = await adminClient()
    .from('portal_users')
    .select('role, id, school_id')
    .eq('id', user.id)
    .single();
  return (caller as Caller) ?? null;
}

/** Returns true if the caller can view/manage this exam (created it, owns its class, or is assigned to its school). */
async function callerCanManageExam(
  admin: ReturnType<typeof adminClient>,
  caller: Caller,
  examMeta: { created_by?: string | null; class_id?: string | null; school_id?: string | null; metadata?: any },
  mode: 'read' | 'write' = 'write',
): Promise<boolean> {
  if (caller.role === 'admin') return true;
  if (caller.role !== 'teacher') return false;

  // Teacher can always manage exams they personally created
  if (examMeta.created_by === caller.id) return true;

  // Teacher assigned to the exam's target class can monitor & manage it
  const targetClassId =
    examMeta.class_id ||
    (examMeta.metadata && typeof examMeta.metadata === 'object' ? (examMeta.metadata as any).target_class_id : null);
  if (targetClassId) {
    const { data: cls } = await admin
      .from('classes')
      .select('teacher_id, school_id')
      .eq('id', targetClassId)
      .maybeSingle();
    if (cls?.teacher_id === caller.id) return true;
  }

  // For read/monitor views, allow teachers assigned to the exam's school
  if (mode === 'read' && examMeta.school_id) {
    if (caller.school_id === examMeta.school_id) return true;
    const { data: ts } = await admin
      .from('teacher_schools')
      .select('school_id')
      .eq('teacher_id', caller.id)
      .eq('school_id', examMeta.school_id)
      .maybeSingle();
    if (ts) return true;
  }

  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/cbt/exams/[id]
// Staff: full exam with correct answers. Students: questions without answers.
// Students can only access active exams from their enrolled programs.
// ─────────────────────────────────────────────────────────────────────────────
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const caller = await getCaller();
  if (!caller) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const admin = adminClient();
  const isStaff = ['admin', 'teacher', 'school'].includes(caller.role);
  let studentHasSubmitted = false;

  // Fetch exam metadata first for access checks
  const { data: examMeta, error: metaErr } = await admin
    .from('cbt_exams')
    .select('id, is_active, start_date, end_date, created_at, class_id, term_id, program_id, course_id, school_id, created_by, metadata')
    .eq('id', id)
    .maybeSingle();

  if (metaErr) return NextResponse.json({ error: metaErr.message }, { status: 500 });
  if (!examMeta) return NextResponse.json({ error: 'Exam not found' }, { status: 404 });

  if (!isStaff) {
    const { data: ownSitting } = await admin
      .from('cbt_sessions')
      .select('id, status')
      .eq('exam_id', id)
      .eq('user_id', caller.id)
      .maybeSingle();
    studentHasSubmitted = FINAL_CBT_STATUSES.has(String(ownSitting?.status ?? '').toLowerCase());
  }

  // A learner who has finished may always look back at their own test. Everyone else needs it to be open to them.
  if (!isStaff && !studentHasSubmitted) {
    // ── Student access: exam must be active and within date window ───────────
    const now = new Date().toISOString();
    if (!examMeta.is_active) {
      return NextResponse.json({ error: 'This exam is not currently active' }, { status: 403 });
    }
    if (examMeta.start_date && examMeta.start_date > now) {
      return NextResponse.json({ error: 'This exam has not started yet' }, { status: 403 });
    }
    if (examMeta.end_date && examMeta.end_date < now) {
      return NextResponse.json({ error: 'This exam has ended' }, { status: 403 });
    }

    // Verify student can see this exam (class + programme scope).
    const student = await loadCbtStudentProfile(admin, caller.id);
    if (!student) {
      return NextResponse.json({ error: 'Student profile not found' }, { status: 403 });
    }
    const { isPriorSessionUntaggedCbtExam } = await import('@/lib/cbt/session');
    const { getSessionBoundary } = await import('@/lib/academic/session-scope');
    if (
      isPriorSessionUntaggedCbtExam(examMeta, getSessionBoundary().sessionStartMs)
      || !cbtExamOpenTo(examMeta, await cbtViews(admin, student))
    ) {
      return NextResponse.json({ error: 'You do not have access to this exam' }, { status: 403 });
    }
  }

  // Staff school-boundary check
  if (caller.role === 'school' && (!caller.school_id || examMeta.school_id !== caller.school_id)) {
    return NextResponse.json({ error: 'Access denied: exam is outside your school scope' }, { status: 403 });
  }
  if (caller.role === 'teacher') {
    const canAccess = await callerCanManageExam(admin, caller, examMeta, 'read');
    if (!canAccess) {
      return NextResponse.json({ error: 'Access denied: exam is outside your school scope' }, { status: 403 });
    }
  }

  const answerReviewReleased = answersAreOut(examMeta);

  // Students only receive correct answers after submission and after the release point.
  const questionsSelect = isStaff || (studentHasSubmitted && answerReviewReleased)
    ? 'cbt_questions(*)'
    : 'cbt_questions(id, question_text, question_type, options, points, order_index, metadata)';

  const { data, error } = await admin
    .from('cbt_exams')
    .select(`*, programs(name), courses(title), ${questionsSelect}`)
    .eq('id', id)
    .maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Exam not found' }, { status: 404 });
  if (isStaff) {
    const { data: startedSession, error: sessionError } = await admin
      .from('cbt_sessions')
      .select('id,answers,score,manual_scores,start_time,end_time,status')
      .eq('exam_id', id)
      .limit(1)
      .maybeSingle();
    if (sessionError) return NextResponse.json({ error: sessionError.message }, { status: 500 });
    (data as any).definition_locked = hasCbtAttemptEvidence(startedSession);
  }
  if (!isStaff && !(studentHasSubmitted && answerReviewReleased)) {
    data.cbt_questions = (data.cbt_questions ?? []).map((question: any) => ({
      ...question,
      metadata: sanitizeQuestionMetadataForStudent(question.metadata),
    }));
    if (caller.role === 'student' && hasMixedOrder(examMeta.metadata)) {
      data.cbt_questions = mixForLearner(data.cbt_questions as any[], id, caller.id) as any;
    }
  }
  return NextResponse.json({ data });
}

// ─────────────────────────────────────────────────────────────────────────────
// PATCH /api/cbt/exams/[id] — update exam + sync questions
// Teacher: can only edit exams they created OR at their assigned school(s)
// ─────────────────────────────────────────────────────────────────────────────
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const caller = await getCaller();
  if (!caller || !['admin', 'teacher'].includes(caller.role)) {
    return NextResponse.json({ error: 'Staff access required' }, { status: 403 });
  }

  const { id } = await context.params;
  const admin = adminClient();

  // Fetch exam to validate access
  const { data: examMeta } = await admin
    .from('cbt_exams')
    .select('school_id, created_by, title, is_active, class_id, program_id, course_id, term_id, metadata')
    .eq('id', id)
    .maybeSingle();

  if (!examMeta) return NextResponse.json({ error: 'Exam not found' }, { status: 404 });

  const canManage = await callerCanManageExam(admin, caller, examMeta, 'write');
  if (!canManage) {
    return NextResponse.json({ error: 'Access denied: you did not create this exam and are not assigned to its school' }, { status: 403 });
  }

  const body = await request.json();
  const { questions, deletedQuestionIds = [], ...examFields } = body;
  const changesClassLink = typeof examFields.class_id === 'string'
    && examFields.class_id.length > 0
    && examFields.class_id !== examMeta.class_id;

  const changesAssessmentDefinition = questions !== undefined
    || deletedQuestionIds.length > 0
    || ['program_id', 'course_id', 'duration_minutes', 'passing_score', 'total_questions']
      .some((field) => field in examFields);
  let hasStartedEvidence = false;
  if (changesAssessmentDefinition || changesClassLink) {
    const { data: startedSession, error: sessionError } = await admin
      .from('cbt_sessions')
      .select('id,answers,score,manual_scores,start_time,end_time,status')
      .eq('exam_id', id)
      .limit(1)
      .maybeSingle();
    if (sessionError) return NextResponse.json({ error: sessionError.message }, { status: 500 });
    hasStartedEvidence = hasCbtAttemptEvidence(startedSession);
    if (changesAssessmentDefinition && hasStartedEvidence) {
      return NextResponse.json({
        error: 'Learners have already started this assessment. Questions and scoring rules are locked; duplicate the exam for changes.',
        code: 'PROTECTED_ACADEMIC_EVIDENCE',
      }, { status: 409 });
    }
    if (changesClassLink && examMeta.class_id && hasStartedEvidence) {
      return NextResponse.json({
        error: 'This assessment already has learner evidence and is linked to a class. Create a copy for a different class so existing results are not moved.',
        code: 'PROTECTED_ACADEMIC_EVIDENCE',
      }, { status: 409 });
    }
  }
  if (examFields.start_date && examFields.end_date) {
    const startMs = new Date(examFields.start_date).getTime();
    const endMs = new Date(examFields.end_date).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      return NextResponse.json(
        { error: 'Exam close time must be after the scheduled start time.' },
        { status: 400 },
      );
    }
  }

  const examPayload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  const allowedExamFields = [
    'title', 'description', 'program_id', 'course_id',
    'duration_minutes', 'passing_score', 'total_questions', 'is_active',
    'start_date', 'end_date', 'term_id', 'metadata',
  ];
  for (const f of allowedExamFields) {
    if (f in examFields) examPayload[f] = examFields[f] ?? null;
  }

  if (changesClassLink) {
    const { data: targetClass, error: classError } = await admin
      .from('classes')
      .select('id,name,school_id,teacher_id,program_id,current_course_id,term_id,academic_offering_id,offering_period_id')
      .eq('id', examFields.class_id)
      .maybeSingle();
    if (classError) return NextResponse.json({ error: classError.message }, { status: 500 });
    if (!targetClass) {
      return NextResponse.json({ error: 'Selected class was not found.' }, { status: 400 });
    }
    if (caller.role === 'teacher' && targetClass.teacher_id !== caller.id) {
      return NextResponse.json({ error: 'You can only link an assessment to your assigned class.' }, { status: 403 });
    }
    if (examMeta.school_id && targetClass.school_id !== examMeta.school_id) {
      return NextResponse.json({
        error: 'The selected class belongs to a different school. Copy the assessment for that school instead.',
        code: 'CLASS_CONTEXT_MISMATCH',
      }, { status: 409 });
    }
    if (examMeta.program_id && targetClass.program_id && targetClass.program_id !== examMeta.program_id) {
      return NextResponse.json({
        error: 'The selected class belongs to a different programme. Choose the matching class or copy the assessment.',
        code: 'CLASS_CONTEXT_MISMATCH',
      }, { status: 409 });
    }
    if (examMeta.term_id && targetClass.term_id && targetClass.term_id !== examMeta.term_id) {
      return NextResponse.json({
        error: 'The selected class is in a different academic term. Choose the class from the assessment term.',
        code: 'CLASS_CONTEXT_MISMATCH',
      }, { status: 409 });
    }
    if (!targetClass.academic_offering_id || !targetClass.offering_period_id) {
      return NextResponse.json({
        error: 'This class is not connected to an academic offering and period yet. Repair the class academic setup before linking results.',
        code: 'CLASS_ACADEMIC_CONTEXT_INCOMPLETE',
      }, { status: 409 });
    }
    const courseId = examMeta.course_id || targetClass.current_course_id;
    if (!courseId) {
      return NextResponse.json({
        error: 'Choose a course for this assessment before linking it to class results.',
        code: 'COURSE_REQUIRED_FOR_RESULT',
      }, { status: 409 });
    }
    examPayload.class_id = targetClass.id;
    examPayload.school_id = targetClass.school_id;
    examPayload.program_id = examMeta.program_id || targetClass.program_id;
    examPayload.course_id = courseId;
    examPayload.term_id = examMeta.term_id || targetClass.term_id;
    examPayload.academic_offering_id = targetClass.academic_offering_id;
    examPayload.offering_period_id = targetClass.offering_period_id;
  }

  // Ensure academic session stamp (column + metadata) stays filled.
  const { data: currentExam } = await admin
    .from('cbt_exams')
    .select('term_id, metadata')
    .eq('id', id)
    .maybeSingle();
  const currentMeta: Record<string, unknown> =
    currentExam?.metadata && typeof currentExam.metadata === 'object'
      ? { ...(currentExam.metadata as Record<string, unknown>) }
      : {};
  let nextTermId =
    (typeof examPayload.term_id === 'string' && examPayload.term_id)
    || (typeof examFields.term_id === 'string' && examFields.term_id)
    || currentExam?.term_id
    || (typeof currentMeta.term_id === 'string' ? currentMeta.term_id : null)
    || null;
  if (!nextTermId) {
    const { resolveAssignmentTermId } = await import('@/lib/assignments/session');
    nextTermId = await resolveAssignmentTermId(admin as any, {
      classId: typeof examFields.class_id === 'string' ? examFields.class_id : null,
    });
  }
  if (nextTermId) {
    examPayload.term_id = nextTermId;
    const baseMeta: Record<string, unknown> =
      examPayload.metadata && typeof examPayload.metadata === 'object'
        ? { ...(examPayload.metadata as Record<string, unknown>) }
        : { ...currentMeta };
    examPayload.metadata = {
      ...baseMeta,
      term_id: nextTermId,
      ...(typeof examFields.exam_type === 'string' ? { exam_type: examFields.exam_type } : {}),
    };
  }

  if (changesClassLink) {
    const nextMetadata = examPayload.metadata && typeof examPayload.metadata === 'object'
      ? examPayload.metadata as Record<string, unknown>
      : currentMeta;
    examPayload.metadata = {
      ...nextMetadata,
      target_class_id: examPayload.class_id,
      visibility: 'class',
      assessment_scope: 'class_result',
      result_eligible: true,
    };
  }

  if (Array.isArray(questions)) {
    const problem = questionProblem(questions);
    if (problem) return NextResponse.json({ error: problem }, { status: 422 });
  }

  // Learners must never meet an exam whose answers nobody chose. This holds for every way of opening one.
  if (examPayload.is_active === true && (examMeta.is_active !== true || Array.isArray(questions))) {
    let paper = questions as any[] | undefined;
    if (!Array.isArray(paper)) {
      const { data: saved, error: savedError } = await admin.from('cbt_questions').select('id, question_text, question_type, options, correct_answer, points, metadata').eq('exam_id', id).order('order_index');
      if (savedError) return NextResponse.json({ error: savedError.message }, { status: 500 });
      paper = saved ?? [];
    }
    const stop = openProblem(paper);
    if (stop) return NextResponse.json({ error: `The exam cannot open yet. ${stop}` }, { status: 422 });
    const doubt = examFields.answers_checked === true ? null : await askBeforeOpening(paper);
    if (doubt) return NextResponse.json({ error: doubt, code: 'CHECK_ANSWERS' }, { status: 409 });
    if (examFields.answers_checked === true) examPayload.metadata = { ...((examPayload.metadata as object) ?? currentMeta), answers_confirmed_at: new Date().toISOString() };
  }

  const { error: examErr } = await admin.from('cbt_exams').update(examPayload).eq('id', id);
  if (examErr) return NextResponse.json({ error: examErr.message }, { status: 500 });

  // Sync questions if provided
  if (questions !== undefined) {
    if (deletedQuestionIds.length > 0) {
      // Scope delete to this exam only — prevent deleting another exam's questions
      await admin.from('cbt_questions').delete().in('id', deletedQuestionIds).eq('exam_id', id);
    }

    const newQs = questions.filter((q: any) => !q.id);
    const existingQs = questions.filter((q: any) => q.id);

    if (newQs.length > 0) {
      const qPayloads = newQs.map((q: any, i: number) => ({
        exam_id: id,
        question_text: q.question_text,
        question_type: q.question_type,
        options: q.options ?? null,
        correct_answer: q.correct_answer,
        points: q.points ?? 5,
        order_index: q.order_index ?? i + 1,
        metadata: q.metadata ?? null,
      }));
      const { error: newQErr } = await admin.from('cbt_questions').insert(qPayloads);
      if (newQErr) return NextResponse.json({ error: newQErr.message }, { status: 500 });
    }

    for (const q of existingQs) {
      // Scope update to this exam only — prevent editing another exam's question by ID
      const questionUpdate: Record<string, unknown> = {
        question_text: q.question_text,
        question_type: q.question_type,
        options: q.options ?? null,
        correct_answer: q.correct_answer,
        points: q.points ?? 5,
        order_index: q.order_index,
      };
      if ('metadata' in q) questionUpdate.metadata = q.metadata ?? null;
      const { error: uErr } = await admin
        .from('cbt_questions')
        .update(questionUpdate)
        .eq('id', q.id)
        .eq('exam_id', id); // safety: only update questions owned by this exam
      if (uErr) return NextResponse.json({ error: `Failed to update question: ${uErr.message}` }, { status: 500 });
    }
  }

  await logAudit(admin as any, {
    action: examPayload.is_active === true && examMeta.is_active !== true
      ? 'publish_cbt_exam'
      : examPayload.is_active === false && examMeta.is_active === true
        ? 'deactivate_cbt_exam'
        : 'update_cbt_exam',
    actorId: caller.id,
    resourceType: 'cbt_exam',
    resourceId: id,
    oldValue: examMeta.title ?? null,
    newValue: typeof examPayload.title === 'string' ? examPayload.title : examMeta.title ?? null,
    oldValues: { is_active: examMeta.is_active },
    newValues: {
      changed_fields: Object.keys(examPayload).filter((field) => field !== 'updated_at'),
      questions_added_or_updated: Array.isArray(questions) ? questions.length : 0,
      questions_deleted: Array.isArray(deletedQuestionIds) ? deletedQuestionIds.length : 0,
      is_active: 'is_active' in examPayload ? examPayload.is_active : examMeta.is_active,
    },
  });

  return NextResponse.json({ success: true });
}

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /api/cbt/exams/[id]
// Teacher: can only delete exams they created OR at their assigned school(s)
// ─────────────────────────────────────────────────────────────────────────────
export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const caller = await getCaller();
    if (!caller || !['admin', 'teacher'].includes(caller.role)) {
      return NextResponse.json({ error: 'Staff access required' }, { status: 403 });
    }

    const { id } = await context.params;
    const admin = adminClient();

    const { data: examMeta } = await admin
      .from('cbt_exams')
      .select('school_id, class_id, created_by, title, is_active, metadata')
      .eq('id', id)
      .maybeSingle();

    if (!examMeta) return NextResponse.json({ error: 'Exam not found' }, { status: 404 });

    const canManage = await callerCanManageExam(admin, caller, examMeta, 'write');
    if (!canManage) {
      return NextResponse.json({ error: 'Access denied: you did not create this exam and are not assigned to its school' }, { status: 403 });
    }

    const { data: startedSession, error: sessionError } = await admin
      .from('cbt_sessions')
      .select('id,answers,score,manual_scores,start_time,end_time,status')
      .eq('exam_id', id)
      .limit(1)
      .maybeSingle();
    if (sessionError) return NextResponse.json({ error: sessionError.message }, { status: 500 });
    if (hasCbtAttemptEvidence(startedSession)) {
      return NextResponse.json({
        error: 'This exam contains learner attempts and cannot be deleted. Deactivate it to preserve assessment records.',
        code: 'PROTECTED_ACADEMIC_EVIDENCE',
      }, { status: 409 });
    }

    const cleanupPolicy = await loadCleanupPolicy(admin as any);
    if (!mayHardDeleteRebuildableContent(cleanupPolicy)) {
      return NextResponse.json({ error: STRICT_CLEANUP_MESSAGE, code: 'STRICT_RETENTION' }, { status: 409 });
    }

    const { error } = await admin.from('cbt_exams').delete().eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await logAudit(admin as any, {
      action: 'delete_unused_cbt_exam',
      actorId: caller.id,
      resourceType: 'cbt_exam',
      resourceId: id,
      oldValue: examMeta.title ?? null,
      oldValues: { title: examMeta.title, is_active: examMeta.is_active },
    });
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}
