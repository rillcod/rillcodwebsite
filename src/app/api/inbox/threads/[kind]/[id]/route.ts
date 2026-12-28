import { NextRequest, NextResponse } from 'next/server';
import { evaluateAndTrackMessage } from '@/lib/communication/abusePolicy';
import { recordCommunicationCaseEvent } from '@/lib/communication/cases';
import { inboxCaller } from '@/lib/inbox/people';
import { tellReader } from '@/lib/inbox/tell-reader';
import { openThread, TABLES, threadMessages } from '@/lib/inbox/threads';
import { PRIVATE_KINDS, type PrivateKind } from '@/lib/inbox/types';
import { rateLimitproxy } from '@/proxies/rateLimit.proxy';

type Context = { params: Promise<{ kind: string; id: string }> };
const no = (error: string, status: number) => NextResponse.json({ error }, { status });

async function enter(context: Context) {
  const { kind, id } = await context.params;
  const signedIn = await inboxCaller();
  if (!signedIn) return { stop: no('Please sign in again.', 401) };
  if (!PRIVATE_KINDS.includes(kind as PrivateKind)) return { stop: no('This chat could not be found.', 404) };
  const open = await openThread(signedIn.db, signedIn.caller, kind as PrivateKind, id);
  if (!open) return { stop: no('This chat could not be found.', 404) };
  return { ...signedIn, ...open, kind: kind as PrivateKind, id };
}
const trouble = (cause: unknown) => { console.error('[inbox/thread]', cause); return no('Something went wrong. Please try again.', 500); };

export async function GET(_req: NextRequest, context: Context) {
  try {
    const chat = await enter(context);
    if ('stop' in chat) return chat.stop;
    return NextResponse.json({ data: await threadMessages(chat.db, chat.caller, chat.kind, chat.id, chat.seat) });
  } catch (cause) { return trouble(cause); }
}

export async function POST(req: NextRequest, context: Context) {
  try {
    const chat = await enter(context);
    if ('stop' in chat) return chat.stop;
    const { db, caller, kind, id, thread } = chat;
    if (chat.seat !== 'member') return no('Only the two people in this chat can write in it.', 403);
    const limited = await rateLimitproxy(req, caller.id);
    if (limited) return limited;
    const { body: typed } = await req.json().catch(() => ({}));
    const body = typeof typed === 'string' ? typed.trim() : '';
    if (!body || body.length > 4096) return no('Write a message first. It can have up to 4,096 letters.', 400);

    const policy = await evaluateAndTrackMessage({ senderId: caller.id, senderRole: caller.role as any, channel: 'inapp_direct', message: body, targetConversationId: id });
    if (!policy.allowed) {
      return NextResponse.json({ error: policy.reason ?? 'This message could not be sent.', wait: policy.cooldownRemainingSeconds ?? null }, { status: policy.cooldownRemainingSeconds ? 429 : 403 });
    }
    const table = TABLES[kind];
    const { data: row, error } = await db.from(table.messages).insert({ [table.link]: id, sender_id: caller.id, body }).select('*').single();
    if (error) throw error;
    if (kind !== 'parent') await db.from(table.threads).update({ updated_at: new Date().toISOString() }).eq('id', id);

    const fromTeacher = caller.id === thread.teacher_id;
    const readers = !fromTeacher ? [thread.teacher_id]
      : kind === 'parent' ? [thread.parent_id] : kind === 'student' ? [thread.student_id]
        : ((await db.from('portal_users').select('id').eq('role', 'school').eq('school_id', thread.school_id).eq('is_active', true).neq('is_deleted', true)).data ?? []).map((person: any) => person.id);
    await Promise.all(readers.map((userId: string | undefined) => tellReader(db, { userId, from: caller.full_name, chatId: id })));

    // An unanswered family message is chased, and the office hears of it. A learner's message counts the same as a parent's.
    if (kind !== 'school') {
      const writerId = kind === 'parent' ? thread.parent_id : thread.student_id;
      try {
        const { data: parent } = await db.from('portal_users').select('full_name, email, phone, school_id').eq('id', writerId).maybeSingle();
        await recordCommunicationCaseEvent(db, {
          requesterId: writerId, requesterName: parent?.full_name ?? null, requesterEmail: parent?.email ?? null, requesterPhone: parent?.phone ?? null,
          schoolId: parent?.school_id ?? null, classOwnerId: thread.teacher_id, assignedTo: thread.teacher_id, tellAssignee: false,
          subject: kind === 'parent' ? 'Parent and teacher chat' : 'Learner and teacher chat', body, category: 'academic', channel: 'in_app', direction: fromTeacher ? 'outbound' : 'inbound',
          sourceType: `${kind}_teacher_message`, sourceId: row.id, actorId: caller.id, metadata: { thread_id: id, student_id: thread.student_id },
        });
      } catch (cause) { console.error('[inbox/thread] help request not updated:', cause); }
    }
    return NextResponse.json({ data: { id: row.id, mine: true, from: caller.full_name, body, at: row[table.at], state: 'app' }, left_today: policy.remainingDaily ?? null }, { status: 201 });
  } catch (cause) { return trouble(cause); }
}

// Only the office may delete a chat. Chats with children and parents are a safety record.
export async function DELETE(_req: NextRequest, context: Context) {
  try {
    const chat = await enter(context);
    if ('stop' in chat) return chat.stop;
    if (chat.caller.role !== 'admin') return no('Only the office can delete a chat.', 403);
    const table = TABLES[chat.kind];
    const { error: messagesError } = await chat.db.from(table.messages).delete().eq(table.link, chat.id);
    if (messagesError) throw messagesError;
    const { error } = await chat.db.from(table.threads).delete().eq('id', chat.id);
    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (cause) { return trouble(cause); }
}
