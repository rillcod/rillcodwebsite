import { NextResponse } from 'next/server';
import { loadStandings } from '@/lib/academic/standing';
import { classStories, type RegisterRow } from '@/lib/accountability/class-story';
import { isOpenClass } from '@/lib/accountability/figures';
import { roleHasCapability } from '@/lib/auth/capabilities';
import { weeksByTerm } from '@/lib/server/scheme-overview';
import { createAdminClient } from '@/lib/supabase/admin';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const ID = /^[0-9a-f-]{36}$/i;
const must = (read: { data: any; error: any }): any[] => { if (read.error) throw new Error(read.error.message); return read.data ?? []; };

/** Classes term by term: who was on each list, what proves it, who put them there and who taught them. Every class, or ?school=, ?teacher= or ?class= */
export async function GET(req: Request) {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return reply({ error: 'Please sign in again.' }, 401);
  const db = createAdminClient() as any;
  const { data: caller } = await db.from('portal_users').select('role').eq('id', user.id).maybeSingle();
  if (!roleHasCapability(caller?.role, 'view_accountability')) return reply({ error: 'Only the office can open this.' }, 403);
  const ask = new URL(req.url).searchParams;
  const wanted = ([['school', 'school_id'], ['teacher', 'teacher_id'], ['class', 'id']] as const).filter(([name]) => ask.get(name));
  if (wanted.some(([name]) => !ID.test(ask.get(name)!))) return reply({ error: 'That school, teacher or class is not known.' }, 400);
  try {
    let query = db.from('classes').select('id, name, school_id, teacher_id, status, created_at, schools(name)').order('name').order('id');
    for (const [name, column] of wanted) query = query.eq(column, ask.get(name));
    const classes = must(await allRows<any>(query));
    if (!classes.length) return reply({ terms: [], classes: [] });
    const ids = classes.map((c) => c.id) as string[];
    const columns = 'id, student_id, class_id, class_name, school_id, term_id, status, started_at, ended_at, reinstated_at, created_by, updated_by';
    const [terms, onList, members, audit] = await Promise.all([
      db.from('academic_terms').select('id, term_label, academic_year, is_current, start_date, end_date').lte('start_date', new Date().toISOString().slice(0, 10)).order('start_date', { ascending: false }).then(must) as Promise<any[]>,
      fetchRowsByIds<any>(ids, (some) => allRows<any>(db.from('class_term_rosters').select(columns).in('class_id', some).order('id'))).then(must),
      fetchRowsByIds<any>(ids, (some) => allRows<any>(db.from('portal_users').select('id').eq('role', 'student').not('is_deleted', 'is', true).in('class_id', some).order('id'))).then(must),
      fetchRowsByIds<any>(ids, (some) => allRows<any>(db.from('audit_logs').select('id, action, record_id, resource_id, actor_id, created_at, old_values, new_values').in('action', ['class.teacher_changed', 'create_class']).in('resource_id', some).order('id'))).then(must),
    ]);
    const kids = [...new Set([...onList.map((r) => r.student_id), ...members.map((m) => m.id)])] as string[];
    const byKid = (table: string, select: string, column: string) => fetchRowsByIds<any>(kids, (some) => allRows<any>(db.from(table).select(select).in(column, some).order('id'))).then(must);
    const [people, register, reports, marks] = await Promise.all([
      fetchRowsByIds<any>(kids, (some) => db.from('portal_users').select('id, full_name, class_id, is_active, created_at, enrollment_type, metadata').eq('role', 'student').not('is_deleted', 'is', true).in('id', some)).then(must),
      byKid('class_term_rosters', columns, 'student_id'),
      byKid('student_progress_reports', 'id, student_id, class_id, term_id, teacher_id, is_published', 'student_id'),
      byKid('attendance', 'id, user_id, term_id, status', 'user_id'),
    ]);
    const hands = [...new Set([...classes.map((c) => c.teacher_id), ...register.flatMap((r) => [r.created_by, r.updated_by]), ...reports.map((r) => r.teacher_id), ...audit.flatMap((a) => [a.actor_id, a.old_values?.teacher_id, a.new_values?.teacher_id])].filter(Boolean))] as string[];
    const rooms = [...new Set(register.map((r) => r.class_id).filter(Boolean))] as string[];
    const [staff, roomNames, standings, weeks] = await Promise.all([
      fetchRowsByIds<any>(hands, (some) => db.from('portal_users').select('id, full_name, role').in('id', some)).then(must),
      fetchRowsByIds<any>(rooms, (some) => db.from('classes').select('id, name').in('id', some)).then(must),
      loadStandings(db, people),
      weeksByTerm(db, ids),
    ]);
    return reply({ terms: terms.map((t) => ({ id: t.id, term: t.term_label, year: t.academic_year, current: !!t.is_current })), classes: classStories({
      classes: classes.map((c) => ({ id: c.id, name: c.name, school_id: c.school_id, school: [c.schools].flat()[0]?.name ?? null, open: isOpenClass(c), teacher_id: c.teacher_id, created_at: c.created_at })),
      terms: terms.map((t) => ({ id: t.id, label: [t.term_label, t.academic_year].filter(Boolean).join(' '), current: !!t.is_current, start: t.start_date, end: t.end_date })),
      register: register as RegisterRow[],
      learners: new Map(people.map((p) => [p.id, { name: p.full_name || 'No name', class_id: p.class_id, standing: standings.get(p.id) ?? 'carryover_unconfirmed' }])),
      reports,
      marks: marks.map((m) => ({ student_id: m.user_id, term_id: m.term_id, came: ['present', 'late'].includes(m.status) })),
      staff: new Map(staff.map((s) => [s.id, { name: s.full_name || 'No name', role: s.role }])),
      classNames: new Map(roomNames.map((r) => [r.id, r.name])),
      audit: audit.map((a) => ({ action: a.action, class_id: a.resource_id, at: a.created_at, actor: a.actor_id, from: a.old_values?.teacher_id ?? null, to: a.new_values?.teacher_id ?? null })),
    }).map((c) => ({ ...c, terms: c.terms.map((t) => ({ ...t, weeks: weeks.get(`${c.id}:${t.id}`) })) })) });
  } catch (cause) {
    console.error('[accountability/classes]', cause);
    return reply({ error: 'These classes could not be read. Please try again.' }, 500);
  }
}
