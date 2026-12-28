import { materialiseTimetableSessions } from '@/lib/timetable/materialise-sessions';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';
import { hhmm, sayMeetings, shortClass, WEEK, type Meeting } from '@/lib/timetable/class-times';

const TITLE = 'Lesson times';
const must = <T,>({ data, error }: { data: T; error: { message: string } | null }): T => { if (error) throw new Error(error.message); return data; };

/** The one list a school's lesson times sit in. It is made the first time and kept from term to term. */
async function schoolList(db: any, schoolId: string | null, actorId: string): Promise<string> {
  const find = db.from('timetables').select('id').eq('title', TITLE).eq('is_active', true);
  const [found] = must<any[]>(await (schoolId ? find.eq('school_id', schoolId) : find.is('school_id', null)).order('created_at').limit(1)) ?? [];
  if (found) return found.id;
  return must<any>(await db.from('timetables').insert({ title: TITLE, school_id: schoolId, is_active: true, created_by: actorId }).select('id').single()).id;
}

/** Saves when a class meets and brings everything that follows from it up to date. */
export async function saveClassTimes(db: any, klass: { id: string; name: string; school_id: string | null }, meetings: Meeting[], actorId: string): Promise<void> {
  const before = must<any[]>(await db.from('timetable_slots').select('id, day_of_week, start_time, end_time, room').eq('class_id', klass.id)) ?? [];
  const key = (day: string, start: string) => `${day}|${start}`;
  const wanted = new Map(meetings.map((m) => [key(m.day, m.start), { ...m, room: m.room?.trim() || null }]));
  const stale: typeof before = [];
  const gone: string[] = [];
  for (const slot of before) {
    const id = key(slot.day_of_week, hhmm(slot.start_time));
    const now = wanted.get(id);
    const same = now && now.end === hhmm(slot.end_time) && now.room === (slot.room ?? null);
    if (!same) stale.push(slot);
    if (!now) { gone.push(slot.id); continue; }
    wanted.delete(id);
    if (!same) must(await db.from('timetable_slots').update({ end_time: now.end, room: now.room }).eq('id', slot.id));
  }
  // New times go in before old ones come out, so a failure never leaves a class with none.
  if (wanted.size) {
    const listId = await schoolList(db, klass.school_id, actorId);
    must(await db.from('timetable_slots').insert([...wanted.values()].map((m) => ({
      timetable_id: listId, class_id: klass.id, subject: shortClass(klass.name), day_of_week: m.day, start_time: m.start, end_time: m.end, room: m.room,
    }))));
  }
  if (gone.length) must(await db.from('timetable_slots').delete().in('id', gone));
  must(await db.from('classes').update({ schedule: sayMeetings(meetings) || null }).eq('id', klass.id));
  if (stale.length) await dropUnusedRegisters(db, klass.id, stale);
  const report = await materialiseTimetableSessions(db, { classId: klass.id });
  // The daily job tries again, so the saved times still stand.
  if (report.errors.length) console.error('[timetable] registers not ready:', report.errors.join('; '));
}

/** Registers the timetable made for a time that no longer stands. One that a person has marked or written in is kept. */
async function dropUnusedRegisters(db: any, classId: string, slots: Array<{ day_of_week: string; start_time: string }>) {
  const { data, error } = await db.from('class_sessions').select('id, session_date, start_time, attendance(count)')
    .eq('class_id', classId).eq('status', 'scheduled').is('topic', null).is('description', null).not('title', 'is', null).gte('session_date', schoolCalendarDate());
  if (error) { console.error('[timetable] old registers not read:', error.message); return; }
  const unused = (data ?? []).filter((row: any) => !Number(row.attendance?.[0]?.count)
    && slots.some((s) => hhmm(s.start_time) === hhmm(row.start_time) && s.day_of_week === WEEK[(new Date(`${row.session_date}T12:00:00Z`).getUTCDay() + 6) % 7]));
  if (!unused.length) return;
  const { error: dropError } = await db.from('class_sessions').delete().in('id', unused.map((row: any) => row.id));
  if (dropError) console.error('[timetable] old registers not removed:', dropError.message);
}
