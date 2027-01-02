import type { SupabaseClient } from '@supabase/supabase-js';
import { PLACE_HELD, RECENTLY_PAYING } from '@/lib/special-programs/places';
import { asMeetings, clashes, classOf, isFree, isPaid, privateOf, readBooking, sayLessons, type Booking, type Busy } from '@/lib/special-programs/private-lessons';
import { lagosToday, PRICE_REASON, type Place } from '@/lib/special-programs/small-group';
import { askOffice } from '@/lib/programmes/own-learner';
import { saveClassTimes } from '@/lib/timetable/save-class-times';
import { hhmm } from '@/lib/timetable/class-times';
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
  const { data: classes, error } = await db.from('classes').select('id, teacher_id, end_date')
    .in('teacher_id', lessons.teachers.map((t) => t.id)).in('status', ['active', 'scheduled']).limit(1000);
  if (error) throw new Error(`Could not read the teachers' classes: ${error.message}`);
  const open = new Map((classes ?? []).filter((c) => !mine.has(c.id) && (!c.end_date || c.end_date >= today)).map((c) => [c.id, String(c.teacher_id)]));
  if (!open.size) return booked;
  const { data: slots, error: slotError } = await db.from('timetable_slots').select('class_id, day_of_week, start_time, end_time').in('class_id', [...open.keys()]).limit(1000);
  if (slotError) throw new Error(`Could not read the teachers' timetable: ${slotError.message}`);
  return [...booked, ...(slots ?? []).filter((s) => hhmm(s.start_time) && hhmm(s.end_time)).map((s) => ({ teacher: open.get(s.class_id)!, day: s.day_of_week, start: hhmm(s.start_time), end: hhmm(s.end_time) }))];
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
