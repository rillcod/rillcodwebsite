import { loadStandings } from '@/lib/academic/standing';
import { queuePrepareTeaching } from '@/lib/academic/prepare-teaching';
import { getSessionBoundary } from '@/lib/academic/session-scope';
import { logAudit } from '@/lib/audit/log';
import { canonicalGrade, composeClassName } from '@/lib/classes/naming';
import { settle, type Fill, type SettleChild, type Split } from '@/lib/classes/settle';
import { reinstateStudentToClass } from '@/lib/students/reinstate-to-class';
import { allRows } from '@/lib/supabase/fetch-all-rows';

async function read(query: any, what: string): Promise<any[]> {
  const { data, error } = await allRows<any>(query);
  // Half a list would move the wrong children, so nothing is moved at all.
  if (error) throw new Error(`${what}: ${error.message}`);
  return data ?? [];
}

export async function loadSettling(db: any) {
  const [rooms, learners, register] = await Promise.all([
    read(db.from('classes').select('*, academic_offerings(enrollment_type)').eq('status', 'active').order('id'), 'classes'),
    read(db.from('portal_users').select('id, class_id, grade, is_active, created_at, enrollment_type, metadata').eq('role', 'student').eq('is_active', true).not('is_deleted', 'is', true).not('class_id', 'is', null).order('id'), 'learners'),
    read(db.from('class_term_rosters').select('id, class_id, student_id, status, started_at, ended_at').order('id'), 'register'),
  ]);
  const from = getSessionBoundary().sessionStartMs;
  const standings = await loadStandings(db, learners);
  const lines = new Map<string, any[]>();
  for (const line of register) lines.set(line.student_id, [...(lines.get(line.student_id) ?? []), line]);
  const children: SettleChild[] = [];
  for (const one of learners) {
    const grade = canonicalGrade(one.grade);
    if (!grade || standings.get(one.id) !== 'confirmed_current') continue;
    const mine = lines.get(one.id) ?? [];
    children.push({
      id: one.id, class_id: one.class_id, grade,
      carried: mine.some((line) => line.class_id === one.class_id && Date.parse(line.started_at ?? '') < from),
      not_in: new Set(mine.filter((line) => line.status === 'withdrawn' && Date.parse(line.ended_at ?? '') >= from).map((line) => line.class_id)),
    });
  }
  const school = rooms.filter((room) => ['school', undefined, null].includes([room.academic_offerings].flat()[0]?.enrollment_type));
  return { rooms, ...settle(school, children) };
}

type Moved = { moved: string[]; failed: string[] };

/** Moves children to a class of the same teacher. This term's unpublished results go with them. */
async function moveTo(db: any, ids: readonly string[], to: any, grade: string, actorId: string | null, froms: readonly any[]): Promise<Moved> {
  const out: Moved = { moved: [], failed: [] };
  if (to.max_students) {
    const { data: now, error } = await db.rpc('active_class_student_count', { p_class_id: to.id });
    if (error) throw new Error(error.message);
    const need = Number(now ?? 0) + ids.length;
    // The teacher already teaches these children, so an old limit does not keep them in the wrong class.
    if (need > to.max_students) await db.from('classes').update({ max_students: need }).eq('id', to.id);
  }
  for (let i = 0; i < ids.length; i += 4) {
    const done = await Promise.all(ids.slice(i, i + 4).map(async (studentId) => ({ studentId, ...(await reinstateStudentToClass(db, { studentId, classId: to.id, grade, actor: { id: actorId, role: 'admin' } }).catch((cause: Error) => ({ ok: false as const, error: cause.message }))) })));
    for (const one of done) {
      if (one.ok) out.moved.push(one.studentId);
      else { out.failed.push(one.studentId); console.error('[settle]', one.studentId, 'error' in one ? one.error : ''); }
    }
  }
  if (out.moved.length && to.term_id) {
    for (const from of froms) {
      const drafts = () => db.from('student_progress_reports').update({ class_id: to.id, academic_offering_id: to.academic_offering_id, offering_period_id: to.offering_period_id })
        .in('student_id', out.moved).eq('term_id', to.term_id).eq('is_published', false);
      const { error } = await drafts().eq('class_id', from.id);
      if (error) { console.error('[settle] results', error.message); continue; }
      await db.from('student_progress_reports').update({ section_class: to.name }).in('student_id', out.moved).eq('term_id', to.term_id).eq('is_published', false).eq('section_class', from.name);
    }
  }
  return out;
}

export async function applyFill(db: any, fill: Fill, rooms: readonly any[], actorId: string | null): Promise<Moved> {
  const to = rooms.find((room) => room.id === fill.to), from = rooms.find((room) => room.id === fill.from);
  const done = await moveTo(db, fill.ids, to, fill.grade, actorId, [from]);
  await logAudit(db, { actorId, action: 'class_filled_by_grade', resourceType: 'class', resourceId: fill.to, newValues: { from: fill.from, grade: fill.grade, learners: done.moved } });
  return done;
}

/** Makes the class for one grade, with the same teacher, programme and course, then moves the children in. */
export async function applySplit(db: any, split: Split, rooms: readonly any[], actorId: string | null): Promise<Moved & { id: string; name: string }> {
  const froms = split.from.map((id) => rooms.find((room) => room.id === id));
  const model = froms[0];
  const [{ data: school }, { data: programme }] = await Promise.all([
    db.from('schools').select('name').eq('id', split.school_id).maybeSingle(),
    db.from('programs').select('name').eq('id', split.program_id).maybeSingle(),
  ]);
  const { name, band, tier } = composeClassName({ schoolName: school?.name, programme: programme?.name, grade: split.grade, granularity: 'single' });
  if (!name || !band) throw new Error('The new class could not be named.');
  const { data: made, error } = await db.from('classes').insert({
    name, school_id: split.school_id, teacher_id: split.teacher_id, program_id: split.program_id, current_course_id: model.current_course_id, term_id: model.term_id,
    start_date: model.start_date, end_date: model.end_date, status: 'active', current_students: 0, tier: tier ?? model.tier, band_lvl: band.lvl, band_low: band.low, band_high: band.high, qa_grade_band: band.label,
  }).select('id').single();
  if (error) throw new Error(error.message);
  const { error: pathError } = await db.rpc('ensure_class_academic_pathway', { p_class_id: made.id, p_enrollment_type: 'school', p_preferred_offering_id: null, p_actor_id: actorId });
  if (pathError) { await db.from('classes').delete().eq('id', made.id); throw new Error(pathError.message); }
  const { data: room, error: readError } = await db.from('classes').select('*').eq('id', made.id).single();
  if (readError) throw new Error(readError.message);
  const done = await moveTo(db, split.ids, room, split.grade, actorId, froms);
  await logAudit(db, { actorId, action: 'class_split_by_grade', resourceType: 'class', resourceId: made.id, newValue: name, newValues: { from: split.from, grade: split.grade, learners: done.moved } });
  queuePrepareTeaching({ pathway: 'school', classId: made.id });
  return { ...done, id: made.id, name };
}
