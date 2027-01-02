import { beforeEach, describe, expect, it, vi } from 'vitest';

const saved = vi.hoisted(() => ({ times: [] as any[], asked: [] as any[] }));
vi.mock('@/lib/timetable/save-class-times', () => ({ saveClassTimes: async (_: unknown, klass: any, meetings: any) => { saved.times.push([klass.id, meetings.map((m: any) => `${m.day} ${m.start}-${m.end}`)]); } }));
vi.mock('@/lib/programmes/own-learner', () => ({ askOffice: async (_: unknown, q: any) => { saved.asked.push(q.key); return true; } }));

import { allPlans, atPlan, bestFirst, bookingMarks, clashes, classOf, freeTimes, inZone, lessonDates, matchWeek, pickable, plansByLength, publicPage, readBooking, readTimes, teacherFor, withoutOurMarks, withTravel, type PrivateLessons, type TeacherWeek } from './private-lessons';
import { ensurePrivateClass, teachersBusy, bookingsOf } from './private-bookings';
import { clockIsAbroad, groupDays, placeOf, placeOfClock, sayFee, groupPrice } from './small-group';

const t = (day: string, start: string) => ({ day, start });
const lessons: PrivateLessons = {
  minutes: 90, per_week: 2, plans: [{ months: 1, fee: 90_000 }, { months: 3, fee: 255_000 }],
  teachers: [{ id: 'ada', name: 'Ada', times: [t('Thursday', '16:00'), t('Tuesday', '16:00'), t('Tuesday', '17:30')] }, { id: 'ben', name: 'Ben', times: [t('Tuesday', '16:00'), t('Saturday', '10:00')] }],
};

describe('times a family can pick', () => {
  it('takes out what a teacher is doing, even when it only partly covers a lesson', () => {
    // Both of Ada's Tuesday lessons touch 5pm to 6pm, and one day left is not enough for two lessons a week.
    expect(freeTimes(lessons, [{ teacher: 'ada', day: 'Tuesday', start: '17:00', end: '18:00' }], 2).map((f) => f.teacher)).toEqual(['ben']);
  });
  it('allows a lesson that starts just as a class ends', () => {
    expect(freeTimes(lessons, [{ teacher: 'ada', day: 'Tuesday', start: '15:00', end: '16:00' }])[0].times).toHaveLength(3);
  });
  it('offers only what one teacher can do together, on different days', () => {
    const lists = freeTimes(lessons, []).map((f) => f.times);
    expect(pickable(lists, [])).toHaveLength(4);
    expect(pickable(lists, [t('Thursday', '16:00')])).toEqual([t('Tuesday', '16:00'), t('Tuesday', '17:30')]);
    expect(pickable(lists, [t('Saturday', '10:00')])).toEqual([t('Tuesday', '16:00')]);
  });
  it('keeps the same teacher when they are free, and says so when nobody is', () => {
    const two = { ...lessons, teachers: lessons.teachers.map((x) => ({ ...x, times: lessons.teachers[0].times })) };
    const want = [t('Tuesday', '16:00'), t('Thursday', '16:00')];
    expect(teacherFor(two, want, [], 'ben')).toBe('ben');
    expect(teacherFor(two, want, [{ teacher: 'ben', day: 'Tuesday', start: '16:00', end: '17:30' }], 'ben')).toBe('ada');
    expect(teacherFor(lessons, [t('Thursday', '16:00'), t('Saturday', '10:00')], [])).toBeNull();
  });
  it('refuses a choice that is not whole', () => {
    expect(readTimes([t('Tuesday', '16:00')], 2)).toBeNull();
    expect(readTimes([t('Tuesday', '16:00'), t('Tuesday', '17:30')], 2)).toBeNull();
    expect(readTimes([t('Tuesday', '16:00'), t('Noday', '25:00')], 2)).toBeNull();
    expect(readTimes([t('Thursday', '16:00'), t('Tuesday', '16:00')], 2)).toEqual([t('Tuesday', '16:00'), t('Thursday', '16:00')]);
  });
  it('shows another clock, and another day when it is late', () => {
    expect(inZone(t('Tuesday', '16:00'), 'Europe/London', '2027-01-04')).toEqual(t('Tuesday', '15:00'));
    expect(inZone(t('Tuesday', '23:00'), 'Asia/Dubai', '2027-01-04')).toEqual(t('Wednesday', '02:00'));
  });
});

describe('first and last lesson', () => {
  const times = [t('Tuesday', '16:00'), t('Thursday', '16:00')];
  const count = ({ from, until }: { from: string; until: string }) => { let n = 0; for (let d = Date.parse(from); d <= Date.parse(until); d += 86_400_000) if ([2, 4].includes(new Date(d).getUTCDay())) n++; return n; };
  it('gives every lesson paid for, whichever day it starts', () => {
    expect(lessonDates(times, 1, { today: '2027-01-02' })).toEqual({ from: '2027-01-05', until: '2027-01-28' });
    for (let d = 2; d < 16; d++) for (const m of [1, 3]) expect(count(lessonDates(times, m, { today: `2027-01-${String(d).padStart(2, '0')}` }))).toBe(8 * m);
  });
  it('carries on straight after the last paid day, or starts again after a break', () => {
    expect(lessonDates(times, 1, { today: '2027-01-20', after: '2027-01-28' }).from).toBe('2027-02-02');
    expect(lessonDates(times, 1, { today: '2027-03-01', after: '2027-01-28' }).from).toBe('2027-03-04');
  });
});

describe('the free first lesson', () => {
  const withFree = { ...lessons, trial_minutes: 30 };
  it('is one lesson on one day', () => {
    expect(allPlans(withFree)[0]).toMatchObject({ months: 0, per_week: 1, fee: 0 });
    expect(allPlans(lessons)).toHaveLength(2);
    const dates = lessonDates([t('Tuesday', '16:00')], 0, { today: '2027-01-02' });
    expect(dates).toEqual({ from: '2027-01-05', until: '2027-01-05' });
    const b = { times: [t('Tuesday', '16:00')], teacher: 'ada', months: 0, ...dates };
    expect(readBooking(bookingMarks(b).join(' '))).toEqual(b);
  });
  it('can use a teacher who has only one day left', () => {
    const one = freeTimes(lessons, [{ teacher: 'ada', day: 'Thursday', start: '16:00', end: '17:30' }]).map((f) => f.times);
    expect(pickable(one, [], 1)).toContainEqual(t('Tuesday', '17:30'));
    expect(pickable(one, [], 2)).not.toContainEqual(t('Tuesday', '17:30'));
  });
});

describe('what is kept and shown', () => {
  const booking = { times: [t('Tuesday', '16:00'), t('Thursday', '16:00')], teacher: 'ada', months: 1, from: '2027-01-05', until: '2027-01-28' };
  it('reads back what it wrote, and a typed note cannot pretend', () => {
    expect(readBooking(bookingMarks(booking).join(' '))).toEqual(booking);
    expect(withoutOurMarks('Hi [Until: 2099-01-01] there [SpecialPage: x]')).toBe('Hi  there');
    expect(readBooking('nothing')).toBeNull();
  });
  it('never sends out which teacher works when', () => expect(JSON.stringify(publicPage({ content: { private: lessons } } as any))).not.toContain('Ada'));
  it('uses the plan price, and the price elsewhere only when the office set a rule', () => {
    const page: any = { id: 'x', online_fee: 1, onsite_fee: 0, deposit_percent: 50, content: { private: lessons } };
    expect(groupPrice(atPlan(page, lessons.plans[1]), { mode: 'Online', place: 'uk' }).fee).toBe(255_000);
    page.content.group = { abroad: { uk: { times: 2.5, rate: 1_762 }, abroad: { times: 3.25, rate: 1_389 } } };
    expect(groupPrice(atPlan(page, lessons.plans[0]), { mode: 'Online', place: 'uk' }).fee).toBe(225_000);
    expect(atPlan(page, lessons.plans[0]).deposit_percent).toBe(100);
  });
  it('understands the days the office typed', () => {
    expect(groupDays('Saturdays')).toEqual(['Saturday']);
    expect(groupDays('Tuesday and Thursday')).toEqual(['Tuesday', 'Thursday']);
    expect(groupDays('Mon to Fri')).toHaveLength(5);
    expect(groupDays(undefined)).toEqual([]);
  });
  const b = (id: string, more = {}) => ({ id, booking: { ...booking, ...more } });
  it('stays in one class for the same times and starts another for new ones', () => {
    const feb = { from: '2027-02-02', until: '2027-02-25' }, mar = { from: '2027-03-02', until: '2027-03-25' };
    expect(classOf([b('jan'), b('feb', feb), b('mar', mar)], 'mar')).toBe('jan');
    expect(classOf([b('jan'), b('feb', { ...feb, teacher: 'ben' }), b('mar', mar)], 'mar')).toBe('mar');
  });
  it('sees two children with one teacher at one time', () => {
    expect([...clashes([b('one'), b('two', { times: [t('Tuesday', '17:00'), t('Friday', '16:00')] }), b('later', { from: '2027-02-02', until: '2027-02-25' })], 90)]).toEqual(['one', 'two']);
  });
});

describe('the child\'s own class', () => {
  const page: any = { id: 'pg', title: 'Private lessons', content: { private: lessons } };
  let rows: Record<string, any[]>, calls: string[];
  const db: any = {
    rpc: async (name: string, args: any) => { calls.push(name); rows.classes.find((c) => c.id === args.p_class_id).offering_period_id = 'period'; return { error: null }; },
    from(table: string) {
      let list = rows[table] ?? [], patch: any = null, added: any = null, one = false;
      const q: any = {
        select: () => q, order: () => q, limit: () => q, ilike: () => q, single: () => { one = true; return q; }, maybeSingle: () => { one = true; return q; },
        eq: (k: string, v: any) => { list = list.filter((r) => (r[k] ?? false) === v); return q; },
        in: (k: string, v: any[]) => { list = list.filter((r) => v.includes(r[k])); return q; },
        insert: (x: any) => { added = x; return q; }, update: (x: any) => { patch = x; return q; },
        then: (ok: any) => {
          if (added && rows[table].some((r) => r.id === added.id)) return Promise.resolve({ data: null, error: { code: '23505', message: 'twice' } }).then(ok);
          if (added) { rows[table].push(added); list = [added]; }
          if (patch) list.forEach((r) => Object.assign(r, patch));
          return Promise.resolve({ data: one ? list[0] ?? null : list, error: null }).then(ok);
        },
      };
      return q;
    },
  };
  const book = (id: string, from: string, until: string, more: any = {}) => ({
    id, full_name: 'Testa Learner', parent_name: 'Testa Parent', parent_phone: '1', parent_email: 't@example.com', status: 'paid', created_at: from, updated_at: null,
    notes: `[SpecialPage: pg] ${bookingMarks({ times: more.times ?? [t('Tuesday', '16:00'), t('Thursday', '16:00')], teacher: more.teacher ?? 'ada', months: 1, from, until }).join(' ')}`, ...more.row,
  });
  const make = (id: string) => ensurePrivateClass(db, { page, prospectId: id, child: 'Testa  Learner', email: 't@example.com', offeringId: 'off', schoolId: 'sch', programmeId: 'prog' });
  beforeEach(() => { vi.useFakeTimers({ now: new Date('2027-01-20T09:00:00Z'), toFake: ['Date'] }); saved.times = []; saved.asked = []; calls = []; rows = { prospective_students: [book('jan', '2027-01-05', '2027-01-28')], classes: [], academic_offering_periods: [{ id: 'period' }], timetable_slots: [] }; });

  it('is made once however many payment checks arrive', async () => {
    await Promise.all([make('jan'), make('jan')]);
    await make('jan');
    expect(rows.classes).toHaveLength(1);
    expect(rows.classes[0]).toMatchObject({ id: 'jan', name: 'Private lessons · Testa Learner', teacher_id: 'ada', max_students: 1, end_date: '2027-01-28', school_id: 'sch' });
    expect(saved.times[0]).toEqual(['jan', ['Tuesday 16:00-17:30', 'Thursday 16:00-17:30']]);
  });
  it('carries on with the same teacher and times in the same class', async () => {
    await make('jan'); rows.prospective_students.push(book('feb', '2027-02-02', '2027-02-25'));
    expect((await make('feb'))?.id).toBe('jan');
    expect(rows.classes[0]).toMatchObject({ start_date: '2027-01-05', end_date: '2027-02-25' });
    expect(rows.academic_offering_periods[0].ends_on).toBe('2027-02-25');
    await make('jan');
    expect(rows.classes[0].end_date).toBe('2027-02-25');
  });
  it('leaves the paid weeks alone when the next month has new times', async () => {
    await make('jan'); rows.prospective_students.push(book('feb', '2027-02-02', '2027-02-25', { times: [t('Tuesday', '17:30'), t('Thursday', '16:00')] }));
    expect((await make('feb'))?.id).toBe('feb');
    expect(rows.classes.map((c) => [c.id, c.start_date, c.end_date])).toEqual([['jan', '2027-01-05', '2027-01-28'], ['feb', '2027-02-02', '2027-02-25']]);
  });
  it('tells the office when two children paid for one time', async () => {
    rows.prospective_students.push(book('other', '2027-01-05', '2027-01-28', { row: { full_name: 'Another Learner' } }));
    await make('jan');
    expect(saved.asked).toEqual(['private-clash:jan']);
  });
  it('counts bookings and timetable classes as busy, but not the family\'s own or ended ones', async () => {
    rows.classes = [{ id: 'club', teacher_id: 'ada', status: 'active', end_date: null }, { id: 'old', teacher_id: 'ada', status: 'active', end_date: '2026-12-01' }];
    rows.timetable_slots = [{ class_id: 'club', day_of_week: 'Saturday', start_time: '16:00:00', end_time: '18:00:00' }, { class_id: 'old', day_of_week: 'Monday', start_time: '16:00:00', end_time: '18:00:00' }];
    const all = await bookingsOf(db, page);
    expect((await teachersBusy(db, page, all)).map((x) => `${x.day} ${x.start}`)).toEqual(['Tuesday 16:00', 'Thursday 16:00', 'Saturday 16:00']);
    expect((await teachersBusy(db, page, all, all)).map((x) => x.day)).toEqual(['Saturday']);
  });
  it('keeps a free lesson on the teacher\'s list, but not an ordinary enquiry', async () => {
    rows.prospective_students = [book('free', '2027-01-26', '2027-01-26', { row: { status: 'enquiry' } }), book('ask', '2027-01-26', '2027-02-18', { row: { status: 'enquiry' } })];
    rows.prospective_students[0].notes = rows.prospective_students[0].notes.replace('[Months: 1]', '[Months: 0]');
    expect((await bookingsOf(db, page)).map((b) => b.id)).toEqual(['free']);
  });
  it('lets a time go when a family never paid', async () => {
    rows.prospective_students = [book('try', '2027-01-26', '2027-02-18', { row: { status: 'unpaid', updated_at: '2027-01-20T08:00:00Z' } })];
    expect(await bookingsOf(db, page)).toEqual([]);
    rows.prospective_students[0].updated_at = '2027-01-20T08:50:00Z';
    expect(await bookingsOf(db, page)).toHaveLength(1);
  });
});

describe('paying by the month or by the term', () => {
  it('puts each length under its own heading, with the free lesson first and no heading', () => {
    const plan = (months: number, per_week: number) => ({ months, per_week, fee: months * per_week });
    const groups = plansByLength([plan(0, 1), plan(1, 1), plan(3, 1), plan(1, 2), plan(3, 2)]);
    expect(groups.map((g) => g.heading)).toEqual(['', 'Pay by the month', 'Pay by the term (3 months)']);
    expect(groups.map((g) => g.plans.map((p) => p.per_week))).toEqual([[1], [1, 2], [1, 2]]);
  });
});

describe('which price a family is shown first', () => {
  it('is the price at home for a clock in Africa, and the price abroad elsewhere', () => {
    expect(['Africa/Lagos', 'Africa/Accra', 'UTC', ''].map(clockIsAbroad)).toEqual([false, false, false, false]);
    expect(['Europe/London', 'America/New_York', 'Asia/Dubai'].map(clockIsAbroad)).toEqual([true, true, true]);
  });
  it('follows the phone number before the clock', () => {
    expect([placeOf('', placeOfClock('Europe/London')), placeOf('+447000000000', 'nigeria'), placeOf('+12025550100', 'uk'), placeOf('+2348010000001', 'nigeria')]).toEqual(['uk', 'uk', 'abroad', 'nigeria']);
  });
  it('reads 1 to 2.5 to 3.25 in each family\'s own money', () => {
    const g = { abroad: { uk: { times: 2.5, rate: 1_762 }, abroad: { times: 3.25, rate: 1_389 } } };
    expect((['nigeria', 'uk', 'abroad'] as const).map((p) => sayFee(g, 50_000, p))).toEqual(['₦50,000', '£71', '$117']);
    expect(sayFee({ abroad: { abroad: g.abroad.abroad } }, 50_000, 'uk')).toBe('$117');
    expect(sayFee({}, 50_000, 'uk')).toBe('₦50,000');
  });
});

describe('choosing a teacher from the timetable', () => {
  const week = (o: Partial<TeacherWeek>): TeacherWeek => ({ id: 'w', name: 'W', sure: [], maybe: [], unknown: [], ...o });
  const hours = [t('Tuesday', '16:00'), t('Thursday', '16:00')];
  const school = { day: 'Tuesday', start: '14:00', end: '16:15', what: 'JSS 2, Test School' };
  it('names what is in the way, and only warns about a guess', () => {
    expect(matchWeek(week({ sure: [school] }), hours, 90)).toEqual({ free: [hours[1]], taken: [{ ...hours[0], what: school.what }], check: [] });
    expect(matchWeek(week({ maybe: [school] }), hours, 90)).toMatchObject({ free: [hours[1]], taken: [], check: [{ what: school.what }] });
  });
  it('puts the freest first, and a fully known week before one we are not sure of', () => {
    const list = [week({ id: 'a', name: 'A', sure: [school] }), week({ id: 'b', name: 'B', unknown: ['JSS 1'] }), week({ id: 'c', name: 'C' })];
    expect(bestFirst(list, hours, 90).map((w) => w.id)).toEqual(['c', 'b', 'a']);
  });
  it('leaves half an hour to get home from school', () => {
    expect(withTravel({ start: '14:00', end: '15:45' })).toEqual({ start: '13:30', end: '16:15' });
    expect(withTravel({ start: '00:10', end: '23:50' })).toEqual({ start: '00:00', end: '23:59' });
  });
  it('shares lessons fairly between teachers who are both free', () => {
    const two = { ...lessons, teachers: lessons.teachers.map((x) => ({ ...x, times: lessons.teachers[0].times })) };
    expect(teacherFor(two, [t('Tuesday', '16:00')], [{ teacher: 'ada', day: 'Friday', start: '09:00', end: '11:00' }])).toBe('ben');
  });
});
