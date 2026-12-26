import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiProxy, type ApiContext } from '@/lib/api-wrapper';
import { liveSessionService } from '@/services/live-session.service';
import { AppError } from '@/lib/errors';
import { createAdminClient } from '@/lib/supabase/admin';
import { canManageLiveSession, requireLiveSessionAccess } from '@/lib/live-sessions/authz';
import { withValidation } from '@/proxies/validation.proxy';

const patchQuestionSchema = z.object({
    action: z.enum(['upvote', 'answer']),
    answer: z.string().optional(),
});

/** The question must belong to this class, and the person must be allowed in it. */
async function questionAccess(ctx: ApiContext) {
    const { id, qid } = ctx.params ?? {};
    if (!id || !qid) throw new AppError('Question ID missing', 400);
    if (!ctx.user?.id) throw new AppError('Unauthorized', 401);
    const admin = createAdminClient() as any;
    const { data: question } = await admin.from('live_session_questions').select('id, user_id, live_sessions(*)').eq('id', qid).eq('session_id', id).maybeSingle();
    const session = Array.isArray(question?.live_sessions) ? question.live_sessions[0] : question?.live_sessions;
    if (!session) throw new AppError('Question not found', 404);
    const caller = { id: ctx.user.id, role: ctx.user.role, school_id: ctx.user.tenantId };
    await requireLiveSessionAccess(admin, caller, session);
    return { qid, userId: ctx.user.id, own: question.user_id === ctx.user.id, manager: await canManageLiveSession(admin, caller, session) };
}

// PATCH — manage a question
async function patchHandler(req: Request, ctx: ApiContext) {
    const { qid, userId, manager } = await questionAccess(ctx);

    const { data, errorResponse } = await withValidation(req as any, patchQuestionSchema);
    if (errorResponse) return errorResponse;

    if (data!.action === 'upvote') {
        await liveSessionService.upvoteQuestion(qid);
        return NextResponse.json({ success: true, message: 'Upvoted' });
    }

    if (data!.action === 'answer') {
        if (!manager) throw new AppError('Forbidden', 403);
        if (!data!.answer) throw new AppError('Answer body required', 400);

        const question = await liveSessionService.answerQuestion(
            qid,
            data!.answer,
            userId
        );
        return NextResponse.json({ success: true, data: question });
    }

    return NextResponse.json({ success: false, message: 'Invalid action' }, { status: 400 });
}

// DELETE — remove a question
async function deleteHandler(req: Request, ctx: ApiContext) {
    const { qid, own, manager } = await questionAccess(ctx);
    if (!own && !manager) throw new AppError('Forbidden', 403);

    await liveSessionService.deleteQuestion(qid);
    return NextResponse.json({ success: true });
}

export const PATCH  = (req: any, ctx: any) => withApiProxy(patchHandler)(req, ctx);
export const DELETE = (req: any, ctx: any) => withApiProxy(deleteHandler)(req, ctx);
