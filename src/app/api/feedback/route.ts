import { allRows } from '@/lib/supabase/fetch-all-rows';
import { loadRules } from '@/lib/config/platform-rules';
import { getParentLinkScope } from '@/lib/parents/links';
import { helpHoursFor } from '@/lib/special-programs/help-hour-server';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { REVIEWERS } from '@/lib/reviews/reviews';
import { sendFeedbackAutoResponseEmail } from '@/lib/email/feedback-autoresponder';
import { validateFeedbackInput } from '@/lib/feedback/validation';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';
import { RateLimitError } from '@/lib/errors';
import { KIND_WORDS } from '@/lib/feedback/words';
import { assignFeedbackOwner } from '@/lib/communication/duty-assignment';
import { recordCommunicationCaseEvent } from '@/lib/communication/cases';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

export const dynamic = 'force-dynamic';

// POST /api/feedback — submit user feedback
export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const admin = adminClient();
    const { data: profile } = await admin
      .from('portal_users')
      .select('id, full_name, email, phone, role, school_id, primary_teacher_id,is_active,is_deleted')
      .eq('id', user.id)
      .maybeSingle();
    if (!profile?.is_active || profile.is_deleted) {
      return NextResponse.json({ error: 'Active profile required' }, { status: 403 });
    }

    await Promise.all([
      checkCustomRateLimit({ key: `feedback:user:${user.id}`, max: 5, window: 3600 }),
      checkCustomRateLimit({ key: `feedback:ip:${getClientIp(req)}`, max: 20, window: 3600 }),
    ]);

    const body = await req.json();
    const parsed = validateFeedbackInput(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const { type, rating, subject, message, share_ok } = parsed.data;

    // Save feedback
    const { data: feedback, error: feedbackErr } = await admin
      .from('feedback')
      .insert({
        user_id: user.id,
        user_name: profile.full_name || user.email || 'User',
        user_email: profile.email || user.email || null,
        user_role: profile.role,
        type,
        rating,
        subject,
        message,
        share_ok: share_ok && profile.role in REVIEWERS,
        status: 'new',
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (feedbackErr) {
      return NextResponse.json({ error: feedbackErr.message }, { status: 500 });
    }

    // Assign routine work to the best available duty operator. Complaints stay with admin.
    let assignedTo: string | null = null;
    let assignmentSaved = false;
    try {
      const assignment = await assignFeedbackOwner(admin, {
        id: feedback.id,
        type,
        user_id: user.id,
      });
      assignedTo = assignment.assigneeId;
      assignmentSaved = assignment.assignmentSaved;
      if (assignment.snapshot.warnings.length) {
        console.warn('[feedback] duty assignment warnings:', assignment.snapshot.warnings);
      }
    } catch (assignmentError) {
      console.error('[feedback] duty assignment failed:', assignmentError);
    }

    let linkedCaseId: string | null = null;
    let linkedCaseEventId: string | null = null;
    try {
      const caseResult = await recordCommunicationCaseEvent(admin, {
        requesterId: user.id,
        requesterName: profile.full_name,
        requesterEmail: profile.email || user.email || null,
        requesterPhone: profile.phone || null,
        schoolId: profile.school_id || null,
        classOwnerId: profile.primary_teacher_id || null,
        assignedTo: assignmentSaved ? assignedTo : null,
        subject,
        body: message,
        category: type,
        channel: 'feedback',
        direction: 'inbound',
        sourceType: 'feedback',
        sourceId: feedback.id,
        restrictedToAdmin: type === 'complaint',
        metadata: { rating },
      });
      linkedCaseId = caseResult.caseId;
      linkedCaseEventId = caseResult.eventId;
    } catch (caseError) {
      console.error('[feedback] unified case recording failed:', caseError);
    }
    let notificationRecipients: Array<{ id: string }> = [];
    if (assignedTo && assignmentSaved) {
      notificationRecipients = [{ id: assignedTo }];
    } else {
      const { data: admins } = await admin
        .from('portal_users')
        .select('id')
        .eq('role', 'admin')
        .eq('is_active', true)
        .limit(10);
      notificationRecipients = admins ?? [];
    }
    if (notificationRecipients.length) {
      const { data: recipientProfiles } = await admin
        .from('portal_users')
        .select('id, role')
        .in('id', notificationRecipients.map((r) => r.id));
      const roleById = new Map((recipientProfiles ?? []).map((r: { id: string; role: string }) => [r.id, r.role]));
      await admin.from('notifications').insert(
        notificationRecipients.map((recipient) => ({
          user_id: recipient.id,
          type: 'info',
          title: `${KIND_WORDS[type] ?? 'Message'} from ${profile.full_name || 'a user'}`,
          message: message.slice(0, 200),
          action_url:
            roleById.get(recipient.id) === 'admin'
              ? `/dashboard/office?workspace=feedback&feedbackId=${feedback.id}`
              : `/dashboard/feedback/${feedback.id}`,
          created_at: new Date().toISOString(),
        }))
      );
    }

    // Auto-respond based on type
    let autoResponseMessage = '';
    if (type === 'complaint') {
      autoResponseMessage = 'We are sorry this happened. The office will read it and answer you.';
    } else if (type === 'praise') {
      autoResponseMessage = 'Thank you for your kind words. We will share them with the team.';
    } else if (type === 'question') {
      autoResponseMessage = 'Thank you. We have your question and will answer you.';
    } else {
      autoResponseMessage = 'Thank you for the idea. We will read it and tell you what we decide.';
    }

    const recipientEmail = profile.email || user.email;
    if (recipientEmail) {
      let ackEventId: string | null = null;
      if (linkedCaseId) {
        try {
          const ackEvent = await recordCommunicationCaseEvent(admin, {
            caseId: linkedCaseId,
            requesterId: user.id,
            requesterName: profile.full_name,
            requesterEmail: recipientEmail,
            subject: `Acknowledgement: ${subject}`,
            body: autoResponseMessage,
            category: type,
            channel: 'email',
            direction: 'outbound',
            sourceType: 'feedback_auto_response',
            sourceId: `${feedback.id}:ack`,
            actorId: null,
            automated: true,
            deliveryStatus: 'recorded',
          });
          ackEventId = ackEvent.eventId;
        } catch (ackCaseError) {
          console.error('[feedback] auto-response case event failed:', ackCaseError);
        }
      }
      const emailResult = await sendFeedbackAutoResponseEmail(recipientEmail, autoResponseMessage, {
        theirWords: message,
        recipientName: profile.full_name || undefined,
        category: type,
        caseId: linkedCaseId || undefined,
        caseEventId: ackEventId || linkedCaseEventId || undefined,
      });
      if (!emailResult.sent) {
        console.warn('[feedback] Acknowledgement email was not delivered; the feedback remains recorded.');
      } else if (linkedCaseId && emailResult.providerMessageId) {
        try {
          await admin.from('email_thread_links').upsert({
            case_id: linkedCaseId,
            provider: emailResult.provider,
            provider_message_id: emailResult.providerMessageId,
            internet_message_id: null,
            subject_token: `CASE-${linkedCaseId.slice(0, 8).toUpperCase()}`,
          }, { onConflict: 'provider,provider_message_id' });
        } catch (linkError) {
          console.error('[feedback] ACK thread link failed:', linkError);
        }
      }
    }

    return NextResponse.json({ 
      success: true, 
      data: feedback,
      message: autoResponseMessage
    });
  } catch (err: any) {
    if (err instanceof RateLimitError) {
      return NextResponse.json({ error: err.message }, { status: 429 });
    }
    console.error('[feedback] submission failed:', err);
    return NextResponse.json({ error: 'Unable to submit feedback right now.' }, { status: 500 });
  }
}

// GET /api/feedback — list all feedback (admin only)
export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    
    if (authErr || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const admin = adminClient();
    const { data: profile } = await admin
      .from('portal_users')
      .select('role, is_active')
      .eq('id', user.id)
      .single();

    const { searchParams } = new URL(req.url);
    // Anybody reads what they wrote themselves, with our answers.
    if (profile?.is_active && searchParams.get('mine')) {
      const { data, error } = await allRows(admin.from('feedback').select('id, user_name, user_email, user_role, type, rating, subject, message, status, admin_response, responded_at, created_at, satisfaction_score').eq('user_id', user.id).order('created_at', { ascending: false }).order('id'));
      if (error) return NextResponse.json({ error: 'Your messages did not load.' }, { status: 500 });
      // The family's own help hour, and where to review us. The page still opens when either cannot be read.
      const learners = profile.role === 'student' ? [user.id] : profile.role === 'parent' ? (await getParentLinkScope(admin as any, { id: user.id, email: user.email }).catch(() => null))?.studentUserIds ?? [] : [];
      const [help, google] = await Promise.all([
        helpHoursFor(admin, learners).catch(() => []),
        profile.role === 'parent' ? loadRules(admin as any, 'lms.ops.office').then((r) => (/^https:\/\/\S+$/.test(r.google_review_link.trim()) ? r.google_review_link.trim() : '')).catch(() => '') : '',
      ]);
      return NextResponse.json({ data, help, google });
    }
    if (!profile?.is_active || !['admin', 'teacher'].includes(profile.role)) {
      return NextResponse.json({ error: 'Staff access required' }, { status: 403 });
    }

    const status = searchParams.get('status');
    const type = searchParams.get('type');

    let query = admin
      .from('feedback')
      .select('*')
      .order('created_at', { ascending: false });

    if (status) query = query.eq('status', status);
    if (profile.role === 'teacher') query = query.eq('assigned_to', user.id).neq('type', 'complaint');
    if (type) query = query.eq('type', type);

    const { data: feedbackList, error } = await allRows(query);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ data: feedbackList });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
