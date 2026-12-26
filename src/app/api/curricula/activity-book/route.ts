import { NextRequest, NextResponse } from 'next/server';
import { ownPlan } from '@/lib/academic/own-plan';
import { schemeWeeks } from '@/lib/academic/term-scheme';
import { classLink } from '@/lib/practice/link';
import { sessionTerms } from '@/lib/workbook/session-terms';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** GET ?plan — every term of this class's own course for the session, to make its activity book. */
export async function GET(req: NextRequest) {
  try {
    const found = await ownPlan(new URL(req.url).searchParams.get('plan') ?? '', 'id, class_id, school_id, course_id, term_id, plan_data, curriculum_release_id, academic_terms(academic_year, term_number)');
    if (found.problem) return reply({ error: found.problem.error }, found.problem.status);
    const { db, me, plan } = found;
    const now = plan.academic_terms;
    // A short programme has no school terms, so its book is only its own weeks.
    if (!now || !plan.course_id) return reply({ data: { number: null, terms: [] } });

    const { data: terms, error: termError } = await db.from('academic_terms').select('id, term_number, start_date').eq('academic_year', now.academic_year);
    if (termError) throw termError;
    const numberOf = new Map<string, number>((terms ?? []).map((row: any) => [row.id, Number(row.term_number)]));
    const [plans, adoptions, draft] = await Promise.all([
      db.from('lesson_plans').select('id, term_id, plan_data').eq('class_id', plan.class_id).eq('course_id', plan.course_id).eq('status', 'published').in('term_id', [...numberOf.keys()]),
      db.from('academic_curriculum_adoptions').select('release_id').eq('school_id', plan.school_id).eq('course_id', plan.course_id).eq('status', 'active')
        .eq('academic_session', now.academic_year).order('effective_term_number', { ascending: false }),
      me.role === 'admin' ? db.from('course_curricula').select('content').eq('course_id', plan.course_id).order('updated_at', { ascending: false }).limit(1) : { data: [] },
    ]);
    for (const result of [plans, adoptions, draft]) if (result.error) throw result.error;
    const ids = [...new Set([...(adoptions.data ?? []).map((row: any) => row.release_id), plan.curriculum_release_id].filter(Boolean))] as string[];
    const { data: releases, error } = ids.length ? await db.from('academic_curriculum_releases').select('id, content').in('id', ids).eq('status', 'published') : { data: [], error: null };
    if (error) throw error;
    const order = (row: { id: string }) => ids.indexOf(row.id);
    // Each printed lesson opens its own practice. Only a published plan has one.
    const scan: Record<string, string> = {};
    for (const row of plans.data ?? []) {
      const term = numberOf.get(row.term_id);
      for (const week of schemeWeeks(row.plan_data, null)) {
        if (week.kind !== 'lesson') continue;
        const path = `/practice/${classLink(row.id, week.week)}`;
        scan[`from:${row.id}:${week.week}`] = path;
        scan[`${row.id === plan.id ? 'now' : term}:${week.week}`] = path;
      }
    }
    return reply({ data: {
      scan,
      number: Number(now.term_number),
      terms: sessionTerms({
        year: Number(plan.plan_data?.curriculum_year) || 1,
        starts: Object.fromEntries((terms ?? []).map((row: any) => [row.term_number, row.start_date])),
        own: (plans.data ?? []).map((row: any) => ({ term: numberOf.get(row.term_id) ?? 0, planData: row.plan_data })),
        released: [...(releases ?? [])].sort((a: any, b: any) => order(a) - order(b)).map((row: any) => row.content),
        draft: draft.data?.[0]?.content,
      }),
    } });
  } catch (error) {
    console.error('[activity-book]', error);
    return reply({ error: 'The terms of this course could not be loaded. Please try again.' }, 500);
  }
}
