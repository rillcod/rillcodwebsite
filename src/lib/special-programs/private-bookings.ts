import type { SupabaseClient } from '@supabase/supabase-js';
import { PLACE_HELD, RECENTLY_PAYING } from '@/lib/special-programs/places';
import { asMeetings, clashes, classOf, freeTimes, isFree, isPaid, privateOf, readBooking, sayLessons, withTravel, type Booking, type Busy, type Taught, type TeacherWeek } from '@/lib/special-programs/private-lessons';
import { lagosToday, PRICE_REASON, type Place } from '@/lib/special-programs/small-group';
import { askOffice } from '@/lib/programmes/own-learner';
import { saveClassTimes } from '@/lib/timetable/save-class-times';
import { hhmm, isOver, type Meeting } from '@/lib/timetable/class-times';
import { loadClassTimes } from '@/lib/timetable/load-class-times';
import type { SpecialProgramPage } from '@/lib/special-programs/types';

type Db = SupabaseClient<any>;
type Page = Pick<SpecialProgramPage, 'id' | 'title' | 'content'>;
export type BookedLearner = { id: string; child: string; parent: string; phone: string; email: string; status: string; place: Place; booking: Booking };

/** Every paid, or being paid, private booking of this page, and every free first lesson. `always` is read even when its payment took long. */
export async function bookingsOf(db: Db, page: Pick<Page, 'id'>, always?: string): Promise<BookedLearner[]> {
  const { data, error } = await db.from('prospective_students')
    .select('id, full_name, parent_name, parent_phone, parent_email, status, notes, updated_at, created_at')
    .ilike('notes', `%[SpecialPage: ${page.id}]%`).eq('is_deleted', false).in('status', [...PLACE_HELD, 'unpaid', 'enquiry'])
    .order('created_at').limit(1000);
  if (error) throw new Error(`Could not read the private lessons: ${error.message}`);
  return (data ?? []).flatMap((r) => {
    const booking = readBooking(r.notes);
    // An enquiry holds a time only when it is a free first lesson.
    if (!booking || (r.status === 'enquiry') !== isFree(booking) || (r.status === 'unpaid' && r.id !== always && !RECENTLY_PAYING(r.updated_at))) return [];
    return [{ id: r.id, child: r.full_name, parent: r.parent_name ?? '', phone: r.parent_phone ?? '', email: String(r.parent_email ?? '').toLowerCase(), status: r.status, place: (['uk', 'abroad'] as const).find((p) => String(r.notes).includes(`[${PRICE_REASON[p]}]`)) ?? 'nigeria', booking }];
  });
}

const sameChild = (a: { child: string; email: string }, b: { child: string; email: string }) =>
  a.email === b.email && a.child.trim().toLowerCase().replace(/\s+/g, ' ') === b.child.trim().toLowerCase().replace(/\s+/g, ' ');
export const ofChild = (all: BookedLearner[], who: { child: string; email: string }) => all.filter((b) => sameChild(b, who));

/**
 * When the page's teachers are taken: booked lessons that have not ended, and the classes on their timetable.
 * `own` are this child's bookings, whose times are theirs to keep.
 */
export async function teachersBusy(db: Db, page: Page, all: BookedLearner[], own: BookedLearner[] = []): Promise<Busy[]> {
  const lessons = privateOf(page);
  if (!lessons?.teachers.length) return [];
  const mine = new Set(own.map((b) => b.id));
  const today = lagosToday();
  const booked = all.filter((b) => !mine.has(b.id) && b.booking.until >= today)
    .flatMap((b) => asMeetings(b.booking.times, lessons.minutes).map((m) => ({ teacher: b.booking.teacher, day: m.day, start: m.start, end: m.end })));
  const { data: home, error: homeError } = await db.from('academic_offerings').select('school_id').eq('special_program_page_id', page.id).maybeSingle();
  if (homeError) throw new Error(`Could not read the online school: ${homeError.message}`);
  const { data: classes, error } = await db.from('classes').select('id, teacher_id, school_id, end_date')
    .in('teacher_id', lessons.teachers.map((t) => t.id)).in('status', ['active', 'scheduled']).limit(1000);
  if (error) throw new Error(`Could not read the teachers' classes: ${error.message}`);
  const open = new Map((classes ?? []).filter((c) => !mine.has(c.id) && (!c.end_date || c.end_date >= today)).map((c) => [c.id, { teacher: String(c.teacher_id), away: Boolean(home?.school_id && c.school_id && c.school_id !== home.school_id) }]));
  if (!open.size) return booked;
  const { data: slots, error: slotError } = await db.from('timetable_slots').select('class_id, day_of_week, start_time, end_time').in('class_id', [...open.keys()]).limit(1000);
  if (slotError) throw new Error(`Could not read the teachers' timetable: ${slotError.message}`);
  return [...booked, ...(slots ?? []).filter((s) => hhmm(s.start_time) && hhmm(s.end_time)).map((s) => {
    const { teacher, away } = open.get(s.class_id)!;
    const slot = { teacher, day: s.day_of_week, start: hhmm(s.start_time), end: hhmm(s.end_time) };
    return away ? withTravel(slot) : slot;
  })];
}

/** Every teacher on the platform with what is known of their week, for the office to choose from. */
export async function teacherWeeks(db: Db, page: Page, schoolId: string | null): Promise<TeacherWeek[]> {
  const [{ data: people, error }, every, all] = await Promise.all([
    db.from('portal_users').select('id, full_name').eq('role', 'teacher').eq('is_active', true).eq('is_deleted', false).order('full_name').limit(1000),
    loadClassTimes(db, {}, { guesses: true }),
    bookingsOf(db, page),
  ]);
  if (error) throw new Error(`Could not read the teachers: ${error.message}`);
  const today = lagosToday();
  const times = every.filter((c) => !isOver(c, today));
  const minutes = privateOf(page)?.minutes ?? 60;
  // A paid booking has a class of its own on the timetable already.
  const timed = new Set(times.filter((c) => c.meetings.length).map((c) => c.classId));
  return (people ?? []).map((p): TeacherWeek => {
    const own = times.filter((c) => c.teacherId === p.id);
    const taught = (c: (typeof own)[number], list: Meeting[]): Taught[] => list.filter((m) => m.start && m.end).map((m) => {
      const at = { day: m.day, start: m.start, end: m.end, what: [c.name, c.school].filter(Boolean).join(', ') };
      return c.schoolId && c.schoolId !== schoolId ? withTravel(at) : at;
    });
    return {
      id: p.id, name: p.full_name,
      sure: [
        ...own.flatMap((c) => taught(c, c.meetings)),
        ...all.filter((b) => b.booking.teacher === p.id && b.booking.until >= today && !timed.has(b.id)).flatMap((b) => asMeetings(b.booking.times, minutes).map((m) => ({ day: m.day, start: m.start, end: m.end, what: `Lesson with ${b.child}` }))),
      ],
      maybe: own.filter((c) => !c.meetings.length).flatMap((c) => taught(c, c.guess?.meetings ?? [])),
      unknown: own.filter((c) => !c.meetings.length && !taught(c, c.guess?.meetings ?? []).length).map((c) => c.name),
    };
  });
}

export type OpenHour = { teacherId: string; teacher: string; day: string; start: string; end: string; pageId: string; page: string };
/** Hours families can still book for private lessons, so a teacher's week shows them beside the classes. */
export async function openPrivateHours(db: Db): Promise<OpenHour[]> {
  const { data, error } = await db.from('special_program_pages').select('id, title, ends_on, content').eq('is_published', true).not('content->private', 'is', null).limit(100);
  if (error) throw new Error(`Could not read the private lesson hours: ${error.message}`);
  const today = lagosToday();
  const pages = (data ?? []).filter((p) => !p.ends_on || p.ends_on >= today) as Array<Page & { ends_on: string | null }>;
  return (await Promise.all(pages.map(async (page) => {
    const lessons = privateOf(page);
    if (!lessons) return [];
    return freeTimes(lessons, await teachersBusy(db, page, await bookingsOf(db, page))).flatMap((t) => asMeetings(t.times, lessons.minutes).map((m) => ({
      teacherId: t.teacher, teacher: lessons.teachers.find((x) => x.id === t.teacher)?.name ?? '', day: m.day, start: m.start, end: m.end, pageId: page.id, page: page.title,
    })));
  }))).flat();
}

/** A teacher chosen for private lessons teaches in the online school too, or their class could not be made when a family pays. */
export async function joinTeachers(db: Db, page: Pick<Page, 'id' | 'content'>, actorId: string): Promise<void> {
  const ids = (privateOf(page)?.teachers ?? []).map((t) => t.id);
  if (!ids.length) return;
  const { data: offering, error: offeringError } = await db.from('academic_offerings').select('school_id').eq('special_program_page_id', page.id).maybeSingle();
  if (offeringError) throw new Error(`Could not read the online school: ${offeringError.message}`);
  const schoolId = offering?.school_id;
  if (!schoolId) return;
  const { data, error } = await db.from('teacher_schools').select('teacher_id').eq('school_id', schoolId).in('teacher_id', ids);
  if (error) throw new Error(`Could not read the online teachers: ${error.message}`);
  const there = new Set((data ?? []).map((r) => r.teacher_id));
  const missing = ids.filter((id) => !there.has(id));
  if (!missing.length) return;
  const { error: joinError } = await db.from('teacher_schools').insert(missing.map((teacher_id) => ({ teacher_id, school_id: schoolId, assigned_by: actorId })));
  if (joinError) throw new Error(`Could not add the teacher to the online school: ${joinError.message}`);
}

/**
 * The child's own class, made once. It carries the number of the booking that began it, so the two payment
 * checks that can arrive together cannot make two classes, and a family who carries on keeps the same one.
 */
export async function ensurePrivateClass(db: Db, input: { page: Page; prospectId: string; child: string; email: string; offeringId: string; schoolId: string; programmeId: string | null }): Promise<{ id: string; name: string } | null> {
  const lessons = privateOf(input.page);
  if (!lessons) return null;
  const all = (await bookingsOf(db, input.page, input.prospectId)).filter((b) => isPaid(b) || b.id === input.prospectId);
  const own = ofChild(all, input);
  const now = own.find((b) => b.id === input.prospectId)?.booking;
  if (!now) return null;
  const classId = classOf(own, input.prospectId);
  const name = `${input.page.title} · ${input.child.trim().replace(/\s+/g, ' ')}`;
  const cols = 'id, name, school_id, offering_period_id, start_date, end_date';
  const read = async () => {
    const { data, error } = await db.from('classes').select(cols).eq('id', classId).maybeSingle();
    if (error) throw new Error(`Could not read the private class: ${error.message}`);
    return data;
  };

  let klass = await read();
  if (!klass) {
    const row = { id: classId, name, school_id: input.schoolId, program_id: input.programmeId, teacher_id: now.teacher, status: 'active', academic_offering_id: input.offeringId, max_students: 1, start_date: now.from, end_date: now.until };
    const { data: made, error } = await db.from('classes').insert(row).select(cols).single();
    if (error && error.code !== '23505') throw new Error(`Could not make the private class: ${error.message}`);
    klass = made ?? await read();
    if (!klass) throw new Error('Could not make the private class.');
  } else if (!klass.end_date || klass.end_date < now.until) {
    // After a break the class starts again on the new first day, so no register is made for the days between.
    const lapsed = klass.end_date && klass.end_date < lagosToday();
    const { error } = await db.from('classes').update({ status: 'active', end_date: now.until, ...(lapsed ? { start_date: now.from } : {}) }).eq('id', classId);
    if (error) throw new Error(`Could not carry on the private class: ${error.message}`);
    if (klass.offering_period_id) {
      const { error: periodError } = await db.from('academic_offering_periods').update({ ends_on: now.until }).eq('id', klass.offering_period_id);
      if (periodError) throw new Error(`Could not carry on the private class: ${periodError.message}`);
    }
  }
  if (!klass.offering_period_id) {
    const { error } = await db.rpc('ensure_class_academic_pathway', { p_class_id: classId, p_enrollment_type: 'special', p_preferred_offering_id: input.offeringId, p_actor_id: now.teacher });
    if (error) throw new Error(`Could not link the private class: ${error.message}`);
  }
  await saveClassTimes(db, { id: classId, name: klass.name, school_id: klass.school_id }, asMeetings(now.times, lessons.minutes), now.teacher);

  // Somebody can still pay from an old link after the time has gone. They keep their place, and the office is told once.
  if (clashes(all.filter((b) => b.booking.until >= lagosToday()), lessons.minutes).has(input.prospectId)) {
    await askOffice(db, {
      key: `private-clash:${input.prospectId}`, title: `Two children have the same lesson time`, url: '/dashboard/special-programs',
      message: `${input.child} has paid for ${sayLessons(now.times, lessons.minutes)}, but the teacher already has another child then. Agree a new time with one family.`,
    });
  }
  return { id: classId, name: klass.name };
}
