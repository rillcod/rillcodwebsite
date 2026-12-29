import { NextRequest, NextResponse } from 'next/server';
import { changeSchoolCode, loadPhoneContacts, rememberHave, rememberSaved, sayInGroup } from '@/lib/parents/load-phone-contacts';
import { decideAnswers, joinLinkFor } from '@/lib/parents/join';
import { phoneLink } from '@/lib/practice/link';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function caller() {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const { data } = await createAdminClient().from('portal_users').select('id, role, school_id, is_active').eq('id', user.id).maybeSingle();
  return data && data.is_active !== false && ['admin', 'teacher', 'school'].includes(data.role) ? data as { id: string; role: string; school_id: string | null } : null;
}

/** GET ?class_id= or ?school_id= or neither: the parents of those classes, named for a phone. ?lines=1 adds how each school stands. */
export async function GET(req: NextRequest) {
  const me = await caller();
  if (!me) return reply({ error: 'Only staff can open this list.' }, 403);
  const { searchParams } = req.nextUrl;
  try {
    return reply({ data: await loadPhoneContacts(createAdminClient(), me, { classId: searchParams.get('class_id'), schoolId: searchParams.get('school_id'), lines: searchParams.get('lines') === '1' }), can_change: me.role !== 'school' });
  } catch (error) {
    console.error('[phone-contacts] read', error);
    return reply({ error: 'The list could not be opened. Please try again.' }, 500);
  }
}

/** POST { do: 'saved', phones } | { do: 'whatsapp', phone, on } | { do: 'forget', phones } | { do: 'group', phones, in } | { do: 'have', people: [{ phone, name }] } | { do: 'link' } | { do: 'links' } | { do: 'phone' } | { do: 'answers', yes: [{ id, learner_id }], no: [id] } | { do: 'code', school_id, code } */
export async function POST(req: NextRequest) {
  const me = await caller();
  if (!me) return reply({ error: 'Only staff can do this.' }, 403);
  const body = await req.json().catch(() => null);
  const db = createAdminClient() as any;
  try {
    if (body?.do === 'code') {
      const problem = await changeSchoolCode(db, me, String(body.school_id ?? ''), body.code);
      return problem ? reply({ error: problem }, 400) : reply({ ok: true });
    }
    if (body?.do === 'phone') {
      const link = phoneLink(me.id, { classId: UUID.test(body.class_id ?? '') ? body.class_id : null, schoolId: UUID.test(body.school_id ?? '') ? body.school_id : null }, Date.now() + 30 * 60_000);
      return reply({ url: `${(process.env.NEXT_PUBLIC_APP_URL || 'https://www.rillcod.com').replace(/\/$/, '')}/phone/${link}` });
    }
    if (body?.do === 'links') {
      if (me.role === 'school') return reply({ error: 'Only the office or a teacher can make the links.' }, 403);
      const { lines = [] } = await loadPhoneContacts(db, me, { lines: true });
      const codes: Record<string, string> = {};
      for (const s of lines) if (s.learners) codes[s.id] = await joinLinkFor(db, me.id, { id: s.id, kind: 'school', name: s.name, code: s.code, join: s.join, group: null, groupId: null, inGroup: [] });
      return reply({ codes });
    }
    if (body?.do === 'link' || body?.do === 'answers') {
      const { place, learners } = await loadPhoneContacts(db, me, { classId: body.class_id, schoolId: body.school_id });
      if (!place || me.role === 'school') return reply({ error: 'That class is not one of yours.' }, 403);
      if (body.do === 'link') return reply({ code: await joinLinkFor(db, me.id, place) });
      return reply(await decideAnswers(db, me.id, place, learners, body.yes, body.no));
    }
    if (body?.do === 'have') {
      const have = (Array.isArray(body.people) ? body.people : []).slice(0, 3000).map((p: any) => ({ phone: String(p?.phone ?? ''), name: String(p?.name ?? '').trim() }));
      return reply({ found: await rememberHave(db, me, await loadPhoneContacts(db, me, { classId: body.class_id, schoolId: body.school_id }), have) });
    }
    const phones: string[] = (Array.isArray(body?.phones) ? body.phones : [body?.phone]).filter((p: unknown) => typeof p === 'string' && /^\d{10,15}$/.test(p)).slice(0, 3000);
    if (!phones.length) return reply({ error: 'Choose a parent first.' }, 400);
    if (body.do === 'forget') {
      for (let from = 0; from < phones.length; from += 100) {
        const { error } = await db.from('phone_contact_saves').delete().eq('owner_id', me.id).in('phone', phones.slice(from, from + 100));
        if (error) throw new Error(error.message);
      }
      return reply({ ok: true });
    }
    // Only numbers this person may see are ever kept or marked.
    const book = await loadPhoneContacts(db, me, { classId: body.class_id, schoolId: body.school_id });
    if (body.do === 'group') {
      const room = book.place;
      if (!room || me.role === 'school') return reply({ error: 'That class is not one of yours.' }, 403);
      const known = new Set([...room.inGroup, ...book.contacts.map((c) => c.phone)]);
      await sayInGroup(db, me, room, phones.filter((p) => known.has(p)), body.in !== false);
      return reply({ ok: true });
    }
    if (body.do === 'saved') return reply({ saved: await rememberSaved(db, me, book, phones) });
    if (body.do === 'whatsapp') {
      const phone = phones[0];
      if (!book.contacts.some((c) => c.phone === phone)) return reply({ error: 'That parent is not in your classes.' }, 403);
      const { error } = body.on === false
        ? await db.from('numbers_not_on_whatsapp').upsert({ phone, said_by: me.id, said_at: new Date().toISOString() })
        : await db.from('numbers_not_on_whatsapp').delete().eq('phone', phone);
      if (error) throw new Error(error.message);
      return reply({ ok: true });
    }
    return reply({ error: 'Nothing to do.' }, 400);
  } catch (error) {
    console.error('[phone-contacts] save', error);
    return reply({ error: 'It was not saved. Please try again.' }, 500);
  }
}
