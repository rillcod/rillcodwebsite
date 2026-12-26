import 'server-only';
import { partOfPlan, partPlace } from '@/lib/academic/course-part';
import { fromLastTerm, schemeWeeks, taughtWeeks, type TermScheme } from '@/lib/academic/term-scheme';
import { classLink } from '@/lib/practice/link';
import { sessionTerms, type SessionTerm } from '@/lib/workbook/session-terms';
import { buildTermBookHTML } from '@/lib/workbook/term-book';

export const BOOK_PLAN = 'id, class_id, school_id, course_id, term_id, term, status, plan_data, curriculum_release_id, academic_terms(academic_year, term_number)';
export type CourseBook = { number: number | null; terms: SessionTerm[]; scan?: Record<string, string> };

/** Every part of this class's own course for the year, to make its activity book. `draft` adds what is not released. */
export async function courseBook(db: any, plan: any, draft = false): Promise<CourseBook> {
  const now = plan.academic_terms;
  // A short programme has no school terms, so its book is only its own weeks.
  if (!now || !plan.course_id) return { number: null, terms: [] };

  // A class that began in January does its three parts across two school years.
  const here = partPlace(partOfPlan(plan.plan_data, now.term_number));
  const [plans, adoptions, written] = await Promise.all([
    db.from('lesson_plans').select('id, plan_data, academic_terms(academic_year, term_number)').eq('class_id', plan.class_id).eq('course_id', plan.course_id).eq('status', 'published').not('term_id', 'is', null),
    db.from('academic_curriculum_adoptions').select('release_id').eq('school_id', plan.school_id).eq('course_id', plan.course_id).eq('status', 'active')
      .eq('academic_session', now.academic_year).order('effective_term_number', { ascending: false }),
    draft ? db.from('course_curricula').select('content').eq('course_id', plan.course_id).order('updated_at', { ascending: false }).limit(1) : { data: [] },
  ]);
  for (const result of [plans, adoptions, written]) if (result.error) throw result.error;
  const ids = [...new Set([...(adoptions.data ?? []).map((row: any) => row.release_id), plan.curriculum_release_id].filter(Boolean))] as string[];
  const { data: releases, error } = ids.length ? await db.from('academic_curriculum_releases').select('id, content').in('id', ids).eq('status', 'published') : { data: [], error: null };
  if (error) throw error;
  const order = (row: { id: string }) => ids.indexOf(row.id);
  const own = (plans.data ?? []).map((row: any) => ({ ...row, place: partPlace(partOfPlan(row.plan_data, row.academic_terms?.term_number)) })).filter((row: any) => row.place.year === here.year);
  // Each printed lesson opens its own practice. Only a published plan has one.
  const scan: Record<string, string> = {};
  for (const row of own) {
    const term = row.place.term;
    for (const week of schemeWeeks(row.plan_data, null)) {
      if (week.kind !== 'lesson') continue;
      const path = `/practice/${classLink(row.id, week.week)}`;
      scan[`from:${row.id}:${week.week}`] = path;
      scan[`${row.id === plan.id ? 'now' : term}:${week.week}`] = path;
    }
  }
  return {
    scan,
    number: here.term,
    terms: sessionTerms({
      year: here.year,
      own: own.map((row: any) => ({ term: row.place.term, planData: row.plan_data })),
      released: [...(releases ?? [])].sort((a: any, b: any) => order(a) - order(b)).map((row: any) => row.content),
      draft: written.data?.[0]?.content,
    }),
  };
}

/** Topics the class did not finish last term come first in this book, as they do in the teacher's. */
async function leftOver(db: any, plan: any): Promise<TermScheme['carriedIn']> {
  const now = plan.academic_terms;
  if (!now || !plan.course_id) return [];
  const { data, error } = await db.from('lesson_plans').select('id, plan_data, sessions_per_week, academic_terms!inner(academic_year, term_number)')
    .eq('class_id', plan.class_id).eq('course_id', plan.course_id).eq('status', 'published').eq('academic_terms.academic_year', now.academic_year).lt('academic_terms.term_number', now.term_number);
  if (error) throw error;
  const last = Math.max(0, ...(data ?? []).map((row: any) => row.academic_terms.term_number));
  // Only the term just before, as on the Scheme of Work page.
  const before = last === now.term_number - 1 ? (data ?? []).filter((row: any) => row.academic_terms.term_number === last) : [];
  if (!before.length) return [];
  const { data: held, error: heldError } = await db.from('class_lesson_delivery').select('lesson_plan_id, week_number, session_number').eq('status', 'delivered').in('lesson_plan_id', before.map((row: any) => row.id));
  if (heldError) throw heldError;
  return fromLastTerm(before.map((row: any) => ({ id: row.id, planData: row.plan_data, taught: taughtWeeks((held ?? []).filter((one: any) => one.lesson_plan_id === row.id), row.sessions_per_week) })), 'the last part').carriedIn;
}

/** The learner's book of one class, ready to print, for a parent who has the link. It names no learner and has no answers. */
export async function parentsBook(db: any, planId: string): Promise<{ course: string; className: string; school: string; both: string; one: string } | null> {
  const { data: plan, error } = await db.from('lesson_plans')
    .select(`${BOOK_PLAN}, classes!lesson_plans_class_id_fkey(name, status), courses!lesson_plans_course_id_fkey(title), schools!lesson_plans_school_id_fkey(name)`).eq('id', planId).maybeSingle();
  if (error) throw error;
  if (!plan?.class_id || plan.status !== 'published') return null;
  const [book, carriedIn] = await Promise.all([courseBook(db, plan), leftOver(db, plan)]);
  const part = plan.academic_terms ? partOfPlan(plan.plan_data, plan.academic_terms.term_number) : 0;
  const scheme: TermScheme = {
    ...(part && { part }), id: plan.id, classId: plan.class_id, className: plan.classes?.name ?? '', schoolName: plan.schools?.name ?? '', courseTitle: plan.courses?.title ?? '',
    termLabel: plan.term?.trim() || 'Programme', currentWeek: null, state: 'undated', weeks: schemeWeeks(plan.plan_data, null), carriedIn,
  };
  if (!scheme.weeks.some((week) => !week.carried)) return null;
  const make = (sides: 'both' | 'one') => buildTermBookHTML(scheme, { session: book.terms, number: book.number, scan: book.scan, sides });
  return { course: scheme.courseTitle, className: scheme.className, school: scheme.schoolName, both: make('both'), one: make('one') };
}
