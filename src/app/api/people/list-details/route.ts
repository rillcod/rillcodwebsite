import { NextRequest, NextResponse } from 'next/server';
import { getStaffContext } from '@/lib/cards/rbac';
import { getIsolatedTeacherContactIds } from '@/lib/crm/scope';
import { isTeacherIsolationOn } from '@/lib/server/teacher-scope';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const text = (value: unknown) => String(value ?? '').trim() || null;

/**
 * The details a printed list may need, for learners a screen already shows. Every screen asks here, so
 * a parent's phone number is offered wherever a list is made. Only learners the reader may see are answered.
 */
export async function POST(request: NextRequest) {
  const caller = await getStaffContext();
  if (!caller) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  let ids: string[] = [...new Set((Array.isArray(body?.ids) ? body.ids : []).filter((id: unknown) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)))].slice(0, 300) as string[];
  const db = createAdminClient();
  if (caller.role === 'teacher' && await isTeacherIsolationOn(db)) {
    const own = await getIsolatedTeacherContactIds(db, caller.id);
    ids = ids.filter((id) => own.has(id));
  }
  if (!ids.length || (caller.role !== 'admin' && !caller.school_ids.length)) return NextResponse.json({ people: [] });

  let accounts = db.from('portal_users').select('id, email, grade, gender, date_of_birth, school_name, metadata, classes!portal_users_class_id_fkey(name, programs(name))').eq('role', 'student').in('id', ids);
  if (caller.role !== 'admin') accounts = accounts.in('school_id', caller.school_ids);
  const { data, error } = await accounts;
  if (error) return NextResponse.json({ error: 'The details could not be loaded.' }, { status: 500 });
  const seen = (data ?? []).map((row) => row.id);
  const { data: records, error: recordError } = seen.length
    ? await db.from('students').select('user_id, parent_name, parent_phone, parent_email, gender, date_of_birth').in('user_id', seen)
    : { data: [], error: null };
  if (recordError) return NextResponse.json({ error: 'The parent details could not be loaded.' }, { status: 500 });
  const byAccount = new Map((records ?? []).map((row) => [row.user_id, row]));
  return NextResponse.json({
    people: (data ?? []).map((row) => {
      const record = byAccount.get(row.id);
      const extra = (row.metadata ?? {}) as Record<string, unknown>;
      const room = row.classes as unknown as { name?: string | null; programs?: { name?: string | null } | null } | null;
      return {
        id: row.id, email: text(row.email), grade: text(row.grade), school_name: text(row.school_name), class_name: text(room?.name), programme: text(room?.programs?.name),
        gender: text(row.gender ?? record?.gender), date_of_birth: text(row.date_of_birth ?? record?.date_of_birth),
        parent_name: text(record?.parent_name || extra.parent_name), parent_phone: text(record?.parent_phone || extra.parent_phone), parent_email: text(record?.parent_email),
      };
    }),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
