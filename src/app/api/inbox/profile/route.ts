import { NextRequest, NextResponse } from 'next/server';
import { inboxCaller } from '@/lib/inbox/people';
import { chatPhone } from '@/lib/inbox/types';

// PATCH /api/inbox/profile { phone }: a first WhatsApp number for somebody who has none. A number already there is changed on the profile page.
export async function PATCH(req: NextRequest) {
  try {
    const signedIn = await inboxCaller();
    if (!signedIn) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
    const { db, caller } = signedIn;
    if (caller.role === 'student') return NextResponse.json({ error: 'Your parent or teacher can add a number for you.' }, { status: 403 });
    const phone = chatPhone((await req.json().catch(() => ({}))).phone);
    if (!phone) return NextResponse.json({ error: 'Check the number. It should look like 0803 123 4567.' }, { status: 400 });
    if (caller.phone?.trim()) return NextResponse.json({ error: 'You already have a number. Change it on your profile page.' }, { status: 409 });
    const { error } = await db.from('portal_users').update({ phone, updated_at: new Date().toISOString() }).eq('id', caller.id);
    if (error) throw error;
    if (caller.role === 'parent') {
      const { upsertBookParent } = await import('@/lib/crm/contact-book');
      await upsertBookParent(db, { fullName: caller.full_name ?? '', email: caller.email ?? '', phone, source: 'self_confirm', lastChannel: 'inbox', role: 'parent', userId: caller.id })
        .catch((cause: unknown) => console.error('[inbox/profile] contact book:', cause));
    }
    return NextResponse.json({ success: true });
  } catch (cause) {
    console.error('[inbox/profile]', cause);
    return NextResponse.json({ error: 'The number could not be saved. Please try again.' }, { status: 500 });
  }
}
