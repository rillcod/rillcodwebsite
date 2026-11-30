import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { logAudit } from '@/lib/audit/log';
import { shuffleCopyItems, smartRenameExamTitle } from '@/lib/exams/copy-helpers';

export const dynamic = 'force-dynamic';

const copySchema = z.object({
  target_class_ids: z.array(z.string().uuid()).min(1).max(12),
  custom_title: z.string().trim().max(200).optional(),
  title_overrides: z.record(z.string().uuid(), z.string().trim().min(3).max(200)).optional(),
  duration_minutes: z.number().int().min(1).max(600).optional(),
  passing_score: z.number().min(0).max(100).optional(),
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

    const parsed = copySchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid copy payload' }, { status: 400 });
    }
    const {
      target_class_ids,
      custom_title,
      title_overrides,
      duration_minutes,
      passing_score,
      shuffle_questions,
      activate_immediately,
    } = parsed.data;

    // Load source exam + questions + source class name
    const [sourceRes, questionsRes] = await Promise.all([
      db
        .from('exams')
        .select('id, title, description, course_id, class_id, program_id, school_id, term_id, academic_offering_id, offering_period_id, duration_minutes, total_points, passing_score, randomize_questions, randomize_options, max_attempts, metadata, created_by, courses!course_id(school_id, program_id)')
        .eq('id', sourceExamId)
        .maybeSingle(),
      db
        .from('exam_questions')
        .select('question_text, question_type, points, options, correct_answer, explanation, order_index')
        .eq('exam_id', sourceExamId)
        .order('order_index', { ascending: true }),
    ]);

    if (sourceRes.error) return NextResponse.json({ error: sourceRes.error.message }, { status: 500 });
    const source = sourceRes.data as any;
    if (!source) return NextResponse.json({ error: 'Source exam not found' }, { status: 404 });

    const teacherSchoolIds = caller.role === 'teacher'
      ? await getTeacherSchoolIds(caller.id, caller.school_id ?? null)
      : [];

    if (caller.role === 'teacher') {
      const sourceSchoolId = source.school_id ?? source.courses?.school_id ?? null;
      const canReadSource = source.created_by === caller.id || (sourceSchoolId && teacherSchoolIds.includes(sourceSchoolId));
      if (!canReadSource) {
        return NextResponse.json({ error: 'Access denied to source exam' }, { status: 403 });
      }
    }

    let sourceClassName: string | null = null;
    if (source.class_id) {
      const { data: srcCls } = await db.from('classes').select('name').eq('id', source.class_id).maybeSingle();
      sourceClassName = srcCls?.name ?? null;
    }

    // Load target classes
    const uniqueTargetIds = Array.from(new Set(target_class_ids));
    const { data: targetClasses, error: clsErr } = await db
      .from('classes')
      .select('id, name, teacher_id, school_id, program_id, term_id, academic_offering_id, offering_period_id')
      .in('id', uniqueTargetIds);

    if (clsErr) return NextResponse.json({ error: clsErr.message }, { status: 500 });
    if (!targetClasses || targetClasses.length === 0) {
      return NextResponse.json({ error: 'No valid target classes found' }, { status: 400 });
    }

    // Verify teacher scope on target classes
    if (caller.role === 'teacher') {
      for (const tc of targetClasses) {
        const ownsClass = tc.teacher_id === caller.id;
        const inSchool = tc.school_id && teacherSchoolIds.includes(tc.school_id);
        if (!ownsClass && !inSchool) {
          return NextResponse.json(
            { error: `You do not have permission to copy exams to ${tc.name}.` },
            { status: 403 },
          );
        }
      }
    }

    const sourceQuestions = questionsRes.data ?? [];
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
    }> = [];

    for (const tc of targetClasses) {
      // Resolve course_id compatible with target class
      let resolvedCourseId = source.course_id as string;
      const sourceCourseSchool = source.courses?.school_id ?? null;
      if (tc.school_id && sourceCourseSchool && tc.school_id !== sourceCourseSchool) {
        let courseQ = db.from('courses').select('id').eq('school_id', tc.school_id);
        if (tc.program_id) courseQ = courseQ.eq('program_id', tc.program_id);
        const { data: matchedCourse } = await courseQ.limit(1).maybeSingle();
        if (matchedCourse?.id) resolvedCourseId = matchedCourse.id;
      }

      const nextTitle =
        title_overrides?.[tc.id]?.trim() ||
        smartRenameExamTitle(source.title, sourceClassName, tc.name, custom_title);
      const canActivate = Boolean(activate_immediately && sourceQuestions.length > 0);
      const nextMeta = {
        ...baseMeta,
        copied_from_exam_id: source.id,
        copied_at: new Date().toISOString(),
        assessment_scope: assessmentScope,
        result_eligible: assessmentScope === 'class_result',
        target_class_id: tc.id,
        visibility: 'class',
      };

      const { data: insertedExam, error: insErr } = await db
        .from('exams')
        .insert({
          course_id: resolvedCourseId,
          class_id: tc.id,
          school_id: tc.school_id ?? source.school_id ?? null,
          program_id: tc.program_id ?? source.program_id ?? null,
          term_id: tc.term_id ?? source.term_id ?? null,
          academic_offering_id: tc.academic_offering_id ?? source.academic_offering_id ?? null,
          offering_period_id: tc.offering_period_id ?? source.offering_period_id ?? null,
          title: nextTitle,
          description: source.description ?? null,
          duration_minutes: duration_minutes ?? source.duration_minutes ?? 60,
          total_points: source.total_points ?? 100,
          passing_score: passing_score ?? source.passing_score ?? 70,
          randomize_questions: shuffle_questions ? true : (source.randomize_questions ?? true),
          randomize_options: shuffle_questions ? true : (source.randomize_options ?? true),
          max_attempts: source.max_attempts ?? 1,
          is_active: canActivate,
          metadata: nextMeta as any,
          created_by: caller.id,
        })
        .select('id, title, is_active')
        .single();

      if (insErr || !insertedExam) {
        return NextResponse.json({ error: insErr?.message || `Failed to copy exam to ${tc.name}` }, { status: 500 });
      }

      if (sourceQuestions.length > 0) {
        const orderedQs = shuffle_questions ? shuffleCopyItems(sourceQuestions) : sourceQuestions;
        const qRows = orderedQs.map((q, idx) => ({
          exam_id: insertedExam.id,
          question_text: q.question_text,
          question_type: q.question_type,
          points: q.points,
          options: q.options,
          correct_answer: q.correct_answer,
          explanation: q.explanation,
          order_index: idx,
        }));
        const { error: qInsErr } = await db.from('exam_questions').insert(qRows);
        if (qInsErr) {
          await db.from('exams').delete().eq('id', insertedExam.id);
          return NextResponse.json({ error: qInsErr.message }, { status: 500 });
        }
      }

      await logAudit(db as any, {
        action: 'copy_written_exam',
        actorId: caller.id,
        resourceType: 'exam',
        resourceId: insertedExam.id,
        tableName: 'exams',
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
      });
    }

    return NextResponse.json({ success: true, created }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to copy exam' }, { status: 500 });
  }
}
