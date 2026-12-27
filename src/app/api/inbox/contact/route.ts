import { NextRequest, NextResponse } from 'next/server';
import { inboxCaller } from '@/lib/inbox/people';

// PATCH /api/inbox/contact { conversation_id, full_name }: names a number that has no account.
// People with an account are corrected in Contacts, the one place for that.
export async function PATCH(req: NextRequest) {
  try {
    const signedIn = await inboxCaller();
    if (!signedIn || !['admin', 'teacher', 'school'].includes(signedIn.caller.role)) return NextResponse.json({ error: 'Only staff can do this.' }, { status: 403 });
    const body = await req.json().catch(() => ({}));
    const name = String(body.full_name ?? '').trim().slice(0, 100);
    if (!name || typeof body.conversation_id !== 'string') return NextResponse.json({ error: 'Write the name first.' }, { status: 400 });
    let query = signedIn.db.from('whatsapp_conversations').update({ contact_name: name }).eq('id', body.conversation_id).is('portal_user_id', null);
    if (signedIn.caller.role !== 'admin') query = query.eq('assigned_staff_id', signedIn.caller.id);
    const { data, error } = await query.select('id');
    if (error) throw error;
    if (!data?.length) return NextResponse.json({ error: 'This chat could not be found.' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (cause) {
    console.error('[inbox/contact]', cause);
    return NextResponse.json({ error: 'The name could not be saved. Please try again.' }, { status: 500 });
  }
}
