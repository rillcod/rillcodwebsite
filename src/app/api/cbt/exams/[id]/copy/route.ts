import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { logAudit } from '@/lib/audit/log';
import { resolveAssignmentTermId } from '@/lib/assignments/session';
import { shuffleCopyItems, smartRenameExamTitle } from '@/lib/exams/copy-helpers';
import { answersLookUnchosen, openProblem } from '@/lib/cbt/question-check';

export const dynamic = 'force-dynamic';

const copyCbtSchema = z.object({
  target_class_ids: z.array(z.string().uuid()).min(1).max(12),
  custom_title: z.string().trim().max(200).optional(),
  title_overrides: z.record(z.string().uuid(), z.string().trim().min(3).max(200)).optional(),
  duration_minutes: z.number().int().min(1).max(600).optional(),
  passing_score: z.number().min(0).max(100).optional(),
  start_date: z.string().nullable().optional(),
  end_date: z.string().nullable().optional(),
  shuffle_questions: z.boolean().default(false),
  activate_immediately: z.boolean().default(false),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: sourceExamId } = await context.params;
    const supabase = await createServerClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const db = createAdminClient();
    const { data: caller } = await db
      .from('portal_users')
      .select('id, role, school_id, is_active, is_deleted')
      .eq('id', user.id)
      .maybeSingle();

    if (!caller || caller.is_deleted || caller.is_active === false || !['admin', 'teacher'].includes(caller.role || '')) {
      return NextResponse.json({ error: 'Teachers and Admins only' }, { status: 403 });
    }

    const parsed = copyCbtSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid copy payload' }, { status: 400 });
    }
    const {
      target_class_ids,
      custom_title,
      title_overrides,
      duration_minutes,
      passing_score,
      start_date,
      end_date,
      shuffle_questions,
      activate_immediately,
    } = parsed.data;

    const [sourceRes, questionsRes] = await Promise.all([
      db
        .from('cbt_exams')
        .select('id, title, description, program_id, course_id, school_id, class_id, term_id, academic_offering_id, offering_period_id, duration_minutes, passing_score, total_questions, start_date, end_date, metadata, created_by')
        .eq('id', sourceExamId)
        .maybeSingle(),
      db
        .from('cbt_questions')
        .select('question_text, question_type, options, correct_answer, points, order_index, metadata')
        .eq('exam_id', sourceExamId)
        .order('order_index', { ascending: true }),
    ]);

    if (sourceRes.error) return NextResponse.json({ error: sourceRes.error.message }, { status: 500 });
    const source = sourceRes.data as any;
    if (!source) return NextResponse.json({ error: 'Source CBT exam not found' }, { status: 404 });

    const teacherSchoolIds = caller.role === 'teacher'
      ? await getTeacherSchoolIds(caller.id, caller.school_id ?? null)
      : [];

    if (caller.role === 'teacher') {
      const canRead =
        source.created_by === caller.id ||
        (source.school_id && teacherSchoolIds.includes(source.school_id));
      if (!canRead) {
        return NextResponse.json({ error: 'Access denied to source CBT exam' }, { status: 403 });
      }
    }

    let sourceClassName: string | null = null;
    if (source.class_id) {
      const { data: srcCls } = await db.from('classes').select('name').eq('id', source.class_id).maybeSingle();
      sourceClassName = srcCls?.name ?? null;
    }

    const uniqueTargetIds = Array.from(new Set(target_class_ids));
    const { data: targetClasses, error: clsErr } = await db
      .from('classes')
      .select('id, name, teacher_id, school_id, program_id, term_id, academic_offering_id, offering_period_id')
      .in('id', uniqueTargetIds);

    if (clsErr) return NextResponse.json({ error: clsErr.message }, { status: 500 });
    if (!targetClasses || targetClasses.length === 0) {
      return NextResponse.json({ error: 'No valid target classes found' }, { status: 400 });
    }

    if (caller.role === 'teacher') {
      for (const tc of targetClasses) {
        const ownsClass = tc.teacher_id === caller.id;
        const inSchool = tc.school_id && teacherSchoolIds.includes(tc.school_id);
        if (!ownsClass && !inSchool) {
          return NextResponse.json(
            { error: `You do not have permission to copy CBT exams to ${tc.name}.` },
            { status: 403 },
          );
        }
      }
    }

    const sourceQuestions = questionsRes.data ?? [];
    // A wrong answer key must not travel to another class. The copy waits as a draft until somebody checks it.
    const answersDoubtful = Boolean(openProblem(sourceQuestions as any) || answersLookUnchosen(sourceQuestions as any));
    const baseMeta =
      source.metadata && typeof source.metadata === 'object' && !Array.isArray(source.metadata)
        ? { ...(source.metadata as Record<string, unknown>) }
        : {};
    const assessmentScope = baseMeta.assessment_scope === 'practice' ? 'practice' : 'class_result';

    const created: Array<{
      id: string;
      title: string;
      class_id: string;
      class_name: string;
      question_count: number;
      is_active: boolean;
      enrolled_students: number;
    }> = [];

    // Prevent inheriting expired exam windows (which would hide the copied exam from students!)
    const sourceEndMs = source.end_date ? new Date(source.end_date).getTime() : null;
    const sourceExpired = sourceEndMs !== null && Number.isFinite(sourceEndMs) && sourceEndMs < Date.now();
    const resolvedStartDate =
      start_date !== undefined ? start_date : (sourceExpired ? null : (source.start_date ?? null));
    const resolvedEndDate =
      end_date !== undefined ? end_date : (sourceExpired ? null : (source.end_date ?? null));

    for (const tc of targetClasses) {
      // Match course_id to target class's school & programme when crossing schools/programmes
      let resolvedCourseId = source.course_id ?? null;
      if (
        (tc.school_id && source.school_id && tc.school_id !== source.school_id) ||
        (tc.program_id && source.program_id && tc.program_id !== source.program_id)
      ) {
        let matchedCourse: { id: string } | null = null;
        if (tc.school_id && tc.program_id) {
          const { data } = await db
            .from('courses')
            .select('id')
            .eq('school_id', tc.school_id)
            .eq('program_id', tc.program_id)
            .limit(1)
            .maybeSingle();
          matchedCourse = data;
        }
        if (!matchedCourse && tc.program_id) {
          const { data } = await db
            .from('courses')
            .select('id')
            .eq('program_id', tc.program_id)
            .limit(1)
            .maybeSingle();
          matchedCourse = data;
        }
        if (matchedCourse?.id) resolvedCourseId = matchedCourse.id;
      }

      // Always tag with the live academic term so filterCbtExamsByAcademicTerm never hides it!
      const resolvedTermId = await resolveAssignmentTermId(db as any, {
        termId: tc.term_id ?? null,
        classId: tc.id,
      });

      const nextTitle =
        title_overrides?.[tc.id]?.trim() ||
        smartRenameExamTitle(source.title, sourceClassName, tc.name, custom_title);
      const canActivate = Boolean(activate_immediately && sourceQuestions.length > 0);
      const cleanBaseMeta = { ...baseMeta };
      delete cleanBaseMeta.class_id;
      delete cleanBaseMeta.paper_only;
      const nextMeta = {
        ...cleanBaseMeta,
        copied_from_exam_id: source.id,
        copied_at: new Date().toISOString(),
        assessment_scope: assessmentScope,
        result_eligible: assessmentScope === 'class_result',
        target_class_id: tc.id,
        target_class_name: tc.name,
        visibility: 'class',
        ...(resolvedTermId ? { term_id: resolvedTermId } : {}),
      };

      const { data: insertedExam, error: insErr } = await db
        .from('cbt_exams')
        .insert({
          title: nextTitle,
          description: source.description ?? null,
          program_id: tc.program_id ?? source.program_id ?? null,
          course_id: resolvedCourseId,
          school_id: tc.school_id ?? source.school_id ?? null,
          class_id: tc.id,
          term_id: resolvedTermId ?? tc.term_id ?? null,
          academic_offering_id: tc.academic_offering_id ?? source.academic_offering_id ?? null,
          offering_period_id: tc.offering_period_id ?? source.offering_period_id ?? null,
          duration_minutes: duration_minutes ?? source.duration_minutes ?? 30,
          passing_score: passing_score ?? source.passing_score ?? 70,
          total_questions: sourceQuestions.length || source.total_questions || 0,
          start_date: resolvedStartDate,
          end_date: resolvedEndDate,
          is_active: canActivate && !answersDoubtful,
          metadata: nextMeta as any,
          created_by: caller.id,
          created_at: new Date().toISOString(),
        })
        .select('id, title, is_active')
        .single();

      if (insErr || !insertedExam) {
        return NextResponse.json({ error: insErr?.message || `Failed to copy CBT exam to ${tc.name}` }, { status: 500 });
      }

      if (sourceQuestions.length > 0) {
        const orderedQs = shuffle_questions ? shuffleCopyItems(sourceQuestions) : sourceQuestions;
        const qRows = orderedQs.map((q, idx) => ({
          exam_id: insertedExam.id,
          question_text: q.question_text,
          question_type: q.question_type,
          options: q.options ?? null,
          correct_answer: q.correct_answer,
          points: q.points ?? 5,
          order_index: idx + 1,
          metadata: q.metadata ?? null,
        }));
        const { error: qInsErr } = await db.from('cbt_questions').insert(qRows);
        if (qInsErr) {
          await db.from('cbt_exams').delete().eq('id', insertedExam.id);
          return NextResponse.json({ error: qInsErr.message }, { status: 500 });
        }
      }

      const { count: studentCount } = await db
        .from('portal_users')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'student')
        .eq('class_id', tc.id)
        .eq('is_active', true);

      await logAudit(db as any, {
        action: 'copy_cbt_exam',
        actorId: caller.id,
        resourceType: 'cbt_exam',
        resourceId: insertedExam.id,
        newValues: {
          copied_from: source.id,
          target_class_id: tc.id,
          title: insertedExam.title,
          question_count: sourceQuestions.length,
          shuffled: shuffle_questions,
          is_active: insertedExam.is_active,
        },
      });

      created.push({
        id: insertedExam.id,
        title: insertedExam.title,
        class_id: tc.id,
        class_name: tc.name,
        question_count: sourceQuestions.length,
        is_active: Boolean(insertedExam.is_active),
        enrolled_students: studentCount ?? 0,
      });
    }

    return NextResponse.json({ success: true, created }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to copy CBT exam' }, { status: 500 });
  }
}
