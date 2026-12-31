import { createHash } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { logAudit } from '@/lib/audit/log';
import { evaluateAndTrackMessage } from '@/lib/communication/abusePolicy';
import { deliverNotificationsOnce } from '@/lib/notifications/deliver-once';
import { loadPhoneContacts } from '@/lib/parents/load-phone-contacts';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status });

/**
 * POST { text } puts a message on the Rillcod page of everybody in this class: its learners, and their parents
 * who have joined. WhatsApp is written from the teacher's own phone, in "Write to parents".
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id: classId } = await context.params;
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return reply({ error: 'Please log in again.' }, 401);
  const db = createAdminClient() as any;
  const { data: me } = await db.from('portal_users').select('id, role, school_id, is_active').eq('id', user.id).maybeSingle();
  if (!me || me.is_active === false || !['admin', 'teacher'].includes(me.role)) return reply({ error: 'Only the office and teachers can write to a class.' }, 403);
  const body = await request.json().catch(() => ({}));
  // WhatsApp shows *words* in bold. A page does not.
  const text = String(body.text ?? '').replace(/\*([^*\n]+)\*/g, '$1').trim().slice(0, 4000);
  if (!text) return reply({ error: 'Please write the message first.' }, 400);
  try {
    const { place, learners, contacts, classes } = await loadPhoneContacts(db, me, { classId });
    if (!place) return reply({ error: 'That class is not one of yours, or it is finished.' }, 403);
    const people = [...new Set([...learners.map((l) => l.id), ...contacts.flatMap((c) => c.userIds)])];
    if (!people.length) return reply({ error: 'Nobody is in this class yet.' }, 400);
    const safety = await evaluateAndTrackMessage({ senderId: me.id, senderRole: me.role, channel: 'broadcast', message: text });
    if (!safety.allowed) return reply({ error: safety.reason || 'This message cannot be sent.' }, 403);
    const now = new Date().toISOString();
    // The same words to the same class on the same day go out once, however often the button is pressed.
    const version = `${now.slice(0, 10)}-${createHash('sha256').update(text).digest('hex').slice(0, 16)}`;
    const sent = await deliverNotificationsOnce(db, people.map((user_id) => ({
      user_id, title: `Message for ${classes[0]?.name ?? place.name}`, message: text, type: 'info', is_read: false, created_at: now, updated_at: now,
    })), { sourceType: 'class_message', sourceId: classId, version });
    if (sent.error) throw new Error(sent.error);
    await logAudit(db, { action: 'write_to_class', actorId: me.id, resourceType: 'class', resourceId: classId, newValues: { people: sent.created } });
    return reply({ people: sent.created, message: sent.created ? `It is on the page of ${sent.created} ${sent.created === 1 ? 'person' : 'people'}.` : 'They have this message already.' });
  } catch (error) {
    console.error('[class message]', error);
    return reply({ error: 'It was not put on their page. Please try again.' }, 500);
  }
}
