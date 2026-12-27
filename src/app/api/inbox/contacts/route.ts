import { NextRequest, NextResponse } from 'next/server';
import { asPerson, callerSchools, childNames, inboxCaller, peopleFor } from '@/lib/inbox/people';
import { chatPhone, type InboxPerson } from '@/lib/inbox/types';
import { allRows } from '@/lib/supabase/fetch-all-rows';

const SHOWN = 50;
const STAFF = ['admin', 'teacher', 'school'];

// GET /api/inbox/contacts?q=&role=: who this person may write to. `total` is the true number, however many are shown.
// GET /api/inbox/contacts?staff=1: who can be asked to answer a chat.
export async function GET(req: NextRequest) {
  try {
    const signedIn = await inboxCaller();
    if (!signedIn) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
    const { db, caller } = signedIn;
    const params = new URL(req.url).searchParams;

    if (params.get('staff')) {
      if (caller.role !== 'admin' && caller.role !== 'school') return NextResponse.json({ data: [] });
      const { data: links } = caller.role === 'school'
        ? await db.from('teacher_schools').select('teacher_id').in('school_id', await callerSchools(db, caller)) : { data: null };
      const linked = new Set((links ?? []).map((row: any) => row.teacher_id));
      const { data, error } = await allRows<{ data: any; error: any }>(db.from('portal_users').select('id, full_name, role, school_id')
        .in('role', ['admin', 'teacher']).eq('is_active', true).neq('is_deleted', true).order('full_name'));
      if (error) throw error;
      return NextResponse.json({ data: (data ?? [])
        .filter((row: any) => caller.role === 'admin' || row.role === 'admin' || row.school_id === caller.school_id || linked.has(row.id))
        .map((row: any) => ({ id: row.id, name: row.full_name })) });
    }

    const words = (params.get('q') ?? '').trim().toLowerCase().slice(0, 100).split(/\s+/).filter(Boolean);
    const role = params.get('role') ?? 'all';
    const people = await peopleFor(db, caller);
    const parentIds = people.filter((person) => person.role === 'parent').map((person) => person.id);
    const children = await childNames(db, parentIds);
    let list: InboxPerson[] = people.map((person) => asPerson(person, caller, children.get(person.id)));

    if (STAFF.includes(caller.role)) {
      let query = db.from('whatsapp_conversations').select('id, phone_number, contact_name').is('portal_user_id', null).order('last_message_at', { ascending: false });
      if (caller.role !== 'admin') query = query.eq('assigned_staff_id', caller.id);
      const { data, error } = await allRows<{ data: any; error: any }>(query);
      if (error) throw error;
      list = [...list, ...(data ?? []).map((row: any) => ({ id: row.id, chat_id: row.id, name: row.contact_name || `+${row.phone_number}`, role: 'external', about: 'Not on the app yet', phone: row.phone_number }))];
    }
    const counts = list.reduce<Record<string, number>>((all, person) => ({ ...all, [person.role]: (all[person.role] ?? 0) + 1 }), {});
    const digits = chatPhone(words.join(''))?.slice(-10);
    const names = new Map([...children].map(([id, kids]) => [id, kids.join(' ')]));
    const found = list.filter((person) => (role === 'all' || person.role === role) && (!words.length
      || (digits && String(person.phone ?? '').replace(/\D/g, '').endsWith(digits))
      || words.every((word) => `${person.name} ${person.about} ${person.email ?? ''} ${names.get(person.id) ?? ''}`.toLowerCase().includes(word))));
    return NextResponse.json({ data: found.slice(0, SHOWN), total: found.length, counts });
  } catch (cause) {
    console.error('[inbox/contacts]', cause);
    return NextResponse.json({ error: 'The list of people could not be loaded. Please try again.' }, { status: 500 });
  }
}
