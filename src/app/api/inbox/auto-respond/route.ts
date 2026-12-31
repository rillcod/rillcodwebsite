import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { automaticReply } from '@/lib/help/answers';
import { sendWhatsAppMessage } from '@/lib/whatsapp/send-message';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

const BOT_COOLDOWN_MINUTES = 5;

// POST /api/inbox/auto-respond
export async function POST(req: NextRequest) {
  try {
    // Internal-only endpoint — must be called with x-internal-secret header
    const INTERNAL_SECRET = process.env.CRON_SECRET;
    if (!INTERNAL_SECRET) {
      console.error('[auto-respond] CRON_SECRET not configured — rejecting all requests');
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const callerSecret = req.headers.get('x-internal-secret');
    if (!callerSecret || callerSecret !== INTERNAL_SECRET) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const admin = adminClient();
    const body = await req.json();
    const { message, conversation_id, phone_number } = body;

    if (typeof message !== 'string' || message.length > 4096) {
      return NextResponse.json({ error: 'Invalid message' }, { status: 400 });
    }
    if (typeof conversation_id !== 'string' || conversation_id.length > 36) {
      return NextResponse.json({ error: 'Invalid conversation_id' }, { status: 400 });
    }

    // Fetch conversation + opted_out status
    const { data: conv } = await admin
      .from('whatsapp_conversations')
      .select('portal_user_id, opted_out')
      .eq('id', conversation_id)
      .single();

    if (!conv?.portal_user_id) return NextResponse.json({ success: true, responded: false, message: 'Unlinked conversation — skipping bot' });
    if (conv.opted_out) return NextResponse.json({ success: true, responded: false, message: 'User opted out' });

    const { data: portalUser } = await admin
      .from('portal_users')
      .select('full_name, school_id')
      .eq('id', conv.portal_user_id)
      .single();

    if (!portalUser?.school_id) return NextResponse.json({ success: true, responded: false, message: 'No school association' });

    // School-level enable/disable + human takeover timeout
    const { data: settings } = await admin
      .from('school_whatsapp_settings')
      .select('is_enabled, human_takeover_timeout_minutes')
      .eq('school_id', portalUser.school_id)
      .maybeSingle();

    if (settings && !settings.is_enabled) {
      return NextResponse.json({ success: true, responded: false, message: 'Auto-responder disabled for this school' });
    }

    const humanTimeout = settings?.human_takeover_timeout_minutes ?? 30;
    const sinceHuman = new Date(Date.now() - humanTimeout * 60 * 1000).toISOString();

    // Human takeover check: staff replied recently (not a bot message)
    const { data: recentHuman } = await admin
      .from('whatsapp_messages')
      .select('id')
      .eq('conversation_id', conversation_id)
      .eq('direction', 'outbound')
      .filter('metadata->>auto_response', 'is', null)
      .gte('created_at', sinceHuman)
      .limit(1)
      .maybeSingle();

    if (recentHuman) {
      return NextResponse.json({ success: true, responded: false, message: 'Human is in active conversation' });
    }

    // Bot cooldown: don't auto-respond twice to same convo within BOT_COOLDOWN_MINUTES
    const sinceBotCooldown = new Date(Date.now() - BOT_COOLDOWN_MINUTES * 60 * 1000).toISOString();
    const { data: recentBot } = await admin
      .from('whatsapp_messages')
      .select('id')
      .eq('conversation_id', conversation_id)
      .eq('direction', 'outbound')
      .filter('metadata->>auto_response', 'eq', 'true')
      .gte('created_at', sinceBotCooldown)
      .limit(1)
      .maybeSingle();

    if (recentBot) {
      return NextResponse.json({ success: true, responded: false, message: 'Bot cooldown active' });
    }

    const firstName = (portalUser.full_name || 'there').split(' ')[0];
    const reply = automaticReply(message, firstName);
    if (!reply) {
      return NextResponse.json({ success: true, responded: false, message: 'No ready answer, left for a person' });
    }
    const autoResponse = reply.text;

    let whatsappMessageId: string | null = null;
    let apiStatus = 'pending';
    let waResult: Awaited<ReturnType<typeof sendWhatsAppMessage>> | null = null;

    if (phone_number) {
      waResult = await sendWhatsAppMessage({
        to: phone_number.replace(/\D/g, ''),
        type: 'text',
        body: autoResponse,
      });

      if (waResult.success) {
        whatsappMessageId = waResult.messageId ?? null;
        apiStatus = 'sent';
      } else {
        console.error('[AutoRespond] WhatsApp API failed:', waResult.error);
      }
    }

    const { data: newMessage, error: msgErr } = await admin
      .from('whatsapp_messages')
      .insert({
        conversation_id,
        direction: 'outbound',
        body: autoResponse,
        status: apiStatus,
        created_at: new Date().toISOString(),
        metadata: {
          auto_response: true,
          intent: reply.about,
          whatsapp_message_id: whatsappMessageId,
        },
      })
      .select()
      .single();

    if (msgErr) {
      console.error('[auto-respond] insert failed:', msgErr.message);
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }

    if (waResult?.deliveryLogId) {
      try {
        await admin.from('communication_delivery_log').update({
          metadata: {
            auto_response: true,
            intent: reply.about,
            whatsapp_message_row_id: newMessage.id,
            conversation_id,
          },
          updated_at: new Date().toISOString(),
        }).eq('id', waResult.deliveryLogId);
      } catch (deliveryError) {
        console.error('[auto-respond] delivery log update failed:', deliveryError);
      }
    }

    await admin
      .from('whatsapp_conversations')
      .update({
        last_message_at: new Date().toISOString(),
        last_message_preview: `Automatic answer: ${autoResponse.replace(/\s+/g, ' ').slice(0, 80)}`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', conversation_id);

    return NextResponse.json({ success: true, responded: true, intent: reply.about, whatsapp_status: apiStatus, data: newMessage });
  } catch (err: any) {
    console.error('[auto-respond]', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
