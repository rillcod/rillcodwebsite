import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { getParentLinkScope } from '@/lib/parents/links';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { isClosedClass } from '@/lib/classes/naming';
import { schemePosition, schemeWeeks, type TermScheme } from '@/lib/academic/term-scheme';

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

    let schoolIds: string[] = [];
    let classIds: string[] = [];
    const learners = new Map<string, string[]>();
    if (me.role === 'student') {
      if (me.class_id) classIds = [me.class_id];
      if (me.school_id) schoolIds = [me.school_id];
    } else if (me.role === 'parent') {
      const scope = await getParentLinkScope(admin, { id: me.id, email: me.email });
      const { data: children, error } = await fetchRowsByIds<any>(scope.studentUserIds, (ids) =>
        admin.from('portal_users').select('id, full_name, class_id, school_id').in('id', ids));
      if (error) throw error;
      for (const child of children) {
        if (child.class_id) learners.set(child.class_id, [...(learners.get(child.class_id) ?? []), child.full_name]);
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
      const chosen = schools.find((school) => school.id === askedSchool) ?? (me.role === 'teacher' || schools.length === 1 ? schools[0] : undefined);
      schoolIds = chosen ? [chosen.id] : [];
      if (!chosen) return reply({ data: { schools, schoolId: null, terms: [], term: null, schemes: [], wholeSchool: false } });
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
    if (!plans.length) {
      // No class yet, or its plan is not out: the school's schemes still show the way.
      plans = await plansFor('school_id', schoolIds);
      wholeSchool = true;
    }

    const { data: termRows, error: termError } = await admin.from('academic_terms')
      .select('id, academic_year, term_label, start_date, is_current').order('start_date', { ascending: false });
    if (termError) throw termError;
    const known = new Map<string, any>((termRows ?? []).map((term: any) => [term.id, term]));
    const keyOf = (plan: PlanRow) => (plan.term_id && known.has(plan.term_id) ? plan.term_id : `other:${plan.term?.trim() || 'Programme'}`);
    const labelOf = (key: string) => (known.has(key) ? `${known.get(key).term_label} ${known.get(key).academic_year}` : key.slice(6));
    const keys = [...new Set(plans.map(keyOf))].sort((a, b) =>
      String(known.get(b)?.start_date ?? '').localeCompare(String(known.get(a)?.start_date ?? '')));
    const term = keys.find((key) => key === askedTerm) ?? keys.find((key) => known.get(key)?.is_current) ?? keys[0] ?? null;

    const wanted = plans.filter((plan) => keyOf(plan) === term);
    const [bodies, taught] = await Promise.all([
      fetchRowsByIds<any>(wanted.map((plan) => plan.id), (ids) => admin.from('lesson_plans')
        .select('id, plan_data, classes!lesson_plans_class_id_fkey(name, status), courses!lesson_plans_course_id_fkey(title), schools!lesson_plans_school_id_fkey(name)').in('id', ids), 20),
      fetchRowsByIds<any>(wanted.map((plan) => plan.id), (ids) => admin.from('curriculum_week_tracking')
        .select('lesson_plan_id, week_number').eq('status', 'completed').in('lesson_plan_id', ids)),
    ]);
    if (bodies.error) throw bodies.error;
    // Without the register of taught weeks the scheme is still right; only the ticks are missing.
    const done = new Map<string, number[]>();
    for (const row of taught.data) done.set(row.lesson_plan_id, [...(done.get(row.lesson_plan_id) ?? []), row.week_number]);
    const meta = new Map(wanted.map((plan) => [plan.id, plan]));

    // A closed class is in the past: its scheme stays under old terms, not beside today's classes.
    const liveTerm = known.get(term ?? '')?.is_current === true;
    const schemes = bodies.data.filter((row) => !(liveTerm && isClosedClass(row.classes))).map((row): TermScheme & { learners: string[] } => {
      const plan = meta.get(row.id)!;
      const start = plan.term_start ?? known.get(plan.term_id ?? '')?.start_date ?? null;
      const weeks = schemeWeeks(row.plan_data, start, done.get(row.id));
      return {
        id: row.id, classId: plan.class_id, className: row.classes?.name ?? 'Class', schoolName: row.schools?.name ?? '',
        courseTitle: row.courses?.title ?? '', termLabel: labelOf(keyOf(plan)), weeks,
        ...schemePosition(weeks, start), learners: learners.get(plan.class_id) ?? [],
      };
    }).filter((scheme) => scheme.weeks.length > 0)
      .sort((a, b) => a.className.localeCompare(b.className, 'en', { numeric: true }) || a.courseTitle.localeCompare(b.courseTitle));

    return reply({
      data: {
        schools, schoolId: schools.length ? schoolIds[0] ?? null : null,
        terms: keys.map((key) => ({ key, label: labelOf(key) })), term, schemes, wholeSchool,
      },
    });
  } catch (error) {
    console.error('[term-scheme]', error);
    return reply({ error: 'The scheme of work could not be loaded. Please try again.' }, 500);
  }
}
