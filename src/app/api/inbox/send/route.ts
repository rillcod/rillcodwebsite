import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { evaluateAndTrackMessage, loadCommunicationPolicy } from '@/lib/communication/abusePolicy';
import { sendWhatsAppDetailed } from '@/lib/whatsapp/send';
import { recordCommunicationCaseEvent } from '@/lib/communication/cases';
import { mayOpenOffice } from '@/lib/inbox/list';
import { teachersOf } from '@/lib/inbox/people';
import { tellOffice, tellReader } from '@/lib/inbox/tell-reader';
import { rateLimitproxy } from '@/proxies/rateLimit.proxy';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

async function sendWhatsAppMessage(to: string, message: string) {
  return sendWhatsAppDetailed({ to, message, persistToInbox: false, automated: false });
}

async function sendWhatsAppTemplate(
  to: string,
  templateName: string,
  variables: string[],
) {
  return sendWhatsAppDetailed({ to, templateName, templateVariables: variables, persistToInbox: false, automated: false });
}

// POST /api/inbox/send — send a message (staff → WhatsApp; learner → inbound portal message)
export async function POST(req: NextRequest) {
  try {
    const admin = adminClient();
    // Auth: allow staff AND learners (student/parent send inbound portal messages)
    const supabaseServer = await createServerClient();
    const { data: { user }, error: authErr } = await supabaseServer.auth.getUser();
    if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const limited = await rateLimitproxy(req, user.id);
    if (limited) return limited;

    const body = await req.json();
    const { conversation_id, message, use_template, template_name, template_variables } = body;

    if (!conversation_id) {
      return NextResponse.json({ error: 'conversation_id required' }, { status: 400 });
    }

    if (typeof message !== 'string' || message.trim().length === 0 || message.trim().length > 4096) {
      return NextResponse.json({ error: 'Message must be between 1 and 4096 characters' }, { status: 400 });
    }

    const { data: callerProfile } = await admin
      .from('portal_users')
      .select('id, role, school_id, full_name, email, phone, primary_teacher_id')
      .eq('id', user.id)
      .single();

    const role = callerProfile?.role ?? '';
    if (!['admin', 'teacher', 'school', 'student', 'parent'].includes(role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { data: conv } = await admin
      .from('whatsapp_conversations')
      .select('id, portal_user_id, phone_number, contact_name, assigned_staff_id, unread_count')
      .eq('id', conversation_id)
      .maybeSingle();

    // A person writing in their own chat with the office: a parent, a learner, a teacher or a school.
    if (conv?.portal_user_id === callerProfile!.id || role === 'student' || role === 'parent') {
      if (!conv || conv.portal_user_id !== callerProfile!.id) {
        return NextResponse.json({ error: 'Access denied' }, { status: 403 });
      }
      if (typeof message !== 'string' || message.trim().length === 0 || message.trim().length > 4096) {
        return NextResponse.json({ error: 'Message must be between 1 and 4096 characters' }, { status: 400 });
      }
      const learnerPolicy = await evaluateAndTrackMessage({
        senderId: callerProfile!.id,
        senderRole: role as 'student' | 'parent' | 'teacher' | 'school',
        channel: 'inapp_direct',
        message: message.trim(),
        targetConversationId: conversation_id,
      });
      if (!learnerPolicy.allowed) {
        return NextResponse.json({
          error: learnerPolicy.reason ?? 'Message blocked by safety policy',
          cooldown_remaining_seconds: learnerPolicy.cooldownRemainingSeconds ?? null,
          remaining_daily: learnerPolicy.remainingDaily ?? null,
        }, { status: learnerPolicy.cooldownRemainingSeconds ? 429 : 403 });
      }

      const { data: newMessage, error: msgErr } = await admin
        .from('whatsapp_messages')
        .insert({
          conversation_id,
          direction: 'inbound',
          body: message.trim(),
          status: 'received',
          // whatsapp_messages has no sender_id column — record the sender in metadata.
          metadata: { sender_id: callerProfile!.id, source: 'parent_portal' },
          created_at: new Date().toISOString(),
        })
        .select()
        .single();
      if (msgErr) {
        console.error('[inbox/send] message insert failed:', msgErr.message);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
      }
      await admin.from('whatsapp_conversations').update({
        // Without this the office never saw that a message was new.
        unread_count: (conv.unread_count ?? 0) + 1,
        user_seen_at: new Date().toISOString(),
        last_message_at: new Date().toISOString(),
        last_message_preview: message.trim().slice(0, 100),
        updated_at: new Date().toISOString(),
      }).eq('id', conversation_id);
      await tellOffice(admin, { from: callerProfile!.full_name, chatId: conversation_id, writerId: callerProfile!.id });
      try {
        const ownTeacher = callerProfile!.primary_teacher_id ?? (role === 'student' ? (await teachersOf(admin, [callerProfile!.id]))[0] : null) ?? null;
        const request = await recordCommunicationCaseEvent(admin, {
          requesterId: callerProfile!.id,
          requesterName: callerProfile!.full_name,
          requesterEmail: callerProfile!.email ?? null,
          requesterPhone: callerProfile!.phone ?? conv.phone_number ?? null,
          schoolId: callerProfile!.school_id ?? null,
          classOwnerId: ownTeacher,
          assignedTo: conv.assigned_staff_id ?? null,
          officeTold: true,
          subject: 'Message in the app',
          body: message.trim(),
          category: 'general',
          channel: 'in_app',
          direction: 'inbound',
          sourceType: 'whatsapp_message',
          sourceId: newMessage.id,
          actorId: callerProfile!.id,
        });
        // Whoever is asked to answer must be able to open the chat.
        if (request.assignedTo && !conv.assigned_staff_id) {
          await admin.from('whatsapp_conversations').update({ assigned_staff_id: request.assignedTo }).eq('id', conversation_id).is('assigned_staff_id', null);
        }
      } catch (caseError) {
        console.error('[inbox/send] unable to create communication case:', caseError);
      }

      return NextResponse.json({ success: true, data: newMessage });
    }

    // ── Staff path (original behaviour) ─────────────────────────────────────
    const caller = callerProfile as { id: string; role: string; school_id: string | null; full_name: string };

    // Fetch conversation to get phone number, opt-out status and scope.
    const { data: conversation, error: convErr } = await admin
      .from('whatsapp_conversations')
      .select('phone_number, contact_name, opted_out, assigned_staff_id, portal_user_id, portal_user:portal_users!whatsapp_conversations_portal_user_id_fkey(school_id, full_name, email, phone, primary_teacher_id)')
      .eq('id', conversation_id)
      .single();

    if (convErr || !conversation) {
      return NextResponse.json({ error: 'Conversation not found' }, { status: 404 });
    }

    const portalUser = Array.isArray((conversation as any).portal_user)
      ? (conversation as any).portal_user[0]
      : (conversation as any).portal_user;

    if (!mayOpenOffice(caller, conversation, portalUser?.school_id ?? null)) {
      return NextResponse.json({ error: 'This chat could not be found.' }, { status: 404 });
    }

    if (!conversation.portal_user_id && !conversation.assigned_staff_id && (await loadCommunicationPolicy()).require_staff_assignment_for_external_wa) {
      return NextResponse.json({ error: 'Give this chat to a member of staff first, then reply.' }, { status: 409 });
    }

    // Check if user has opted out
    if (conversation.opted_out) {
      return NextResponse.json({ 
        error: 'This person asked us to stop WhatsApp messages. They can send START to begin again.',
        opted_out: true
      }, { status: 403 });
    }

    const policy = await evaluateAndTrackMessage({
      senderId: caller.id,
      senderRole: (caller.role ?? 'teacher') as 'student' | 'parent' | 'teacher' | 'admin' | 'school',
      channel: 'whatsapp_direct',
      message: message.trim(),
      targetConversationId: conversation_id,
    });
    if (!policy.allowed) {
      return NextResponse.json(
        {
          error: policy.reason ?? 'Message blocked by safety policy',
          cooldown_remaining_seconds: policy.cooldownRemainingSeconds ?? null,
          remaining_daily: policy.remainingDaily ?? null,
          recommendation: policy.recommendation ?? 'none',
        },
        { status: policy.cooldownRemainingSeconds ? 429 : 403 },
      );
    }

    const ALLOWED_TEMPLATES = ['student_update_notification', 'payment_reminder', 'general_notification'];
    if (use_template && template_name && !ALLOWED_TEMPLATES.includes(template_name)) {
      return NextResponse.json({ error: 'Invalid template name' }, { status: 400 });
    }

    // Try to send via WhatsApp Business API
    // use_template=true → approved template (for initiating conversations)
    // default → free-form text (only works within 24h reply window)
    // Somebody with no number still gets the message in the app.
    const whatsappResult: any = !conversation.phone_number ? { success: false, reason: 'no_number' } : use_template
      ? await sendWhatsAppTemplate(
          conversation.phone_number,
          template_name || 'student_update_notification',
          template_variables || [conversation.contact_name || 'Parent', message.trim()],
        )
      : await sendWhatsAppMessage(conversation.phone_number, message.trim());

    // Determine message status based on API result
    let messageStatus = 'sent';
    const metadata: any = {
      sent_by: caller.id,
      sent_by_name: caller.full_name,
      sent_by_role: caller.role,
      channel_label: 'Rillcod Company WhatsApp',
      company_representative: true,
    };

    if (whatsappResult.success) {
      messageStatus = 'sent';
      metadata.whatsapp_message_id = whatsappResult.messageId;
      metadata.api_response = 'success';
    } else {
      messageStatus = 'pending'; // Will retry or send manually
      metadata.api_error = whatsappResult.reason;
      metadata.error_details = whatsappResult.error;
      metadata.is_not_whatsapp_user = (whatsappResult as any).isNotWhatsAppUser || false;
      metadata.is_rate_limit_error = (whatsappResult as any).isRateLimitError || false;
      metadata.error_code = whatsappResult.errorCode;
    }

    // Create outbound message record in database
    const { data: newMessage, error: msgErr } = await admin
      .from('whatsapp_messages')
      .insert({
        conversation_id,
        direction: 'outbound',
        body: message.trim(),
        status: messageStatus,
        metadata,
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (msgErr) {
      console.error('[inbox/send] message insert failed:', msgErr.message);
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }

    // A message that is already on their phone needs no second line in the bell.
    if (!whatsappResult.success) await tellReader(admin, { userId: conversation.portal_user_id, from: 'Rillcod', chatId: conversation_id });

    // Update conversation last_message
    await admin
      .from('whatsapp_conversations')
      .update({
        last_message_at: new Date().toISOString(),
        last_message_preview: message.trim().slice(0, 100),
        updated_at: new Date().toISOString(),
      })
      .eq('id', conversation_id);

    try {
      const caseResult = await recordCommunicationCaseEvent(admin, {
        requesterId: conversation.portal_user_id ?? null,
        requesterName: portalUser?.full_name ?? conversation.contact_name ?? null,
        requesterEmail: portalUser?.email ?? null,
        requesterPhone: portalUser?.phone ?? conversation.phone_number ?? null,
        schoolId: portalUser?.school_id ?? null,
        classOwnerId: portalUser?.primary_teacher_id ?? null,
        assignedTo: conversation.assigned_staff_id ?? caller.id,
        subject: 'WhatsApp message',
        body: message.trim(),
        category: 'general',
        channel: 'whatsapp',
        direction: 'outbound',
        sourceType: 'whatsapp_message',
        sourceId: newMessage.id,
        actorId: caller.id,
        provider: 'meta',
        providerMessageId: whatsappResult.messageId || null,
        deliveryStatus: whatsappResult.success ? 'sent' : 'failed',
      });
      if (whatsappResult.deliveryLogId) {
        await admin.from('communication_delivery_log').update({
          case_id: caseResult.caseId,
          case_event_id: caseResult.eventId,
          automated: false,
          metadata: { whatsapp_message_row_id: newMessage.id, conversation_id },
          updated_at: new Date().toISOString(),
        }).eq('id', whatsappResult.deliveryLogId);
      }
    } catch (caseError) {
      console.error('[inbox/send] unable to update communication case:', caseError);
    }

    // Return appropriate response
    if (whatsappResult.success) {
      return NextResponse.json({ 
        success: true, 
        data: newMessage,
        whatsapp_status: 'sent',
        message: 'Message sent through the Rillcod company WhatsApp channel',
        policy: {
          remaining_daily: policy.remainingDaily ?? null,
          recommendation: policy.recommendation ?? 'none',
        },
      });
    } else {
      const isNotWhatsAppUser = (whatsappResult as any).isNotWhatsAppUser || whatsappResult.reason === 'not_whatsapp_user';
      const isRateLimitError = (whatsappResult as any).isRateLimitError || whatsappResult.reason === 'rate_limit';
      
      return NextResponse.json({ 
        success: true, 
        data: newMessage,
        whatsapp_status: 'pending',
        is_not_whatsapp_user: isNotWhatsAppUser,
        is_rate_limit_error: isRateLimitError,
        in_app: !!conversation.portal_user_id,
        message: isNotWhatsAppUser
          ? 'This number is not on WhatsApp.'
          : isRateLimitError
            ? 'WhatsApp did not take the message because too many went out. Try again later.'
            : 'The message did not go out on WhatsApp.',
        fallback_url: conversation.phone_number ? `https://wa.me/${conversation.phone_number.replace(/\D/g, '')}` : null,
        policy: {
          remaining_daily: policy.remainingDaily ?? null,
          recommendation: policy.recommendation ?? 'none',
        },
      });
    }
  } catch (err: any) {
    const status = err.message === 'Unauthorized' ? 401 : err.message?.includes('Forbidden') ? 403 : 500;
    if (status === 500) console.error('[inbox/send]', err);
    return NextResponse.json({ error: status === 500 ? 'Internal server error' : err.message }, { status });
  }
}
