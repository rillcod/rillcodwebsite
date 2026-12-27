import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { canAccessSchool } from '@/lib/auth/school-scope';
import { normalizeCrmPhone } from '@/lib/crm/contact-book';

const ABOUT = new Set(['login', 'result', 'assignment', 'other']);

/** Staff opened WhatsApp to write to this learner's parent themselves. The words are not kept: they may hold a password. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const admin = createAdminClient() as any;
  const { data: caller } = await admin.from('portal_users').select('role, school_id').eq('id', user.id).maybeSingle();
  if (!caller || !['admin', 'teacher', 'school'].includes(caller.role)) return NextResponse.json({ error: 'Only staff can do this.' }, { status: 403 });

  const { id } = await context.params;
  const { data: learner } = await admin.from('students').select('id, school_id, parent_phone').eq('id', id).maybeSingle();
  if (!learner) return NextResponse.json({ error: 'Learner not found.' }, { status: 404 });
  if (!(await canAccessSchool(user.id, caller, learner.school_id))) return NextResponse.json({ error: 'This learner is not in your school.' }, { status: 403 });
  const phone = normalizeCrmPhone(learner.parent_phone);
  if (!phone) return NextResponse.json({ error: 'No parent number is saved.' }, { status: 400 });

  const about = String((await request.json().catch(() => ({})))?.about ?? '');
  const now = new Date().toISOString();
  const { error } = await admin.from('communication_delivery_log').insert({
    channel: 'whatsapp', recipient: phone, school_id: learner.school_id, status: 'sent', automated: false,
    provider: 'by_hand', source_type: ABOUT.has(about) ? about : 'other', source_id: learner.id,
    metadata: { opened_by: user.id }, sent_at: now, updated_at: now,
  });
  if (error) {
    console.error('[students/messaged] could not record:', error.message);
    return NextResponse.json({ error: 'WhatsApp opened, but we could not record it.' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
