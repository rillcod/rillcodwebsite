import { allRows } from '@/lib/supabase/fetch-all-rows';
import { buildReleaseHref } from '@/lib/curriculum/href';
import { calendarOrder, openTerm } from '@/lib/academic/school-terms';
import { schemeOverview } from '@/lib/server/scheme-overview';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';

type Adoption = {
  school_id: string; course_id: string; release_id: string; academic_session: string | null;
  effective_term_number: number; adopted_by: string; status: string; release?: { status?: string } | { status?: string }[] | null;
};
const live = (row: Adoption) => row.status === 'active' && (Array.isArray(row.release) ? row.release[0] : row.release)?.status === 'published';

/**
 * A release goes to every approved school, but a school approved afterwards was never given it.
 * Only what most schools already use is passed on, and a school with any record of its own for
 * that course and session is left alone, whatever that record says.
 */
export function schoolsToCatchUp(approved: readonly string[], adoptions: readonly Adoption[], sessions: ReadonlySet<string>) {
  const known = new Set(adoptions.map((row) => `${row.school_id}|${row.course_id}|${row.academic_session}`));
  const groups = new Map<string, Adoption[]>();
  for (const row of adoptions) {
    if (!live(row) || !row.academic_session || !sessions.has(row.academic_session) || !approved.includes(row.school_id)) continue;
    const key = [row.course_id, row.academic_session, row.effective_term_number, row.release_id].join('|');
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()].filter((rows) => rows.length * 2 > approved.length).flatMap((rows) => approved
    .filter((school) => !known.has(`${school}|${rows[0].course_id}|${rows[0].academic_session}`))
    .map((school) => ({
      school_id: school, course_id: rows[0].course_id, release_id: rows[0].release_id, academic_session: rows[0].academic_session,
      effective_term_number: rows[0].effective_term_number, status: 'active', auto_update: true, adopted_by: rows[0].adopted_by,
    })));
}

/** Give newly approved schools the curriculum every other school already has. */
export async function catchUpNewSchools(db: any, today = schoolCalendarDate(new Date())): Promise<number> {
  const [schools, adoptions, terms] = await Promise.all([
    allRows<any>(db.from('schools').select('id').eq('status', 'approved')),
    allRows<any>(db.from('academic_curriculum_adoptions')
      .select('id, school_id, course_id, release_id, academic_session, effective_term_number, adopted_by, status, release:academic_curriculum_releases!academic_curriculum_adoptions_release_id_fkey(status)')),
    db.from('academic_terms').select('id, academic_year, end_date'),
  ]);
  const failed = schools.error ?? adoptions.error ?? terms.error;
  if (failed) throw new Error(`New schools could not be given their curriculum: ${failed.message}`);
  const sessions = new Set<string>((terms.data ?? []).filter((row: any) => row.end_date && row.end_date >= today).map((row: any) => row.academic_year));
  const rows = schoolsToCatchUp((schools.data ?? []).map((row: any) => row.id), adoptions.data ?? [], sessions);
  if (!rows.length) return 0;
  const { error } = await db.from('academic_curriculum_adoptions')
    .upsert(rows, { onConflict: 'school_id,course_id,academic_session,effective_term_number', ignoreDuplicates: true });
  if (error) throw new Error(`New schools could not be given their curriculum: ${error.message}`);
  return new Set(rows.map((row) => row.school_id)).size;
}

const REMIND_DAYS = 21;

/** Tell the office once, three weeks before a term, that a course has nothing released for it. */
export async function remindOfficeToRelease(db: any, today = schoolCalendarDate(new Date()), handled: ReadonlySet<string> = new Set()): Promise<number> {
  const { data: terms, error } = await db.from('academic_terms').select('id, academic_year, term_label, term_number, start_date, end_date');
  if (error) throw new Error(error.message);
  const next = calendarOrder<any>(terms ?? []).find((term) => term.start_date > today);
  if (!next || openTerm([next], today) || (Date.parse(next.start_date) - Date.parse(today)) / 86_400_000 > REMIND_DAYS) return 0;
  const { nextTerm } = await schemeOverview(db);
  const gaps = nextTerm?.gaps ?? [];
  if (!nextTerm || !gaps.length || nextTerm.starts !== next.start_date) return 0;
  const { data: office, error: officeError } = await db.from('portal_users').select('id').eq('role', 'admin').eq('is_active', true).or('is_deleted.is.null,is_deleted.eq.false');
  if (officeError) throw new Error(officeError.message);
  let sent = 0;
  for (const gap of gaps) {
    // Going out by itself, or the office was already told what stops it.
    if (handled.has(gap.courseId)) continue;
    const title = `${gap.courseTitle}: release ${nextTerm.label} ${next.academic_year}`;
    const { data: already, error: readError } = await db.from('notifications').select('id').eq('title', title).limit(1);
    if (readError) throw new Error(readError.message);
    if (already?.length || !office?.length) continue;
    const { error: sendError } = await db.from('notifications').insert(office.map((person: any) => ({
      user_id: person.id, title, type: 'warning', is_read: false, action_url: buildReleaseHref({ courseId: gap.courseId }),
      message: gap.newer ? `${gap.newer} ${gap.newer === 1 ? 'topic is' : 'topics are'} newer on the curriculum page than the ones ${gap.classes} ${gap.classes === 1 ? 'class' : 'classes'} will get for ${nextTerm.label}. Release them if you want classes to use the new ones.` : `${gap.classes} ${gap.classes === 1 ? 'class has' : 'classes have'} no ${nextTerm.label} topics yet. Release them before the term starts and the classes are set up by themselves.`,
    })));
    if (sendError) throw new Error(sendError.message);
    sent += 1;
  }
  return sent;
}
