import { NextResponse } from 'next/server';
import { withApiProxy, type ApiContext } from '@/lib/api-wrapper';
import { AppError } from '@/lib/errors';
import { createAdminClient } from '@/lib/supabase/admin';
import { canManageLiveSession, requireLiveSessionAccess } from '@/lib/live-sessions/authz';
import { parseLiveTeachingLink } from '@/lib/live-sessions/teaching-delivery';
import { questionsFromCards } from '@/lib/live-sessions/class-questions';

/** The lesson a live class is about, and questions the teacher can ask without typing. */
async function getHandler(_req: Request, ctx: ApiContext) {
    const id = ctx.params?.id;
    if (!id) throw new AppError('Session ID missing', 400);
    const admin = createAdminClient() as any;
    const { data: session, error } = await admin.from('live_sessions').select('*').eq('id', id).maybeSingle();
    if (error) throw new AppError(error.message, 500);
    if (!session) throw new AppError('Session not found', 404);
    const caller = { id: ctx.user!.id, role: ctx.user!.role, school_id: ctx.user?.tenantId };
    await requireLiveSessionAccess(admin, caller, session);
    const manager = await canManageLiveSession(admin, caller, session);

    const link = parseLiveTeachingLink(session.notes);
    if (!link) return NextResponse.json({ data: { lesson: null, slides: false, ready: [] } });

    const { data: lessons } = await admin.from('lessons').select('id,title,status,session_number')
        .eq('lesson_plan_id', link.lessonPlanId).eq('curriculum_week_number', link.week);
    const lesson = (lessons ?? []).find((row: any) => row.id === link.lessonId)
        ?? (lessons ?? []).find((row: any) => Number(row.session_number ?? 1) === link.session) ?? null;
    // Learners only get a lesson that has been shared with them.
    if (!manager) {
        const open = lesson && ['published', 'active', 'scheduled', 'completed'].includes(lesson.status);
        return NextResponse.json({ data: { lesson: open ? { id: lesson.id, title: lesson.title } : null, slides: false, ready: [] } });
    }

    const own = [`and(lesson_plan_id.eq.${link.lessonPlanId},curriculum_week_number.eq.${link.week})`, ...(lesson ? [`lesson_id.eq.${lesson.id}`] : [])].join(',');
    const [{ data: decks }, { data: slides }] = await Promise.all([
        admin.from('flashcard_decks').select('id').or(own).limit(5),
        admin.from('lesson_materials').select('id').or(own).eq('file_type', 'slide-deck').limit(1),
    ]);
    const deckIds = (decks ?? []).map((deck: any) => deck.id);
    const { data: cards } = deckIds.length
        ? await admin.from('flashcard_cards').select('front,back').in('deck_id', deckIds).order('position').limit(40)
        : { data: [] };
    return NextResponse.json({
        data: { lesson: lesson ? { id: lesson.id, title: lesson.title } : null, slides: !!lesson && !!slides?.length, ready: questionsFromCards(cards ?? []), plan: { id: link.lessonPlanId, week: link.week, session: link.session } },
    });
}

export const GET = (req: any, ctx: any) => withApiProxy(getHandler)(req, ctx);
