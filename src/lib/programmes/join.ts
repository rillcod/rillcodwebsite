import { defaultRosterBillingPayload } from '@/lib/rosters/billing-sync';

const one = (value: any) => (Array.isArray(value) ? value[0] : value) ?? null;
const LEFT = ['withdrawn', 'removed', 'ended', 'completed'];

type Home = { type: string | null; status: string | null; register: string | null; ends: string | null } | null;

/**
 * Does the learner keep the class they have, with the new one beside it?
 *   School class kept        — always, when what they join is a programme or an online class.
 *   Online class kept        — when they join a special programme.
 *   A programme still running — kept when they join another programme.
 * Anything else becomes the new home: they had none, had left it, or it is over.
 */
export function joinsBeside(home: Home, target: string | null, today: string): boolean {
  if (!home || !['special', 'online'].includes(target ?? '')) return false;
  if (home.status !== 'active' || LEFT.includes(home.register ?? '')) return false;
  const kind = home.type ?? 'school';
  if (kind === 'special') return target === 'special' && !(home.ends && home.ends < today);
  if (kind === 'online') return target === 'special';
  return true;
}

/** Reads the learner's class now and answers joinsBeside for the class they are joining. */
export async function keepsHome(db: any, learnerId: string, classId: string): Promise<boolean> {
  const kinds = 'id, status, academic_offerings(enrollment_type), academic_offering_periods(ends_on)';
  const { data: learner, error } = await db.from('portal_users').select('class_id, is_active').eq('id', learnerId).maybeSingle();
  if (error) throw new Error(`reading the learner's class: ${error.message}`);
  if (!learner?.class_id || learner.class_id === classId || learner.is_active === false) return false;
  const [home, target, register] = await Promise.all([
    db.from('classes').select(kinds).eq('id', learner.class_id).maybeSingle(),
    db.from('classes').select(kinds).eq('id', classId).maybeSingle(),
    db.from('class_term_rosters').select('status').eq('student_id', learnerId).eq('class_id', learner.class_id).order('updated_at', { ascending: false }).limit(1),
  ]);
  const failed = home.error ?? target.error ?? register.error;
  if (failed) throw new Error(`reading the learner's class: ${failed.message}`);
  if (!home.data || !target.data) return false;
  return joinsBeside({
    type: one(home.data.academic_offerings)?.enrollment_type ?? null, status: home.data.status,
    register: register.data?.[0]?.status ?? null, ends: one(home.data.academic_offering_periods)?.ends_on ?? null,
  }, one(target.data.academic_offerings)?.enrollment_type ?? null, new Date().toISOString().slice(0, 10));
}

/** Puts a learner on a programme's register. Their school, class, grade and login stay as they are. Safe to run twice. */
export async function joinBeside(db: any, learnerId: string, classId: string, actorId: string | null): Promise<void> {
  const must = ({ data, error }: { data: any; error: any }, doing: string) => { if (error) throw new Error(`${doing}: ${error.message}`); return data; };
  const room = must(await db.from('classes').select('id, name, term_id, school_id, program_id').eq('id', classId).single(), 'reading the class');
  let find = db.from('class_term_rosters').select('id, status').eq('class_id', classId).eq('student_id', learnerId);
  find = room.term_id ? find.eq('term_id', room.term_id) : find.is('term_id', null);
  const line = must(await find.maybeSingle(), 'reading the register');
  if (line?.status !== 'active') {
    const now = new Date().toISOString();
    const row = {
      class_id: classId, student_id: learnerId, term_id: room.term_id ?? null, school_id: room.school_id ?? null, program_id: room.program_id ?? null,
      status: 'active', ended_at: null, updated_by: actorId, ...(await defaultRosterBillingPayload(db, room)),
    };
    must(line
      ? await db.from('class_term_rosters').update({ ...row, reinstated_at: now }).eq('id', line.id)
      : await db.from('class_term_rosters').insert({ ...row, started_at: now, created_by: actorId }), 'adding the learner to the register');
  }
  if (room.program_id) {
    const enrolled = must(await db.from('enrollments').select('id, status').eq('user_id', learnerId).eq('program_id', room.program_id).eq('role', 'student').maybeSingle(), 'reading the programme');
    if (!enrolled) must(await db.from('enrollments').insert({ user_id: learnerId, program_id: room.program_id, role: 'student', status: 'active' }), 'joining the programme');
    else if (enrolled.status !== 'active') must(await db.from('enrollments').update({ status: 'active', updated_at: new Date().toISOString() }).eq('id', enrolled.id), 'joining the programme');
  }
  const { data: count } = await db.rpc('active_class_student_count', { p_class_id: classId });
  await db.from('classes').update({ current_students: Number(count ?? 0) }).eq('id', classId);
  if (line?.status !== 'active') {
    await db.from('audit_logs').insert({ user_id: actorId, action: 'student_joined_programme', table_name: 'class_term_rosters', record_id: learnerId, new_values: { class_id: classId, class_name: room.name, kept_home_class: true } });
  }
}
