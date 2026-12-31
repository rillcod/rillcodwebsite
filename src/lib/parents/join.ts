import 'server-only';
import { isParentCaptured } from '@/lib/parent-claim/captured';
import { isDeliverableExternalEmail, normalizeWhatsAppPhone } from '@/lib/finance/smart-communication';
import { deliverNotificationsOnce } from '@/lib/notifications/deliver-once';
import { phoneKey, rankLearners } from '@/lib/students/learner-match';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';
import { groupLinkFrom } from '@/lib/whatsapp/group-link';
import { classParentsHref } from './class-parents';
import { sayInGroup, type Place } from './load-phone-contacts';
import { numberLooksRight } from './phone-contacts';
import { saveParentNumber } from './save-number';

/** Parents open rillcod.com/join/REG, say who their child is and join the group. Staff say yes before a number goes on a record. */
const fine = <T,>(result: { data: T; error: any }): T => { if (result.error) throw new Error(result.error.message); return result.data; };
export const cleanJoinCode = (raw: unknown) => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);

export async function joinLinkFor(db: any, actorId: string, place: Place): Promise<string> {
  if (place.join) return place.join;
  const start = cleanJoinCode(place.code), column = place.kind === 'class' ? 'class_id' : 'school_id';
  for (let n = 1; n < 20; n += 1) {
    const code = n === 1 ? start : `${start}-${n}`;
    const { error } = await db.from('join_links').insert({ code, [column]: place.id, created_by: actorId });
    if (!error) return code;
    if (error.code !== '23505') throw new Error(error.message);
    // Somebody else made it at the same moment, or the code belongs to another place.
    const mine = fine(await db.from('join_links').select('code').eq(column, place.id).maybeSingle()) as { code: string } | null;
    if (mine) return mine.code;
  }
  throw new Error('No free code');
}

export type JoinPage = { code: string; classId: string | null; schoolId: string | null; className: string | null; schoolName: string | null; group: string | null; teacherId: string | null };

export async function openJoin(db: any, raw: string): Promise<JoinPage | null> {
  const link = fine(await db.from('join_links').select('code, class_id, school_id, classes!join_links_class_id_fkey(name, school_id, status, teacher_id, schools(name)), schools(name)').eq('code', cleanJoinCode(raw)).maybeSingle()) as any;
  if (!link || (link.class_id && link.classes?.status !== 'active')) return null;
  const schoolId = link.school_id ?? link.classes?.school_id ?? null;
  const groups = async (forClass: boolean) => {
    if (forClass ? !link.class_id : !schoolId) return null;
    let q = db.from('whatsapp_groups').select('link').eq('status', 'active');
    q = forClass ? q.eq('class_id', link.class_id) : q.eq('school_id', schoolId).is('class_id', null).eq('group_type', 'parents');
    return groupLinkFrom((fine(await q.order('created_at').limit(1)) as any[])[0]?.link);
  };
  return {
    code: link.code, classId: link.class_id, schoolId, className: link.classes?.name ?? null, schoolName: link.schools?.name ?? link.classes?.schools?.name ?? null,
    group: (await groups(true)) ?? (await groups(false)), teacherId: link.classes?.teacher_id ?? null,
  };
}

export async function answerJoin(db: any, page: JoinPage, said: { child: string; parent: string; phone: string; email?: string }): Promise<{ error: string } | { id: string; found: boolean; group: string | null }> {
  const child = said.child.replace(/\s+/g, ' ').trim().slice(0, 80), parent = said.parent.replace(/\s+/g, ' ').trim().slice(0, 80), phone = normalizeWhatsAppPhone(said.phone), email = (said.email ?? '').trim().toLowerCase().slice(0, 160);
  if (child.split(' ').length < 2) return { error: 'Please type the child’s first name and surname.' };
  if (parent.length < 2) return { error: 'Please type your own name.' };
  if (!numberLooksRight(phone)) return { error: 'Please check your WhatsApp number. It has 11 digits, like 0803 123 4567.' };

  if (email && !isDeliverableExternalEmail(email)) return { error: 'Please check your email. It should look like ada@gmail.com. You can also leave it empty.' };

  let people = db.from('portal_users').select('id, full_name, class_id, students!students_user_id_fkey(parent_phone)').eq('role', 'student').eq('is_active', true).neq('is_deleted', true);
  people = page.classId ? people.eq('class_id', page.classId) : people.eq('school_id', page.schoolId);
  const pool = (fine(await allRows<any>(people.order('id'))) as any[]).map((p) => ({ id: p.id as string, full_name: p.full_name as string, class_id: p.class_id as string | null, parent_phone: (Array.isArray(p.students) ? p.students[0] : p.students)?.parent_phone ?? null }));
  const good = rankLearners(child, pool, { phone }).filter((m) => m.level !== 'maybe');
  const learner = good.length === 1 ? good[0].learner : null;
  // The number we already hold for that child needs no second yes.
  const known = !!learner && phoneKey(learner.parent_phone) === phoneKey(phone);

  const before = fine(await db.from('join_answers').select('id, status, email').eq('code', page.code).eq('phone', phone).ilike('child_name', child.replace(/([\\%_])/g, '\\$1')).neq('status', 'no').limit(1)) as any[];
  let id = before[0]?.id as string | undefined;
  if (!id) {
    id = (fine(await db.from('join_answers').insert({ code: page.code, child_name: child, parent_name: parent, phone, email: email || null, learner_id: learner?.id ?? null, status: known ? 'yes' : 'waiting', decided_at: known ? new Date().toISOString() : null }).select('id').single()) as any).id as string;
    if (!known) await tellTeacher(db, page, learner?.class_id ?? page.classId).catch((cause) => console.error('[join] teacher not told', cause));
  }
  else if (email && !before[0].email) fine(await db.from('join_answers').update({ email }).eq('id', id));
  // Staff said yes to this parent before, or we held the number already, so the email is theirs too. One already there is never replaced.
  if (email && learner && (known || before[0]?.status === 'yes')) await keepEmail(db, learner.id, email);
  return { id, found: !!learner, group: learner ? page.group : null };
}

async function keepEmail(db: any, learnerId: string, email: string) {
  const row = fine(await db.from('students').select('id, parent_email').eq('user_id', learnerId).maybeSingle()) as any;
  if (row && !row.parent_email?.trim() && !(await isParentCaptured(db, learnerId))) fine(await db.from('students').update({ parent_email: email }).eq('id', row.id));
}

async function tellTeacher(db: any, page: JoinPage, classId: string | null) {
  // The child's own teacher. When the name was not found, every teacher of the school is told once a day.
  let rooms = db.from('classes').select('id, teacher_id').eq('status', 'active').not('teacher_id', 'is', null);
  rooms = classId ? rooms.eq('id', classId) : rooms.eq('school_id', page.schoolId);
  const tell = new Map<string, string>((fine(await rooms.order('id')) as any[]).map((r) => [r.teacher_id, r.id]));
  if (!tell.size) return;
  const { count } = await db.from('join_answers').select('id', { count: 'exact', head: true }).eq('code', page.code).eq('status', 'waiting');
  await deliverNotificationsOnce(db, [...tell].map(([teacherId, roomId]) => ({
    user_id: teacherId, title: 'A parent gave their number', type: 'info', is_read: false, action_url: classParentsHref(roomId),
    message: `${count === 1 ? 'One parent' : `${count} parents`} used the join link of ${page.className ?? page.schoolName}. Please say if they are the right parents.`,
  })), { sourceType: 'join_answers', sourceId: page.code, version: schoolCalendarDate(new Date()) }, { replaceUnread: true });
}

/** They tapped "Join the group". If staff already said yes, the system knows they are in. */
export async function tappedJoin(db: any, page: JoinPage, id: string) {
  const row = fine(await db.from('join_answers').update({ tapped_at: new Date().toISOString() }).eq('id', id).eq('code', page.code).select('phone, status').maybeSingle()) as any;
  if (row?.status === 'yes') await markIn(db, page, null, [row.phone]);
}

async function markIn(db: any, page: Pick<JoinPage, 'classId' | 'schoolId'>, actorId: string | null, phones: string[]) {
  const own = page.classId ? fine(await db.from('whatsapp_groups').select('id').eq('status', 'active').eq('class_id', page.classId).limit(1)) as any[] : [];
  const place = own.length ? { id: page.classId!, kind: 'class' as const } : page.schoolId ? { id: page.schoolId, kind: 'school' as const } : null;
  if (place && phones.length) await sayInGroup(db, { id: actorId as string, role: 'system', school_id: null }, place, phones, true);
}

export async function decideAnswers(db: any, actorId: string, place: Place, learners: Array<{ id: string; name: string }>, yes: unknown, no: unknown): Promise<{ saved: number; not: string[] }> {
  if (!place.join) return { saved: 0, not: [] };
  const here = new Map(learners.map((l) => [l.id, l.name])), at = new Date().toISOString();
  const refuse = (Array.isArray(no) ? no : []).filter((id) => typeof id === 'string').slice(0, 200);
  if (refuse.length) fine(await db.from('join_answers').update({ status: 'no', decided_by: actorId, decided_at: at }).eq('code', place.join).in('id', refuse));
  const page = await openJoin(db, place.join);
  let saved = 0; const not: string[] = [];
  for (const one of (Array.isArray(yes) ? yes : []).slice(0, 200)) {
    const learnerId = String(one?.learner_id ?? '');
    if (!here.has(learnerId)) continue;
    const answer = fine(await db.from('join_answers').select('id, phone, parent_name, email, tapped_at').eq('id', String(one.id)).eq('code', place.join).eq('status', 'waiting').maybeSingle()) as any;
    if (!answer) continue;
    // A parent who confirmed their own details changes them on their own page.
    const number = await saveParentNumber(db, { learnerId, phone: answer.phone, actorId, source: 'join_link' });
    if (!number.ok) { not.push(here.get(learnerId)!); continue; }
    const row = fine(await db.from('students').select('id, parent_name, parent_email').eq('user_id', learnerId).maybeSingle()) as any;
    if (!row) { not.push(here.get(learnerId)!); continue; }
    const gaps = { ...(row.parent_name?.trim() ? {} : { parent_name: answer.parent_name }), ...(answer.email && !row.parent_email?.trim() ? { parent_email: answer.email } : {}) };
    if (Object.keys(gaps).length) fine(await db.from('students').update(gaps).eq('id', row.id));
    fine(await db.from('join_answers').update({ status: 'yes', learner_id: learnerId, decided_by: actorId, decided_at: at }).eq('id', answer.id));
    if (answer.tapped_at && page) await markIn(db, page, actorId, [answer.phone]);
    saved += 1;
  }
  return { saved, not };
}
