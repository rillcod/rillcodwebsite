import { NextRequest, NextResponse } from 'next/server';
import { inboxCaller } from '@/lib/inbox/people';
import { loadInbox, mayOpenOffice } from '@/lib/inbox/list';
import { officeChatOf } from '@/lib/inbox/threads';
import type { ChatMessage } from '@/lib/inbox/types';
import { getWhatsAppCloudApiMode } from '@/lib/whatsapp/approval';

const trouble = (cause: unknown) => {
  console.error('[inbox]', cause);
  return NextResponse.json({ error: 'The inbox could not be loaded. Please try again.' }, { status: 500 });
};

// GET /api/inbox: every chat this person has. ?count=1: only how many messages are new.
// GET /api/inbox?conversation_id=…: the messages of one office chat.
export async function GET(req: NextRequest) {
  try {
    const signedIn = await inboxCaller();
    if (!signedIn) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
    const { db, caller } = signedIn;
    const params = new URL(req.url).searchParams;
    const id = params.get('conversation_id');

    if (!id) {
      const chats = await loadInbox(db, caller);
      const unread = chats.reduce((sum, chat) => sum + chat.unread, 0);
      return NextResponse.json(params.get('count') ? { unread } : { data: chats, unread, whatsapp_ready: getWhatsAppCloudApiMode() === 'approved' });
    }

    const { data: chat, error } = await db.from('whatsapp_conversations')
      .select('id, portal_user_id, assigned_staff_id, person:portal_users!whatsapp_conversations_portal_user_id_fkey(school_id)').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!chat || !mayOpenOffice(caller, chat, chat.person?.school_id ?? null)) return NextResponse.json({ error: 'This chat could not be found.' }, { status: 404 });

    // The newest messages, not the first ones ever written.
    const { data: rows, error: readError } = await db.from('whatsapp_messages')
      .select('id, direction, body, status, created_at, metadata').eq('conversation_id', id).order('created_at', { ascending: false }).limit(200);
    if (readError) throw readError;

    const own = chat.portal_user_id === caller.id;
    // Each side clears only its own new messages. A look by staff who are not answering clears nothing.
    if (own) await db.from('whatsapp_conversations').update({ user_seen_at: new Date().toISOString() }).eq('id', id);
    else if (caller.role === 'admin' || chat.assigned_staff_id === caller.id || !chat.assigned_staff_id) {
      await db.from('whatsapp_conversations').update({ unread_count: 0 }).eq('id', id).gt('unread_count', 0);
    }

    const data: ChatMessage[] = (rows ?? []).reverse().map((row: any) => ({
      id: row.id, mine: own ? row.direction === 'inbound' : row.direction === 'outbound',
      from: row.direction === 'outbound' ? row.metadata?.sent_by_name ?? null : null,
      body: row.body ?? '', at: row.created_at,
      state: row.status === 'read' ? 'seen' : own ? 'app' : row.status === 'pending' ? (chat.portal_user_id ? 'app' : 'waiting') : 'sent',
    }));
    return NextResponse.json({ data });
  } catch (cause) { return trouble(cause); }
}

// POST /api/inbox: opens this person's own chat with the Rillcod office.
export async function POST() {
  try {
    const signedIn = await inboxCaller();
    if (!signedIn) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
    if (signedIn.caller.role === 'admin') return NextResponse.json({ error: 'You are the office.' }, { status: 400 });
    return NextResponse.json({ data: { kind: 'office', id: await officeChatOf(signedIn.db, signedIn.caller) } });
  } catch (cause) { return trouble(cause); }
}
