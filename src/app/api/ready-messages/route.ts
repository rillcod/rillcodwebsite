import { NextRequest, NextResponse } from 'next/server';
import { messageFacts } from '@/lib/messages/facts';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function caller() {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const { data } = await createAdminClient().from('portal_users').select('id, role, school_id, is_active').eq('id', user.id).maybeSingle();
  return data && data.is_active !== false && ['admin', 'teacher', 'school'].includes(data.role) ? data as { id: string; role: string; school_id: string | null } : null;
}

/** GET ?school_id= — what the system can fill in by itself, and the messages this person kept. */
export async function GET(req: NextRequest) {
  const me = await caller();
  if (!me) return reply({ error: 'Only staff can open this.' }, 403);
  const db = createAdminClient() as any;
  try {
    const [facts, mine] = await Promise.all([
      messageFacts(db, me, req.nextUrl.searchParams.get('school_id')),
      db.from('staff_messages').select('id, title, body, for_all, owner_id').or(`owner_id.eq.${me.id},for_all.eq.true`).order('created_at', { ascending: false }),
    ]);
    if (mine.error) throw new Error(mine.error.message);
    return reply({ facts, mine: mine.data.map(({ owner_id, ...row }: any) => ({ ...row, can_change: owner_id === me.id || me.role === 'admin' })), can_share: me.role === 'admin' });
  } catch (error) {
    console.error('[ready-messages] read', error);
    return reply({ error: 'The ready messages did not load. You can still write your own.' }, 500);
  }
}

/** POST { body, for_all? } keeps a message to use again. */
export async function POST(req: NextRequest) {
  const me = await caller();
  if (!me) return reply({ error: 'Only staff can do this.' }, 403);
  const input = await req.json().catch(() => ({}));
  const body = String(input.body ?? '').trim().slice(0, 4000);
  if (!body) return reply({ error: 'Write the message first.' }, 400);
  const title = body.replace(/[*_#]/g, '').split('\n')[0].replace(/^dear parents,?\s*/i, '').slice(0, 60).trim() || 'My message';
  const { data, error } = await (createAdminClient() as any).from('staff_messages').insert({ owner_id: me.id, title, body, for_all: me.role === 'admin' && input.for_all === true }).select('id, title, body, for_all').single();
  return error ? reply({ error: 'It was not saved. Please try again.' }, 500) : reply({ data: { ...data, can_change: true } }, 201);
}

export async function DELETE(req: NextRequest) {
  const me = await caller();
  if (!me) return reply({ error: 'Only staff can do this.' }, 403);
  let gone = (createAdminClient() as any).from('staff_messages').delete().eq('id', req.nextUrl.searchParams.get('id') ?? '');
  if (me.role !== 'admin') gone = gone.eq('owner_id', me.id);
  const { error } = await gone;
  return error ? reply({ error: 'It was not removed. Please try again.' }, 500) : reply({ ok: true });
}
