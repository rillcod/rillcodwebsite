import { lessonsInWeek, loadPeriods } from '@/lib/academic/week-periods';
import { learnerClassIds, learnerViews } from '@/lib/programmes/places';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { getParentLinkScope } from '@/lib/parents/links';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { schemeOverview } from '@/lib/server/scheme-overview';
import { isClosedClass } from '@/lib/classes/naming';
import {
  fromLastTerm, taughtWeeks, weeksLeftInTerm, schemeDates, schemeNotes, schemePosition, schemeWeeks,
  type TermScheme,
} from '@/lib/academic/term-scheme';
import { partOfPlan } from '@/lib/academic/course-part';

export const dynamic = 'force-dynamic';

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

type PlanRow = { id: string; class_id: string; term_id: string | null; term: string | null; term_start: string | null };

/**
 * GET /api/curricula/term-scheme?school_id&term — what each class learns, week by week.
 * Everyone signed in may read it, each for their own classes: a student's class, a parent's
 * children, a school's classes, a teacher's schools, and any school for an administrator.
 */
export async function GET(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return reply({ error: 'Please sign in.' }, 401);
    const admin = createAdminClient() as any;
    const { data: me } = await admin.from('portal_users')
      .select('id, role, email, school_id, class_id, is_active, is_deleted').eq('id', user.id).maybeSingle();
    if (!me?.is_active || me.is_deleted) return reply({ error: 'Your account is not active.' }, 403);

    const params = new URL(req.url).searchParams;
    const askedSchool = params.get('school_id') || '';
    const askedTerm = params.get('term') || '';
    // One class only: the register asks what was taught without loading the whole school.
    const askedClass = params.get('class_id') || '';

    let schoolIds: string[] = [];
    let classIds: string[] = [];
    const learners = new Map<string, string[]>();
    const learnerIds = new Map<string, string[]>();
    if (me.role === 'student') {
      const views = await learnerViews(admin, me) as any[];
      classIds = views.map((view) => view.class_id).filter(Boolean);
      if (me.school_id) schoolIds = [me.school_id];
    } else if (me.role === 'parent') {
      const scope = await getParentLinkScope(admin, { id: me.id, email: me.email });
      const { data: children, error } = await fetchRowsByIds<any>(scope.studentUserIds, (ids) =>
        admin.from('portal_users').select('id, full_name, class_id, school_id').in('id', ids));
      if (error) throw error;
      const { data: records } = scope.studentUserIds.length ? await admin.from('students').select('id, user_id').in('user_id', scope.studentUserIds) : { data: [] };
      for (const child of children) {
        // Links to one child carry either their login or their record.
        const ids = [child.id, ...(records ?? []).filter((row: any) => row.user_id === child.id).map((row: any) => row.id)];
        for (const id of await learnerClassIds(admin, child)) {
          learners.set(id, [...(learners.get(id) ?? []), child.full_name]);
          learnerIds.set(id, [...(learnerIds.get(id) ?? []), ...ids]);
        }
      }
      classIds = [...learners.keys()];
      schoolIds = [...new Set(children.map((child) => child.school_id).filter(Boolean))] as string[];
    } else if (me.role === 'teacher') schoolIds = await getTeacherSchoolIds(me.id, me.school_id, admin);
    else if (me.role === 'school') schoolIds = me.school_id ? [me.school_id] : [];
    else if (me.role !== 'admin') return reply({ error: 'This page is not open to your account.' }, 403);

    // Staff choose a school; families only ever see their own classes.
    let schools: Array<{ id: string; name: string }> = [];
    if (['admin', 'teacher'].includes(me.role)) {
      let query = admin.from('schools').select('id, name').eq('status', 'approved').order('name');
      if (me.role === 'teacher') query = query.in('id', schoolIds.length ? schoolIds : ['00000000-0000-0000-0000-000000000000']);
      const { data, error } = await allRows<any>(query);
      if (error) throw error;
      schools = data ?? [];
      const { data: own } = askedClass ? await admin.from('classes').select('school_id').eq('id', askedClass).maybeSingle() : { data: null };
      if (askedClass && !schools.some((school) => school.id === own?.school_id)) return reply({ error: 'This class is not in your schools.' }, 403);
      const chosen = schools.find((school) => school.id === (own?.school_id ?? askedSchool)) ?? (me.role === 'teacher' || schools.length === 1 ? schools[0] : undefined);
      schoolIds = chosen ? [chosen.id] : [];
      if (!chosen) {
        // An administrator who has not chosen a school sees every class, those needing help first.
        const overview = me.role === 'admin' ? await schemeOverview(admin) : null;
        return reply({ data: { schools, schoolId: null, terms: [], term: null, schemes: [], wholeSchool: false, office: me.role === 'admin', overview } });
      }
    }

    const plansFor = async (column: 'class_id' | 'school_id', ids: string[]) => {
      if (!ids.length) return [] as PlanRow[];
      const { data, error } = await fetchRowsByIds<PlanRow>(ids, (batch) => allRows<any>(
        admin.from('lesson_plans').select('id, class_id, term_id, term, term_start')
          .eq('status', 'published').not('class_id', 'is', null).in(column, batch)));
      if (error) throw error;
      return data;
    };
    let plans = classIds.length ? await plansFor('class_id', classIds) : [];
    let wholeSchool = !['student', 'parent'].includes(me.role);
    if (askedClass && ['admin', 'teacher'].includes(me.role)) plans = await plansFor('class_id', [askedClass]);
    else if (!plans.length) {
      // No class yet, or its plan is not out: the school's schemes still show the way.
      plans = await plansFor('school_id', schoolIds);
      wholeSchool = true;
    }

    const { data: termRows, error: termError } = await admin.from('academic_terms')
      .select('id, academic_year, term_label, term_number, start_date, end_date, is_current').order('start_date', { ascending: false });
    if (termError) throw termError;
    const known = new Map<string, any>((termRows ?? []).map((term: any) => [term.id, term]));
    const keyOf = (plan: PlanRow) => (plan.term_id && known.has(plan.term_id) ? plan.term_id : `other:${plan.term?.trim() || 'Programme'}`);
    const labelOf = (key: string) => (known.has(key) ? `${known.get(key).term_label} ${known.get(key).academic_year}` : key.slice(6));
    const keys = [...new Set(plans.map(keyOf))].sort((a, b) =>
      String(known.get(b)?.start_date ?? '').localeCompare(String(known.get(a)?.start_date ?? '')));
    const term = keys.find((key) => key === askedTerm) ?? keys.find((key) => known.get(key)?.is_current) ?? keys[0] ?? null;

    const wanted = plans.filter((plan) => keyOf(plan) === term);
    // Topics passed on stay in last term's plan. A new school year has new learners, so they stop there.
    const now = known.get(term ?? '');
    const last = now ? [...known.values()].filter((row) => row.academic_year === now.academic_year && row.start_date < now.start_date)
      .sort((a, b) => b.start_date.localeCompare(a.start_date))[0] : null;
    const classes = new Set(wanted.map((plan) => plan.class_id));
    const before = last ? plans.filter((plan) => plan.term_id === last.id && classes.has(plan.class_id)) : [];
    const [bodies, taught, periods] = await Promise.all([
      fetchRowsByIds<any>([...wanted, ...before].map((plan) => plan.id), (ids) => admin.from('lesson_plans')
        .select('id, school_id, course_id, curriculum_release_id, sessions_per_week, plan_data, classes!lesson_plans_class_id_fkey(name, status, teacher_id), courses!lesson_plans_course_id_fkey(title, program_id), schools!lesson_plans_school_id_fkey(name)').in('id', ids), 20),
      fetchRowsByIds<any>([...wanted, ...before].map((plan) => plan.id), (ids) => admin.from('class_lesson_delivery')
        .select('lesson_plan_id, week_number, session_number, class_session_id').eq('status', 'delivered').in('lesson_plan_id', ids)),
      loadPeriods(admin, [...classes].filter(Boolean) as string[]),
    ]);
    if (bodies.error) throw bodies.error;
    // Without the register of taught weeks the scheme is still right; only the ticks are missing.
    const lessons = new Map<string, any[]>();
    for (const row of taught.data) lessons.set(row.lesson_plan_id, [...(lessons.get(row.lesson_plan_id) ?? []), row]);
    const done = (plan: any) => taughtWeeks(lessons.get(plan.id) ?? [], plan);
const meta = new Map(wanted.map((plan) => [plan.id, plan]));
    const earlier = new Set(before.map((plan) => plan.id));

    // The curriculum editions behind these plans. Staff also see how each class compares with the main one.
    const staff = ['admin', 'teacher'].includes(me.role);
    const rows = bodies.data.filter((row) => !earlier.has(row.id));
    const adoptions = staff && now && schoolIds.length ? (await admin.from('academic_curriculum_adoptions')
      .select('course_id, release_id, effective_term_number').in('school_id', schoolIds).eq('status', 'active')
      .eq('academic_session', now.academic_year).lte('effective_term_number', now.term_number)
      .order('effective_term_number', { ascending: false })).data ?? [] : [];
    const editionIds = [...new Set([...rows.map((row) => row.curriculum_release_id), ...adoptions.map((row: any) => row.release_id)].filter(Boolean))] as string[];
    const editions = new Map<string, any>((await fetchRowsByIds<any>(editionIds, (ids) => admin.from('academic_curriculum_releases')
      .select('id, content, source_curriculum_id').in('id', ids))).data.map((row) => [row.id, row]));
    const mainIds = me.role === 'admin' ? [...new Set([...editions.values()].map((row) => row.source_curriculum_id).filter(Boolean))] as string[] : [];
    const main = new Map<string, any>((await fetchRowsByIds<any>(mainIds, (ids) => admin.from('course_curricula')
      .select('id, content').in('id', ids))).data.map((row) => [row.id, row.content]));

    // A closed class is in the past: its scheme stays under old terms, not beside today's classes.
    const liveTerm = known.get(term ?? '')?.is_current === true;
    const schemes = rows.filter((row) => !(liveTerm && isClosedClass(row.classes))).map((row) => {
      const plan = meta.get(row.id)!;
      const start = plan.term_start ?? known.get(plan.term_id ?? '')?.start_date ?? null;
      const edition = editions.get(row.curriculum_release_id);
      const released = (Array.isArray(edition?.content?.terms) ? edition.content.terms : []).flatMap((item: any) => item?.weeks ?? []);
      const weeks = schemeWeeks(row.plan_data, start, done(row), released);
      const left = fromLastTerm(bodies.data.filter((old) => earlier.has(old.id) && old.course_id === row.course_id
        && before.find((item) => item.id === old.id)?.class_id === plan.class_id)
        .map((old) => ({ id: old.id, planData: old.plan_data, taught: done(old) })), last?.term_label ?? '');
const teaches = me.role === 'admin' || (me.role === 'teacher' && row.classes?.teacher_id === me.id);
      const adopted = editions.get(adoptions.find((item: any) => item.course_id === row.course_id)?.release_id);
      const part = known.has(plan.term_id ?? '') ? partOfPlan(row.plan_data, known.get(plan.term_id!)?.term_number) : 0;
      const scheme: TermScheme & Record<string, unknown> = {
        ...(part && { part }),
        id: row.id, classId: plan.class_id, className: row.classes?.name ?? 'Class', schoolName: row.schools?.name ?? '',
        courseTitle: row.courses?.title ?? '', termLabel: labelOf(keyOf(plan)), weeks,
        ...schemePosition(weeks, start), weeksLeft: weeksLeftInTerm(start, now?.end_date ?? null), learners: learners.get(plan.class_id) ?? [], ...(learnerIds.has(plan.class_id) && { learnerIds: learnerIds.get(plan.class_id) }),
        dates: schemeDates(row.plan_data, weeks), carriedIn: left.carriedIn,
};
      if (!teaches) return { ...scheme, weeks: weeks.map(({ task: _task, page: _page, ...week }) => week), carriedIn: left.carriedIn?.map(({ page: _page, ...item }) => item) };
      const number = Number(now?.term_number) || 0;
      return {
        ...scheme,
        unsettled: left.unsettled,
        staff: {
          lastTerm: last?.id ?? null, courseId: row.course_id ?? null, programId: row.courses?.program_id ?? null,
          office: me.role === 'admin', start: start?.slice(0, 10) ?? null, sessions: lessonsInWeek(row.plan_data, row.sessions_per_week), periods: periods.get(plan.class_id)?.length || 1,
          held: (lessons.get(row.id) ?? []).map((item) => ({ week: item.week_number, session: Number(item.session_number) || 1, classSessionId: item.class_session_id })),
          termStart: now?.start_date ?? null, termEnd: now?.end_date ?? null,
          hasNextTerm: number > 0 && number < 3,
          notes: schemeNotes({
            part, weeks, planReleaseId: row.curriculum_release_id, planTopics: row.plan_data?.weeks ?? [],
            adopted: adopted ? { id: adopted.id, terms: adopted.content?.terms ?? [] } : null,
            main: main.get(adopted?.source_curriculum_id), forOffice: me.role === 'admin' && liveTerm,
          }),
        },
      };
    }).filter((scheme) => scheme.weeks.length > 0)
      .sort((a, b) => a.className.localeCompare(b.className, 'en', { numeric: true }) || a.courseTitle.localeCompare(b.courseTitle));

    return reply({
      data: {
        schools, schoolId: schools.length ? schoolIds[0] ?? null : null,
        terms: keys.map((key) => ({ key, label: labelOf(key) })), term, schemes, wholeSchool, office: me.role === 'admin',
},
    });
  } catch (error) {
    console.error('[term-scheme]', error);
    return reply({ error: 'The scheme of work could not be loaded. Please try again.' }, 500);
  }
}
