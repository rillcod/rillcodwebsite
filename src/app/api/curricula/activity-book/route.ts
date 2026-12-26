import { NextRequest, NextResponse } from 'next/server';
import { partOfPlan, partPlace } from '@/lib/academic/course-part';
import { ownPlan } from '@/lib/academic/own-plan';
import { schemeWeeks } from '@/lib/academic/term-scheme';
import { classLink } from '@/lib/practice/link';
import { sessionTerms } from '@/lib/workbook/session-terms';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** GET ?plan — every part of this class's own course for the year, to make its activity book. */
export async function GET(req: NextRequest) {
  try {
    const found = await ownPlan(new URL(req.url).searchParams.get('plan') ?? '', 'id, class_id, school_id, course_id, term_id, plan_data, curriculum_release_id, academic_terms(academic_year, term_number)');
    if (found.problem) return reply({ error: found.problem.error }, found.problem.status);
    const { db, me, plan } = found;
    const now = plan.academic_terms;
    // A short programme has no school terms, so its book is only its own weeks.
    if (!now || !plan.course_id) return reply({ data: { number: null, terms: [] } });

    // A class that began in January does its three parts across two school years.
    const here = partPlace(partOfPlan(plan.plan_data, now.term_number));
    const [plans, adoptions, draft] = await Promise.all([
      db.from('lesson_plans').select('id, plan_data, academic_terms(academic_year, term_number)').eq('class_id', plan.class_id).eq('course_id', plan.course_id).eq('status', 'published').not('term_id', 'is', null),
      db.from('academic_curriculum_adoptions').select('release_id').eq('school_id', plan.school_id).eq('course_id', plan.course_id).eq('status', 'active')
        .eq('academic_session', now.academic_year).order('effective_term_number', { ascending: false }),
      me.role === 'admin' ? db.from('course_curricula').select('content').eq('course_id', plan.course_id).order('updated_at', { ascending: false }).limit(1) : { data: [] },
    ]);
    for (const result of [plans, adoptions, draft]) if (result.error) throw result.error;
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
    return reply({ data: {
      scan,
      number: here.term,
      terms: sessionTerms({
        year: here.year,
        own: own.map((row: any) => ({ term: row.place.term, planData: row.plan_data })),
        released: [...(releases ?? [])].sort((a: any, b: any) => order(a) - order(b)).map((row: any) => row.content),
        draft: draft.data?.[0]?.content,
      }),
    } });
  } catch (error) {
    console.error('[activity-book]', error);
    return reply({ error: 'The parts of this course could not be loaded. Please try again.' }, 500);
  }
}
