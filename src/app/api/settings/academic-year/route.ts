import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { academicYearInForce, getCurrentAcademicYear, liveAcademicSession } from '@/lib/reports/academic-period';
import { readTermStarts } from '@/lib/server/term-starts';
import { logAudit } from '@/lib/audit/log';

export const dynamic = 'force-dynamic';

function defaultAcademicYear(): string {
  return getCurrentAcademicYear();
}

const TERM_LABELS: Record<number, string> = {
  1: 'First Term',
  2: 'Second Term',
  3: 'Third Term',
};

function normalizeTermCalendar(raw: any) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    term1: { start: raw.term1?.start || '', end: raw.term1?.end || '' },
    term2: { start: raw.term2?.start || '', end: raw.term2?.end || '' },
    term3: { start: raw.term3?.start || '', end: raw.term3?.end || '' },
  };
}

/** A date box left empty keeps the date on record: a term with no start never begins. */
async function upsertCanonicalTerms(admin: any, academicYear: string, termCalendar?: Record<string, any> | null) {
  const { data: saved, error: readError } = await admin
    .from('academic_terms').select('term_number, start_date, end_date').eq('academic_year', academicYear);
  if (readError) return { error: readError };
  const first = Number(academicYear.slice(0, 4));
  const usual: Record<number, [string, string]> = {
    1: [`${first}-09-01`, `${first}-12-20`],
    2: [`${first + 1}-01-08`, `${first + 1}-04-15`],
    3: [`${first + 1}-04-30`, `${first + 1}-08-05`],
  };
  const rows = [1, 2, 3].map((termNumber) => {
    const dates = termCalendar?.[`term${termNumber}`] ?? {};
    const before = (saved ?? []).find((row: any) => row.term_number === termNumber);
    return {
      academic_year: academicYear,
      term_number: termNumber,
      term_label: TERM_LABELS[termNumber],
      start_date: dates.start || before?.start_date || usual[termNumber][0],
      end_date: dates.end || before?.end_date || usual[termNumber][1],
      updated_at: new Date().toISOString(),
    };
  });
  return admin.from('academic_terms').upsert(rows, { onConflict: 'academic_year,term_number' });
}

/** The settings table keeps text, so a saved calendar comes back as a string. */
function readCalendar(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object') return value as Record<string, unknown>;
  try { return value ? JSON.parse(String(value)) : null; } catch { return null; }
}

// GET /api/settings/academic-year?school_id=uuid (optional)
// Returns { platform, school, effective, term_calendar, terms, current_term }
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const admin = createAdminClient() as any;
  const url = new URL(req.url);
  const schoolId = url.searchParams.get('school_id');

  // Platform default academic year
  const { data: platformRow } = await admin
    .from('app_settings')
    .select('value')
    .eq('key', 'academic_year')
    .maybeSingle();
  const platform = academicYearInForce(platformRow?.value);

  // School override academic year
  let school: string | null = null;
  if (schoolId) {
    const { data: schoolRow } = await admin
      .from('app_settings')
      .select('value')
      .eq('key', `academic_year_school_${schoolId}`)
      .maybeSingle();
    school = schoolRow?.value ? academicYearInForce(schoolRow.value) : null;
  }

  // Term calendar — school override first, then platform default
  let termCalendar: Record<string, unknown> | null = null;
  if (schoolId) {
    const { data: tcRow } = await admin
      .from('app_settings')
      .select('value')
      .eq('key', `term_calendar_school_${schoolId}`)
      .maybeSingle();
    termCalendar = readCalendar(tcRow?.value);
  }
  const effective = school ?? platform;
  // Self-heal: keep is_current aligned with calendar live session (year + term).
  // The query builder is a thenable, not a Promise, so it has no .catch — the
  // error comes back on the result and a failure here must not fail the read.
  const { error: syncError } = await admin.rpc('sync_academic_terms_is_current');
  if (syncError) {
    console.warn('sync_academic_terms_is_current failed:', syncError.message);
  }

  const { data: terms } = await admin
    .from('academic_terms')
    .select('id, academic_year, term_number, term_label, start_date, end_date, is_current')
    .order('academic_year', { ascending: false })
    .order('term_number', { ascending: false });
  const live = liveAcademicSession();
  const currentTerm =
    (terms ?? []).find(
      (term: any) =>
        term.academic_year === live.periodLabel
        && term.term_label === live.termLabel,
    )
    ?? (terms ?? []).find((term: any) => term.is_current)
    ?? null;

  // The dates on record are the platform's calendar; there is no second copy.
  if (!termCalendar) {
    termCalendar = Object.fromEntries((terms ?? [])
      .filter((term: any) => term.academic_year === effective)
      .map((term: any) => [`term${term.term_number}`, { start: term.start_date, end: term.end_date }]));
  }

  return NextResponse.json({
    platform,
    school,
    effective,
    term_calendar: termCalendar,
    terms: terms ?? [],
    current_term: currentTerm,
  });
}

// PATCH /api/settings/academic-year
// Body: { year?: "2025/2026", term_calendar?: {...}, school_id?: "uuid" }
// The term in force follows the start dates, so there is no "set the current term".
export async function PATCH(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const admin = createAdminClient() as any;
  const { data: profile } = await admin
    .from('portal_users')
    .select('role, school_id')
    .eq('id', user.id)
    .single();

  if (!profile || !['admin', 'teacher', 'school'].includes(profile.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = await req.json();
  const { year, school_id, term_calendar } = body;

  const isSchoolLevel = !!school_id;

  // Auth check for school-level writes
  if (isSchoolLevel && profile.role === 'teacher') {
    const { getTeacherSchoolIds } = await import('@/lib/auth-utils');
    const sids = await getTeacherSchoolIds(user.id, profile.school_id);
    if (!sids.includes(school_id)) {
      return NextResponse.json({ error: 'You can only set settings for your own schools' }, { status: 403 });
    }
  } else if (isSchoolLevel && profile.role === 'school' && profile.school_id !== school_id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  } else if (!isSchoolLevel && profile.role !== 'admin') {
    return NextResponse.json({ error: 'Only admins can set platform-wide settings' }, { status: 403 });
  }

  const ops: Promise<unknown>[] = [];

  // Save academic year
  if (year) {
    if (!/^\d{4}\/\d{4}$/.test(year)) {
      return NextResponse.json({ error: 'year must be in format YYYY/YYYY' }, { status: 400 });
    }
    // Writing next year's dates must not start next year today.
    if (!term_calendar) {
      const yearKey = isSchoolLevel ? `academic_year_school_${school_id}` : 'academic_year';
      ops.push(admin.from('app_settings').upsert({ key: yearKey, value: year, updated_at: new Date().toISOString() }, { onConflict: 'key' }));
    }
  }

  // Save term calendar
  if (term_calendar && typeof term_calendar === 'object') {
    const normalized = normalizeTermCalendar(term_calendar);
    if (isSchoolLevel) {
      ops.push(admin.from('app_settings').upsert({ key: `term_calendar_school_${school_id}`, value: JSON.stringify(normalized), updated_at: new Date().toISOString() }, { onConflict: 'key' }));
    }
    if (year) {
      // One school's own dates never move the term for every other school.
      ops.push(upsertCanonicalTerms(admin, year, isSchoolLevel ? null : normalized));
    }
  } else if (year) {
    ops.push(upsertCanonicalTerms(admin, year, null));
  }

  if (ops.length === 0) return NextResponse.json({ error: 'Nothing to save' }, { status: 400 });

  const results = await Promise.all(ops);
  const err = results.find((r: any) => r?.error);
  if (err) return NextResponse.json({ error: (err as any).error.message }, { status: 500 });

  await readTermStarts();
  await logAudit(admin, {
    action: 'academic_year_updated',
    actorId: user.id,
    resourceType: 'academic_settings',
    resourceId: school_id ? String(school_id) : 'platform',
    tableName: 'app_settings',
    newValue: [year ? `Year ${year}` : null, term_calendar ? 'Updated term calendar' : null].filter(Boolean).join(' · ') || 'Updated academic settings',
    newValues: {
      summary: `Updated ${isSchoolLevel ? 'school' : 'platform'} academic year/term settings${year ? ` (${year})` : ''}`,
      scope: isSchoolLevel ? 'school' : 'platform',
      year: year ?? null,
      updated_calendar: Boolean(term_calendar),
    },
    request: req,
  });

  return NextResponse.json({ success: true });
}
