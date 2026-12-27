import { NextRequest, NextResponse } from 'next/server';
import { inboxCaller } from '@/lib/inbox/people';
import { openChatWith } from '@/lib/inbox/threads';

// POST /api/inbox/threads { person_id }: opens the chat with one person, or finds the one already there.
export async function POST(req: NextRequest) {
  try {
    const signedIn = await inboxCaller();
    if (!signedIn) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
    const { person_id } = await req.json().catch(() => ({}));
    if (typeof person_id !== 'string' || !person_id) return NextResponse.json({ error: 'Choose who to write to.' }, { status: 400 });
    const chat = await openChatWith(signedIn.db, signedIn.caller, person_id);
    if (!chat) return NextResponse.json({ error: 'You cannot write to this person from here.' }, { status: 403 });
    return NextResponse.json({ data: chat });
  } catch (cause) {
    console.error('[inbox/threads]', cause);
    return NextResponse.json({ error: 'The chat could not be opened. Please try again.' }, { status: 500 });
  }
}
