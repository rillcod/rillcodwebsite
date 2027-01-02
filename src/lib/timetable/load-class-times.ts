import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { hhmm, inOrder, readNote, readRegisters, type ClassTimes } from '@/lib/timetable/class-times';

const one = (value: any) => (Array.isArray(value) ? value[0] : value) ?? null;
/** Registers older than this say little about when a class meets now. */
const LOOK_BACK_DAYS = 150;

/** Running classes with their lesson times. `guesses` also says what the system already knows about the others. */
export async function loadClassTimes(db: any, scope: { schoolId?: string | null; teacherId?: string | null; classIds?: string[] }, options: { guesses?: boolean } = {}): Promise<ClassTimes[]> {
  if (scope.classIds && !scope.classIds.length) return [];
  let query = db.from('classes')
    .select('id, name, schedule, school_id, teacher_id, start_date, end_date, schools(name), academic_terms(start_date, end_date), academic_offerings(enrollment_type, delivery_mode, starts_on, ends_on)')
    .in('status', ['active', 'scheduled']).order('id');
  if (scope.schoolId) query = query.eq('school_id', scope.schoolId);
  if (scope.teacherId) query = query.eq('teacher_id', scope.teacherId);
  if (scope.classIds) query = query.in('id', scope.classIds);
  const { data: classes, error } = await allRows<any>(query);
  if (error) throw new Error(error.message);

  const ids = (classes ?? []).map((c: any) => c.id as string);
  const teacherIds = [...new Set((classes ?? []).map((c: any) => c.teacher_id).filter(Boolean))] as string[];
  const [slots, teachers] = await Promise.all([
    fetchRowsByIds<any>(ids, (batch) => db.from('timetable_slots').select('id, class_id, day_of_week, start_time, end_time, room').in('class_id', batch)),
    fetchRowsByIds<any>(teacherIds, (batch) => db.from('portal_users').select('id, full_name').in('id', batch)),
  ]);
  const failed = slots.error ?? teachers.error;
  if (failed) throw new Error(failed.message);
  const teacherName = new Map(teachers.data.map((t: any) => [t.id, t.full_name]));
  const byClass = new Map<string, any[]>();
  for (const s of slots.data) byClass.set(s.class_id, [...(byClass.get(s.class_id) ?? []), s]);

  const met = new Map<string, any[]>();
  const without = options.guesses ? ids.filter((id: string) => !byClass.has(id)) : [];
  if (without.length) {
    const since = new Date(Date.now() - LOOK_BACK_DAYS * 86_400_000).toISOString().slice(0, 10);
    const { data, error: metError } = await fetchRowsByIds<any>(without, (batch) => allRows<any>(db.from('class_sessions').select('id, class_id, session_date, start_time, end_time').in('class_id', batch).gte('session_date', since).order('id')));
    if (metError) throw new Error(metError.message);
    for (const row of data) met.set(row.class_id, [...(met.get(row.class_id) ?? []), row]);
  }

  return (classes ?? []).map((c: any): ClassTimes => {
    const course = one(c.academic_offerings);
    const kind = !course || course.enrollment_type === 'school' ? 'school' : course.enrollment_type === 'online' || course.delivery_mode === 'virtual' ? 'online' : 'special';
    // Online and special classes run on their own dates, not on a school term.
    const term = kind === 'school' ? one(c.academic_terms) : { start_date: c.start_date ?? course.starts_on, end_date: c.end_date ?? course.ends_on };
    const meetings = (byClass.get(c.id) ?? []).map((s) => ({ day: s.day_of_week, start: hhmm(s.start_time), end: hhmm(s.end_time), room: s.room ?? null })).sort(inOrder);
    const seen = meetings.length ? [] : readRegisters(met.get(c.id) ?? []);
    const note = meetings.length || seen.length || !options.guesses ? [] : readNote(c.schedule);
    return {
      classId: c.id, kind, name: c.name, schoolId: c.school_id ?? null, school: one(c.schools)?.name ?? null,
      teacherId: c.teacher_id ?? null, teacher: teacherName.get(c.teacher_id) ?? null,
      termStart: term?.start_date?.slice(0, 10) ?? null, termEnd: term?.end_date?.slice(0, 10) ?? null,
      meetings, guess: seen.length ? { meetings: seen, from: 'registers' } : note.length ? { meetings: note, from: 'note' } : null,
    };
  }).sort((a: ClassTimes, b: ClassTimes) => (a.school ?? '').localeCompare(b.school ?? '') || a.name.localeCompare(b.name, undefined, { numeric: true }));
}
