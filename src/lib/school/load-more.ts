import { stillWithUs } from '@/lib/academic/standing';
import { schemePosition, schemeWeeks, taughtWeeks } from '@/lib/academic/term-scheme';
import { isClosedClass } from '@/lib/classes/naming';
import { invoiceOutstandingAmount, isOpenInvoice, isOverdueInvoice } from '@/lib/finance/invoice-state';
import { classifyInvoiceStream } from '@/lib/finance/streams';
import { clipIn, clipPath } from '@/lib/lab/site';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import type { SchoolMore, TopicWeek } from './picture';

const MOST_PHOTOS = 6;
const label = (t: { term_label: string; academic_year: string }) => `${t.term_label} ${t.academic_year}`;
async function rows(query: any): Promise<any[]> {
  const { data, error } = await allRows<any>(query);
  if (error) throw new Error(error.message);
  return data ?? [];
}

async function teachers(db: any, schoolId: string): Promise<SchoolMore['teachers']> {
  const [classes, people] = await Promise.all([
    rows(db.from('classes').select('id, name, status, teacher_id').eq('school_id', schoolId)),
    rows(db.from('portal_users').select('id, class_id').eq('role', 'student').eq('school_id', schoolId).eq('is_active', true).not('is_deleted', 'is', true)),
  ]);
  const used = new Set((await stillWithUs(db, people)).map((p) => p.class_id));
  const mine = classes.filter((c) => c.teacher_id && used.has(c.id) && !isClosedClass(c));
  const { data: names, error } = await fetchRowsByIds<any>([...new Set(mine.map((c) => c.teacher_id as string))], (ids) => db.from('portal_users').select('id, full_name').in('id', ids));
  if (error) throw new Error(error.message);
  return names.map((t) => ({ id: t.id, name: t.full_name?.trim() || 'Teacher', classes: mine.filter((c) => c.teacher_id === t.id).map((c) => c.name).sort() })).sort((a, b) => b.classes.length - a.classes.length || a.name.localeCompare(b.name));
}

/** Only what Rillcod bills the school itself. What a family is billed is never the school's to see. */
async function money(db: any, schoolId: string): Promise<SchoolMore['money']> {
  const all = await rows(db.from('invoices').select('id, school_id, portal_user_id, stream, billing_cycle_id, status, amount, original_amount, amount_paid, amount_remaining, due_date').eq('school_id', schoolId));
  const open = all.filter((i) => !i.portal_user_id && classifyInvoiceStream(i) === 'school' && isOpenInvoice(i.status) && invoiceOutstandingAmount(i) > 0);
  return {
    owed: open.reduce((n, i) => n + invoiceOutstandingAmount(i), 0), invoices: open.length, late: open.filter((i) => isOverdueInvoice(i)).length,
    due: open.map((i) => i.due_date?.slice(0, 10)).filter(Boolean).sort()[0] ?? null,
  };
}

async function book(db: any, schoolId: string): Promise<SchoolMore['book']> {
  const { data, error } = await db.from('school_performance_reports').select('id, term_label, academic_year').eq('school_id', schoolId).eq('status', 'published').order('period_end', { ascending: false }).order('published_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return data && { id: data.id, term: label(data) };
}

/** This term's topics for each class, from the same published plans the Scheme of Work page reads. */
export async function topics(db: any, schoolId: string): Promise<SchoolMore['topics']> {
  const { data: term, error } = await db.from('academic_terms').select('id, term_label, academic_year, start_date').eq('is_current', true).maybeSingle();
  if (error) throw new Error(error.message);
  if (!term) return null;
  const plans = await rows(db.from('lesson_plans').select('id, class_id, term_start, sessions_per_week, plan_data, classes!lesson_plans_class_id_fkey(name, status), courses!lesson_plans_course_id_fkey(title)').eq('school_id', schoolId).eq('term_id', term.id).eq('status', 'published').not('class_id', 'is', null));
  const live = plans.filter((p) => !isClosedClass(p.classes));
  const { data: held, error: heldError } = await fetchRowsByIds<any>(live.map((p) => p.id), (ids) => db.from('class_lesson_delivery').select('lesson_plan_id, week_number, session_number').eq('status', 'delivered').in('lesson_plan_id', ids));
  if (heldError) throw new Error(heldError.message);
  let state = 'undated';
  const classes = live.map((p) => {
    const start = p.term_start ?? term.start_date ?? null;
    const weeks = schemeWeeks(p.plan_data, start, taughtWeeks(held.filter((h) => h.lesson_plan_id === p.id), p)).filter((w) => !w.carried);
    const at = schemePosition(weeks, start);
    if (state !== 'running') state = at.state;
    return {
      id: p.id as string, name: p.classes?.name ?? 'Class', course: p.courses?.title ?? '',
      weeks: weeks.map((w): TopicWeek => ({ week: w.week, topic: w.topic, kind: w.kind, when: w.taught ? 'taught' : w.week === at.currentWeek ? 'now' : at.state === 'finished' || (at.currentWeek != null && w.week < at.currentWeek) ? 'past' : 'ahead' })),
    };
  }).filter((c) => c.weeks.length).sort((a, b) => a.name.localeCompare(b.name));
  return { term: label(term), state, classes };
}

async function photos(db: any, schoolId: string): Promise<SchoolMore['photos']> {
  const all = await rows(db.from('showcase_items').select('id, title, file_url, item_type, is_published, is_pinned, updated_at').eq('school_id', schoolId).not('file_url', 'is', null));
  return all.filter((i) => (i.is_published || i.item_type === 'class') && clipIn(i.file_url)?.kind === 'image')
    .sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || String(b.updated_at).localeCompare(String(a.updated_at)))
    .slice(0, MOST_PHOTOS).map((i) => ({ id: i.id, title: i.title, src: clipPath(i.id) }));
}

export async function nextTerm(db: any): Promise<SchoolMore['nextTerm']> {
  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await db.from('academic_terms').select('term_label, academic_year, start_date').gt('start_date', today).order('start_date').limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return data && { label: label(data), starts: data.start_date.slice(0, 10) };
}

/** Teachers, fees, topics, photos, the report book and the next term. One part failing never hides the others. */
export async function loadSchoolMore(db: any, schoolId: string): Promise<SchoolMore> {
  const failed: string[] = [];
  const part = <T>(name: string, work: Promise<T>) => work.catch((cause) => { console.error(`[school page: ${name}]`, cause); failed.push(name); return null; });
  const [t, m, b, s, p, n] = await Promise.all([
    part('teachers', teachers(db, schoolId)), part('fees', money(db, schoolId)), part('report book', book(db, schoolId)),
    part('topics', topics(db, schoolId)), part('photos', photos(db, schoolId)), part('next term', nextTerm(db)),
  ]);
  return { teachers: t, money: m, book: b, topics: s, photos: p, nextTerm: n, failed };
}
