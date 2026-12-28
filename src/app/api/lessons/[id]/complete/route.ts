import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { notYet } from '@/lib/learning/finish-lesson';
import { learnerInClass } from '@/lib/programmes/places';
import { isCourseLockingOn, isAutoCertificatesOn } from '@/lib/server/lms-policy';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: lessonId } = await context.params;
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const body = await req.json();
    const { timeSpentMinutes, progressPercentage } = body;

    // Get user profile to check role
    const { data: profile } = await supabase
      .from('portal_users')
      .select('id, role, class_id')
      .eq('id', user.id)
      .single();

    if (!profile || profile.role !== 'student') {
      return NextResponse.json({ error: 'Only students can mark lessons complete' }, { status: 403 });
    }

    // 1. Validate inputs
    const minutes = Math.min(600, Math.max(0, Math.round(Number(timeSpentMinutes) || 0)));
    const progress = Math.min(100, Math.max(0, Math.round(Number(progressPercentage ?? 100) || 0)));

    // 2. Check if lesson exists and get course context
    const { data: lesson, error: lessonError } = await supabase
      .from('lessons')
      .select('id, title, course_id, order_index, content_layout, lesson_notes, lesson_plan_id, courses!course_id(program_id), lesson_plans(class_id)')
      .eq('id', lessonId)
      .single();

    if (lessonError || !lesson) {
      return NextResponse.json({ error: 'Lesson not found' }, { status: 404 });
    }

    const programId = (lesson as any).courses?.program_id;
    const admin = createAdminClient();

    const planId = (lesson as any).lesson_plan_id ?? null;
    const plan = Array.isArray((lesson as any).lesson_plans) ? (lesson as any).lesson_plans[0] : (lesson as any).lesson_plans;
    // Every class has its own copy of a course's lessons. Only this class's own ones count for it.
    const siblings = () => {
      const query = admin.from('lessons').select('id').eq('course_id', (lesson as any).course_id);
      return planId ? query.eq('lesson_plan_id', planId) : query;
    };

    // "Step-by-Step Learning" (lms_course_locking): a lesson can only be completed once every
    // EARLIER lesson in the same course is done — so the path unlocks in order.
    if (progress >= 100 && await isCourseLockingOn(admin as any)) {
      const myOrder = (lesson as any).order_index ?? 0;
      const { data: earlier } = await siblings()
        .neq('status', 'draft').lt('order_index', myOrder);
      const earlierIds = (earlier ?? []).map((l: any) => l.id);
      if (earlierIds.length > 0) {
        const { data: doneRows } = await admin
          .from('lesson_progress').select('lesson_id')
          .eq('portal_user_id', profile.id).in('lesson_id', earlierIds).not('completed_at', 'is', null);
        const doneIds = new Set((doneRows ?? []).map((r: any) => r.lesson_id));
        if (earlierIds.some((lid: string) => !doneIds.has(lid))) {
          return NextResponse.json(
            { error: 'Finish the earlier lessons first — this course unlocks step by step.' },
            { status: 403 },
          );
        }
      }
    }

    // 3. Verify enrollment
    const { data: enrollment } = await supabase
      .from('enrollments')
      .select('id')
      .eq('user_id', profile.id)
      .eq('program_id', programId)
      .maybeSingle();

    const inThisClass = !!plan?.class_id && await learnerInClass(admin, profile as any, plan.class_id);
    if (!enrollment && !inThisClass) {
      return NextResponse.json({ error: 'You are not enrolled in this program' }, { status: 403 });
    }

    // Check if already completed
    const { data: existing, error: readError } = await admin
      .from('lesson_progress')
      .select('id, completed_at, progress_percentage, created_at')
      .eq('portal_user_id', profile.id)
      .eq('lesson_id', lessonId)
      .maybeSingle();

    if (readError) throw readError;

    if (existing?.completed_at) {
      return NextResponse.json({ 
        message: 'Lesson already completed',
        alreadyCompleted: true 
      });
    }

    const now = new Date().toISOString();
    // Part of the way through: remember the furthest step, and finish nothing yet.
    if (progress < 100) {
      const { error: partError } = existing
        ? await admin.from('lesson_progress')
            .update({ status: 'in_progress', progress_percentage: Math.max(progress, existing.progress_percentage ?? 0), time_spent_minutes: minutes, last_accessed_at: now, updated_at: now })
            .eq('id', existing.id)
        : await admin.from('lesson_progress')
            .insert({ portal_user_id: profile.id, lesson_id: lessonId, status: 'in_progress', progress_percentage: progress, time_spent_minutes: minutes, last_accessed_at: now });
      if (partError) throw partError;
      return NextResponse.json({ success: true, progress });
    }

    const wait = notYet(existing ? { openedAt: existing.created_at, percent: existing.progress_percentage ?? 0 } : null, { blocks: (lesson as any).content_layout, notes: (lesson as any).lesson_notes }, Date.now());
    if (wait) {
      // Someone whose opening was not saved starts now, so they are never stuck.
      if (!existing) await admin.from('lesson_progress').insert({ portal_user_id: profile.id, lesson_id: lessonId, status: 'in_progress', progress_percentage: 50, last_accessed_at: now });
      return NextResponse.json({ error: wait }, { status: 409 });
    }

    // Mark lesson as complete in progress table
    if (existing) {
      const { error: updateError } = await admin
        .from('lesson_progress')
        .update({
          status: 'completed',
          completed_at: now,
          progress_percentage: progress || 100,
          time_spent_minutes: minutes,
          updated_at: now,
        })
        .eq('id', existing.id);
      if (updateError) throw updateError;
    } else {
      const { error: insertError } = await admin
        .from('lesson_progress')
        .insert({
          status: 'completed',
          portal_user_id: profile.id,
          lesson_id: lessonId,
          completed_at: now,
          progress_percentage: progress || 100,
          time_spent_minutes: minutes,
        });
      if (insertError) throw insertError;
    }

    // Use GamificationService for points, streak, and level logic
    const { gamificationService } = await import('@/services/gamification.service');
    const { totalPoints, streak } = await gamificationService.awardPoints(
      profile.id,
      'lesson_complete',
      lessonId,
      `Completed lesson: ${lesson.title}`
    );

    // "Automatic Certificates" (lms_auto_certificates): when this completion finishes the WHOLE
    // course (every lesson done), issue the course certificate automatically. Idempotent.
    let certificateIssued = false;
    if ((lesson as any).course_id && await isAutoCertificatesOn(admin as any)) {
      try {
        const { data: courseLessons } = await siblings();
        const allIds = (courseLessons ?? []).map((l: any) => l.id);
        if (allIds.length > 0) {
          const { data: doneRows } = await admin
            .from('lesson_progress').select('lesson_id')
            .eq('portal_user_id', profile.id).in('lesson_id', allIds).not('completed_at', 'is', null);
          const doneCount = new Set((doneRows ?? []).map((r: any) => r.lesson_id)).size;
          if (doneCount >= allIds.length) {
            const { certificateService } = await import('@/services/certificate.service');
            await certificateService.issueCertificate(profile.id, (lesson as any).course_id);
            certificateIssued = true;
          }
        }
      } catch (certErr) {
        console.error('[lesson complete] auto-certificate failed (non-fatal):', certErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Lesson marked as complete',
      xpAwarded: 10,
      totalPoints,
      newStreak: streak,
      certificateIssued,
    });
  } catch (error: any) {
    console.error('Error marking lesson complete:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to mark lesson complete' },
      { status: 500 }
    );
  }
}
