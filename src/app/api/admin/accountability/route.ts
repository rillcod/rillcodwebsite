import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import type { Database } from '@/types/supabase';
import { roleHasCapability } from '@/lib/auth/capabilities';
import { fetchAllSupabaseRows } from '@/lib/supabase/fetch-all-rows';
import { logAudit } from '@/lib/audit/log';
import { roughBirthday } from '@/lib/students/learner-details';
import { readRules } from '@/lib/config/platform-rules';
import { countClasses, countFigures, countSchools, countTeachers, inGroup, pileDrafts } from '@/lib/accountability/figures';
import { loadAccountabilityPeople } from '@/lib/accountability/load-people';
import { loadLastReminders, loadLastSeen, loadSystemState, loadWeek, type SystemState, type Week } from '@/lib/accountability/week';
import type { Coverage } from '@/lib/accountability/types';

/**
 * Everything the Accountability page shows: who is here this session, and what is still waiting.
 * One list of people is read once, and every figure is counted from it.
 *
 * Refresh: POST /api/admin/accountability -> refresh_accountability_cache().
 */

export const dynamic = 'force-dynamic';

const RPC_TIMEOUT_MS = 60_000;

function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      'Server misconfiguration: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set.',
    );
  }
  return createClient<Database>(url, key);
}

function timeout(ms: number): Promise<never> {
  return new Promise((_, reject) =>
    setTimeout(() => reject(new Error(`Database query timed out after ${ms / 1000}s`)), ms),
  );
}

async function accountabilityActor(): Promise<{ actorId: string | null; error: NextResponse | null }> {
  const supabase = await createServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return { actorId: null, error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  const { data: caller } = await supabase
    .from('portal_users')
    .select('id, role')
    .eq('id', user.id)
    .maybeSingle();
  if (!roleHasCapability(caller?.role, 'view_accountability')) {
    return { actorId: null, error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }
  return { actorId: user.id, error: null };
}

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } };

export async function GET() {
  const actor = await accountabilityActor();
  if (actor.error) return actor.error;

  let db: ReturnType<typeof adminClient>;
  try {
    db = adminClient();
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Server misconfiguration' },
      { status: 500 },
    );
  }

  let found: Awaited<ReturnType<typeof loadAccountabilityPeople>>;
  let coverageRes: Awaited<ReturnType<typeof db.rpc>>;
  let settingsRes: { data: { value?: string | null } | null; error: { message: string } | null };
  let termsRes: { data: Array<{ id: string; term_label: string; academic_year: string; is_current: boolean | null; start_date: string | null; end_date: string | null }> | null; error: { message: string } | null };
  let draftsRes: { data: any[] | null; error: { message: string } | null };
  let recordsRes: { data: Array<{ user_id: string; gender: string | null; date_of_birth: string | null }> | null; error: { message: string } | null };
  try {
    [found, coverageRes, settingsRes, termsRes, draftsRes, recordsRes] = await Promise.race([
      Promise.all([
        loadAccountabilityPeople(db),
        db.rpc('get_academic_coverage' as never),
        db.from('app_settings').select('value').eq('key', 'lms.ops.permissions').maybeSingle(),
        db.from('academic_terms').select('id, term_label, academic_year, is_current, start_date, end_date'),
        fetchAllSupabaseRows<any>((from, to) =>
          db.from('student_progress_reports').select('id, student_id, teacher_id, instructor_name, course_name, term_id, created_at')
            .not('is_published', 'is', true).order('id').range(from, to)),
        fetchAllSupabaseRows<{ user_id: string; gender: string | null; date_of_birth: string | null }>((from, to) =>
          db.from('students').select('id, user_id, gender, date_of_birth').not('user_id', 'is', null).order('id').range(from, to) as any),
      ]),
      timeout(RPC_TIMEOUT_MS),
    ]);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Database query failed' },
      { status: 500 },
    );
  }

  const { people, accounts } = found;
  const teacherName = new Map(people.filter((p) => ['teacher', 'admin'].includes(String(p.role).toLowerCase())).map((p) => [p.id, p.full_name || p.email || 'Teacher']));
  const classes = countClasses(people, found.classes, new Map(found.schools.map((s) => [s.id, s.name])), teacherName);
  const schools = countSchools(people, found.schools, classes);

  // What is still blank on this session's learners, so the office can see where to ask.
  const blank = { gender: 0, birthday: 0, contact: 0 };
  const here = inGroup(people, 'here');
  const recordOf = new Map((recordsRes.data ?? []).map((r) => [r.user_id, r]));
  for (const p of here) {
    const account = accounts.get(p.id);
    const record = recordOf.get(p.id);
    if (!String(account?.gender ?? record?.gender ?? '').trim()) blank.gender += 1;
    if (roughBirthday(account?.date_of_birth) && roughBirthday(record?.date_of_birth)) blank.birthday += 1;
    if (!p.has_parent_contact && !p.has_parent_email) blank.contact += 1;
  }

  const warnings: string[] = [];
  if (coverageRes.error) warnings.push(`The term could not be read: ${coverageRes.error.message}`);
  if (draftsRes.error || termsRes.error) warnings.push(`Results waiting to be published could not be listed: ${(draftsRes.error ?? termsRes.error)?.message}`);
  if (recordsRes.error) warnings.push(`Learner records could not be read: ${recordsRes.error.message}`);
  if (settingsRes.error) warnings.push('The settings could not be read, so nothing is corrected by itself.');
  if (found.stale > 0) warnings.push(`${found.stale} new account${found.stale === 1 ? ' is' : 's are'} not counted yet. Press Refresh to count ${found.stale === 1 ? 'it' : 'them'}.`);
  const nameOf = new Map(people.map((p) => [p.id, p.full_name || p.email || 'Somebody']));
  const teaching = [...accounts.values()].filter((a) => a.role === 'teacher');
  const [week, system, seen, reminded] = await Promise.all([
    loadWeek(db, nameOf, termsRes.data ?? [], new Map(found.schools.map((s) => [s.id, s.name]))).catch((e: Error): Week | null => { warnings.push(`The last 7 days could not be read: ${e.message}`); return null; }),
    loadSystemState(db).catch((e: Error): SystemState | null => { warnings.push(`The automatic jobs could not be checked: ${e.message}`); return null; }),
    loadLastSeen(db, teaching),
    loadLastReminders(db, teaching.map((a) => a.id)).catch((e: Error) => { warnings.push(`Reminders already sent could not be read: ${e.message}`); return new Map<string, string>(); }),
  ]);
  const coverage = (coverageRes.data ?? null) as Coverage | null;
  const terms = new Map((termsRes.data ?? []).map((t) => [t.id, { label: `${t.term_label} ${t.academic_year}`, current: t.is_current === true }]));

  return NextResponse.json(
    {
      coverage: coverage && {
        generated_at: coverage.generated_at,
        term_context: coverage.term_context,
      },
      people,
      totals: countFigures(people),
      schools,
      classes,
      teachers: countTeachers(classes, seen, Date.now(), new Map(teaching.map((a) => [a.id, a.phone])), reminded),
      week,
      system,
      drafts: draftsRes.error || termsRes.error ? null : pileDrafts(draftsRes.data ?? [], terms, teacherName, new Map(people.map((p) => [p.id, p.group]))),
      records: recordsRes.error ? null : { learners: here.length, blank },
      warnings,
      automation: {
        auto_fix_class_mismatch: !settingsRes.error && readRules('lms.ops.permissions', settingsRes.data?.value).accountability_auto_fix_class_mismatch,
      },
    },
    NO_STORE,
  );
}

export async function POST() {
  const actor = await accountabilityActor();
  if (actor.error) return actor.error;

  let db: ReturnType<typeof adminClient>;
  try {
    db = adminClient();
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Server misconfiguration' },
      { status: 500 },
    );
  }

  let refreshRes: Awaited<ReturnType<typeof db.rpc>>;
  try {
    [refreshRes] = await Promise.race([
      Promise.all([db.rpc('refresh_accountability_cache' as never)]),
      timeout(RPC_TIMEOUT_MS),
    ]);
  } catch (e) {
    await logAudit(db as any, {
      action: 'refresh_accountability_cache_failed', actorId: actor.actorId,
      resourceType: 'accountability_cache',
      newValue: e instanceof Error ? e.message : 'Refresh timed out',
    });
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Refresh timed out' },
      { status: 500 },
    );
  }

  if (refreshRes.error) {
    await logAudit(db as any, {
      action: 'refresh_accountability_cache_failed', actorId: actor.actorId,
      resourceType: 'accountability_cache', newValue: refreshRes.error.message,
    });
    return NextResponse.json({ error: refreshRes.error.message }, { status: 500 });
  }

  await logAudit(db as any, {
    action: 'refresh_accountability_cache', actorId: actor.actorId,
    resourceType: 'accountability_cache',
    newValue: 'Refreshed the central administrative accountability census',
    newValues: { refreshed_at: refreshRes.data },
  });

  return NextResponse.json({ refreshed_at: refreshRes.data }, NO_STORE);
}
