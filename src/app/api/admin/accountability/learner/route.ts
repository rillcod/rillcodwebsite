import { NextResponse } from 'next/server';
import { tellStory } from '@/lib/accountability/learner-story';
import { roleHasCapability } from '@/lib/auth/capabilities';
import { loadContacts } from '@/lib/finance/reach';
import { createAdminClient } from '@/lib/supabase/admin';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const must = <T,>(read: { data: T; error: any }): NonNullable<T> => { if (read.error) throw new Error(read.error.message); return read.data as NonNullable<T>; };

/** Everything saved about one learner, for tracing a number on the Monitoring page to what really happened. */
export async function GET(req: Request) {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return reply({ error: 'Please sign in again.' }, 401);
  const db = createAdminClient() as any;
  const { data: caller } = await db.from('portal_users').select('role').eq('id', user.id).maybeSingle();
  if (!roleHasCapability(caller?.role, 'view_accountability')) return reply({ error: 'Only the office can open this.' }, 403);
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return reply({ error: 'No learner was chosen.' }, 400);
  try {
    const person = (await db.from('portal_users').select('id, grade, school_name, class_id, created_at, last_login').eq('id', id).eq('role', 'student').maybeSingle().then(must)) as any;
    if (!person) return reply({ error: 'This learner is no longer on the system.' }, 404);
    const [home, terms, reports, register, marks, contacts] = await Promise.all([
      person.class_id ? db.from('classes').select('id, name, teacher_id').eq('id', person.class_id).maybeSingle().then((r: any) => { if (r.error) throw new Error(r.error.message); return r.data; }) : null,
      db.from('academic_terms').select('id, term_label, academic_year, is_current, start_date').then(must),
      db.from('student_progress_reports').select('term_id, report_term, report_period, course_name, overall_score, is_published, teacher_id, instructor_name, created_at, published_at').eq('student_id', id).then(must),
      db.from('class_term_rosters').select('term_id, class_name, status, started_at, ended_at, reinstated_at, notes, updated_by, classes!class_term_rosters_class_id_fkey(name)').eq('student_id', id).then(must),
      allRows<any>(db.from('attendance').select('id, status, term_id, class_sessions(session_date)').eq('user_id', id)).then(must),
      loadContacts(db, [id]),
    ]) as any[];
    const staff = [...new Set([home?.teacher_id, ...reports.map((r: any) => r.teacher_id), ...register.map((r: any) => r.updated_by)].filter(Boolean))] as string[];
    const names = must(await fetchRowsByIds<any>(staff, (some) => db.from('portal_users').select('id, full_name').in('id', some)));
    // The same number may be written as 0803, 234803 or +234803.
    const reach = [...new Set((contacts.get(id) ?? []).flatMap((c: any) => [c.email?.toLowerCase(), ...(c.phone ? [c.phone, `+${c.phone}`, `0${String(c.phone).slice(-10)}`] : [])]).filter(Boolean))] as string[];
    const messages = reach.length ? await allRows<any>(db.from('communication_delivery_log').select('id, channel, recipient, provider, status, automated, kind:template_key, source_type, error, subject:metadata->>subject, sent_at, delivered_at, read_at, failed_at, created_at').in('recipient', reach).order('id')).then(must) as any[] : [];
    const one = (v: any) => [v].flat()[0] ?? null;
    return reply({ story: tellStory({
      person, home, reports, parents: contacts.get(id) ?? [], messages: messages.map((m: any) => ({ ...m, kind: m.kind ?? m.source_type })),
      terms: terms.map((t: any) => ({ id: t.id, label: [t.term_label, t.academic_year].filter(Boolean).join(' '), current: !!t.is_current, start: t.start_date })),
      register: register.map((r: any) => ({ ...r, class_name: r.class_name || one(r.classes)?.name || null })),
      marks: marks.map((m: any) => ({ status: m.status, term_id: m.term_id, date: one(m.class_sessions)?.session_date ?? null })),
      names: new Map(names.map((n: any) => [n.id, n.full_name])),
    }) });
  } catch (cause) {
    console.error('[accountability/learner]', cause);
    return reply({ error: 'This learner could not be read. Please try again.' }, 500);
  }
}
