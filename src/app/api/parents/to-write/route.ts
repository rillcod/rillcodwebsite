import { NextRequest, NextResponse } from 'next/server';
import { loadFamily, loadToWrite, noteWritten, takeBack } from '@/lib/parents/load-to-write';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const place = (from: { class_id?: unknown; school_id?: unknown }) => ({ classId: UUID.test(String(from.class_id ?? '')) ? String(from.class_id) : null, schoolId: UUID.test(String(from.school_id ?? '')) ? String(from.school_id) : null });

async function caller() {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const { data } = await createAdminClient().from('portal_users').select('id, full_name, role, school_id, is_active').eq('id', user.id).maybeSingle();
  return data && data.is_active !== false && ['admin', 'teacher'].includes(data.role) ? data as { id: string; full_name: string | null; role: string; school_id: string | null } : null;
}

/** GET: the families to write to today. GET ?phone=: what we know about one family. */
export async function GET(req: NextRequest) {
  const me = await caller();
  if (!me) return reply({ error: 'Only the office and teachers can open this.' }, 403);
  const { searchParams } = req.nextUrl, phone = searchParams.get('phone');
  try {
    const db = createAdminClient();
    if (!phone) return reply({ data: await loadToWrite(db, me) });
    const one = await loadFamily(db, me, phone.replace(/\D/g, ''), place(Object.fromEntries(searchParams)));
    return one ? reply({ data: one }) : reply({ error: 'This number is not a parent of a child in your classes.' }, 404);
  } catch (error) {
    console.error('[to-write] read', error);
    return reply({ error: 'This could not be opened. Please try again.' }, 500);
  }
}

/** POST { phone, words, about } keeps a note that a person wrote. POST { phone, undo: id } takes it back. */
export async function POST(req: NextRequest) {
  const me = await caller();
  if (!me) return reply({ error: 'Only the office and teachers can do this.' }, 403);
  const body = await req.json().catch(() => ({})), words = String(body.words ?? '').trim().slice(0, 3000);
  try {
    const db = createAdminClient();
    const one = await loadFamily(db, me, String(body.phone ?? '').replace(/\D/g, ''), place(body));
    if (!one) return reply({ error: 'This number is not a parent of a child in your classes.' }, 403);
    if (UUID.test(String(body.undo ?? ''))) return await takeBack(db, me, one.family, body.undo) ? reply({ ok: true }) : reply({ error: 'That note was not found.' }, 404);
    if (!words) return reply({ error: 'Please write the message first.' }, 400);
    return reply({ id: await noteWritten(db, me, one.family, words, body.about === 'fee') });
  } catch (error) {
    console.error('[to-write] note', error);
    return reply({ error: 'We could not keep a note of this message. Please try again.' }, 500);
  }
}
