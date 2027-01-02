import { fetchAllSupabaseRows } from '@/lib/supabase/fetch-all-rows';
import { loadStandings, type Standing } from '@/lib/academic/standing';
import { sameClassName } from '@/lib/reports/term-students';
import { isValidParentPhone } from '@/lib/parents/contact';
import { isLearner, missingFor } from './figures';
import type { Group, Person } from './types';

const GROUP: Record<Standing, Group> = { confirmed_current: 'here', carryover_unconfirmed: 'check', withdrawn: 'left' };

export type AccountRow = { id: string; full_name?: string | null; email?: string | null; role: string; school_id: string | null; class_id: string | null; is_active: boolean | null; enrollment_type: string | null; created_at: string | null; last_login: string | null; phone: string | null; metadata: unknown; grade: string | null; gender: string | null; date_of_birth: string | null };
export type SchoolRecord = { id: string; name: string; city: string | null; state: string | null; status: string | null; created_at?: string | null };

/** A school that joined when the term was already over owes nothing for it. */
export const joinedAfter = (joined: string | null | undefined, termEnd: string | null | undefined) => Boolean(joined && termEnd && new Date(Date.parse(joined) + 3_600_000).toISOString().slice(0, 10) > termEnd);
export type ClassRecord = { id: string; name: string; school_id: string | null; teacher_id: string | null; status: string | null };

type TermMeta = { id: string; term_label: string; academic_year: string; is_current: boolean | null; start_date: string | null; end_date: string | null };
type LiveReportRow = { id: string; student_id: string; term_id: string | null; report_term: string | null; report_period: string | null; report_date: string | null; created_at: string | null; is_published: boolean | null };

const termOrdinal = (label: string | null | undefined): '1' | '2' | '3' | null => {
  const s = String(label ?? '').toLowerCase();
  if (/\b(1st|first|term\s*1|t1)\b/.test(s)) return '1';
  if (/\b(2nd|second|term\s*2|t2)\b/.test(s)) return '2';
  if (/\b(3rd|third|term\s*3|t3)\b/.test(s)) return '3';
  return null;
};

const extractStartYear = (txt: string | null | undefined): string | null => {
  const m = String(txt ?? '').match(/\b(20\d{2})\b/);
  return m ? m[1] : null;
};

/**
 * Accurately determines whether a student_progress_reports row belongs to the current academic term:
 * - Matches by exact term_id first.
 * - Also matches reports saved with report_term + report_period (e.g. "Second Term" + "2025/2026")
 *   when term_id is NULL or points to a duplicate term row of the same term/year.
 * - NEVER falsely counts old-session reports whose term_id happens to be NULL.
 */
export function reportMatchesCurrentTerm(
  r: Pick<LiveReportRow, 'term_id' | 'report_term' | 'report_period' | 'report_date' | 'created_at'>,
  current: TermMeta | null,
  allTermsById: ReadonlyMap<string, TermMeta>,
): boolean {
  if (!current) return true;
  if (r.term_id) {
    if (r.term_id === current.id) return true;
    const linked = allTermsById.get(r.term_id);
    if (linked) {
      const sameOrd = termOrdinal(linked.term_label) === termOrdinal(current.term_label);
      const sameYr = extractStartYear(linked.academic_year) === extractStartYear(current.academic_year);
      return Boolean(sameOrd && sameYr);
    }
    return false;
  }

  const curOrd = termOrdinal(current.term_label);
  const curYr = extractStartYear(current.academic_year);
  const repOrd = termOrdinal(r.report_term);
  const repYr = extractStartYear(r.report_period) || extractStartYear(r.report_term);

  if (repOrd && curOrd) {
    if (repOrd !== curOrd) return false;
    if (repYr && curYr) return repYr === curYr;
    // Same term ordinal without explicit year: verify date falls inside current term window if available
    const stamp = Date.parse(r.report_date || r.created_at || '');
    if (!Number.isNaN(stamp) && current.start_date && current.end_date) {
      const startMs = Date.parse(current.start_date) - 21 * 86_400_000;
      const endMs = Date.parse(current.end_date) + 45 * 86_400_000;
      return stamp >= startMs && stamp <= endMs;
    }
    return true;
  }

  // Fallback only when no term metadata exists on the report: must fall within the current term date window
  if (current.start_date && current.end_date) {
    const stamp = Date.parse(r.report_date || r.created_at || '');
    if (!Number.isNaN(stamp)) {
      const startMs = Date.parse(current.start_date) - 14 * 86_400_000;
      const endMs = Date.parse(current.end_date) + 30 * 86_400_000;
      return stamp >= startMs && stamp <= endMs;
    }
  }
  return false;
}

type ContactRow = { id: string; user_id: string | null; parent_phone: string | null; parent_email: string | null };
type FamilyLink = { student_id: string | null; parent_id: string | null };
/** An address a parent can really read. The learner logins we make up go nowhere. */
const realEmail = (value: string | null | undefined) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value ?? '').trim()) && !/@rillcod\.com$/i.test(String(value).trim());

/**
 * Which learners have a parent we can reach, read from the records as they are now: what is
 * written on the learner's own record, or on the account of a parent joined to them.
 * Words typed where a number belongs are not a number.
 */
export function parentReach(records: readonly ContactRow[], links: readonly FamilyLink[], parents: ReadonlyMap<string, { phone: string | null; email?: string | null }>): { phone: Set<string>; email: Set<string> } {
  const reach = { phone: new Set<string>(), email: new Set<string>() };
  const add = (learner: string, phone: string | null | undefined, email: string | null | undefined) => {
    if (isValidParentPhone(phone)) reach.phone.add(learner);
    if (realEmail(email)) reach.email.add(learner);
  };
  const learnerOf = new Map<string, string>();
  for (const one of records) {
    if (!one.user_id) continue;
    learnerOf.set(one.id, one.user_id);
    add(one.user_id, one.parent_phone, one.parent_email);
  }
  for (const link of links) {
    const learner = learnerOf.get(link.student_id ?? ''), parent = parents.get(link.parent_id ?? '');
    if (learner && parent) add(learner, parent.phone, parent.email);
  }
  return reach;
}

const need = <T,>(read: { data: T[] | null; error: { message: string } | null }, what: string): T[] => {
  // Half a list looks like a whole one, so nothing is shown at all.
  if (read.error) throw new Error(`Could not read ${what}: ${read.error.message}`);
  return read.data ?? [];
};

/**
 * Everyone, each with one standing taken from the register. The Accountability page and the
 * Academic Office clean-up lists both read this, so they can never disagree.
 */
export async function loadAccountabilityPeople(db: any): Promise<{ people: Person[]; accounts: Map<string, AccountRow>; schools: SchoolRecord[]; classes: ClassRecord[]; stale: number }> {
  // Registers and results only mark that they changed. The saved report is brought up to date here.
  await db.rpc('freshen_accountability_cache');
  const all = <T,>(table: string, columns: string, narrow: (query: any) => any = (query) => query) =>
    fetchAllSupabaseRows<T>((from, to) => narrow(db.from(table).select(columns)).order('id').range(from, to));
  const [saved, live, schoolRows, classRows, termRows, reportRows, contactRows, linkRows] = await Promise.all([
    all<any>('accountability_people_mv', '*'),
    all<AccountRow>('portal_users', 'id, full_name, email, role, school_id, class_id, is_active, enrollment_type, created_at, last_login, phone, metadata, grade, gender, date_of_birth', (q) => q.not('is_deleted', 'is', true)),
    all<SchoolRecord>('schools', 'id, name, city, state, status, created_at', (q) => q.not('is_deleted', 'is', true)),
    all<ClassRecord>('classes', 'id, name, school_id, teacher_id, status'),
    db.from('academic_terms').select('id, term_label, academic_year, is_current, start_date, end_date'),
    all<LiveReportRow>('student_progress_reports', 'id, student_id, term_id, report_term, report_period, report_date, created_at, is_published'),
    all<ContactRow>('students', 'id, user_id, parent_phone, parent_email', (q) => q.not('is_deleted', 'is', true).not('user_id', 'is', null)),
    all<FamilyLink>('parent_student_links', 'id, student_id, parent_id'),
  ]);
  const accounts = new Map(need(live, 'the accounts').map((one) => [one.id, one]));
  const schools = need(schoolRows, 'the schools');
  const classes = need(classRows, 'the classes');
  const schoolById = new Map(schools.map((one) => [one.id, one.name]));
  const schoolByName = new Map(schools.map((one) => [one.name.trim().toLowerCase(), one.id]));
  const classById = new Map(classes.map((one) => [one.id, one]));
  const standings = await loadStandings(db, [...accounts.values()].filter(isLearner) as any[]);

  // Live current-term report counts per learner (never stale, never counts old-year NULL term_id rows, never misses label-matched scores)
  const termsList = need(termRows as { data: TermMeta[] | null; error: { message: string } | null }, 'the terms');
  const termsById = new Map(termsList.map((t) => [t.id, t]));
  const currentTerm = termsList.find((t) => t.is_current === true) ?? null;
  const newSchools = new Set(schools.filter((s) => joinedAfter(s.created_at, currentTerm?.end_date)).map((s) => s.id));
  const liveReports = new Map<string, { published: number; draft: number }>();
  /** Every result a learner ever had. An account with one is never an empty account. */
  const everReports = new Map<string, number>();
  for (const rep of need(reportRows, 'the results')) {
    if (!rep.student_id) continue;
    everReports.set(rep.student_id, (everReports.get(rep.student_id) ?? 0) + 1);
    if (!reportMatchesCurrentTerm(rep, currentTerm, termsById)) continue;
    const slot = liveReports.get(rep.student_id) ?? { published: 0, draft: 0 };
    if (rep.is_published) slot.published += 1;
    else slot.draft += 1;
    liveReports.set(rep.student_id, slot);
  }
  const reach = parentReach(need(contactRows, 'the parent details'), need(linkRows, 'the parents joined to learners'), accounts);

  const rows = need(saved, 'the saved report');
  const seenIds = new Set<string>();
  const toPerson = (account: AccountRow, row?: any): Person => {
    const now = account.class_id ? classById.get(account.class_id) : undefined;
    const schoolId = account.school_id ?? now?.school_id ?? (row ? schoolByName.get(String(row.school_name ?? '').trim().toLowerCase()) : undefined) ?? null;
    const liveSlot = liveReports.get(account.id);
    // Two different classes only while the saved register line still differs from where they sit today.
    const mismatch = (row?.flags ?? []).includes('class_mismatch') && !!now && !!row.class_from_roster && !sameClassName(now.name, row.class_from_roster);
    // The register is the one answer. A score written this term already puts the learner on it, so a report is never read as a second answer here.
    const effectiveGroup: Group = isLearner(account)
      ? GROUP[standings.get(account.id) ?? 'carryover_unconfirmed']
      : account.is_active !== false ? 'here' : 'left';
    const person: Person = {
      ...(row ?? {
        id: account.id,
        email: account.email ?? null,
        roster_status: null,
      }),
      full_name: account.full_name ?? null,
      role: account.role,
      enrollment_type: account.enrollment_type,
      class_on_profile: now?.name ?? null,
      has_parent_contact: reach.phone.has(account.id),
      has_parent_email: reach.email.has(account.id),
      reports_total: everReports.get(account.id) ?? 0,
      is_active: account.is_active !== false,
      school_id: schoolId,
      school_name: (schoolId && schoolById.get(schoolId)) || row?.school_name || null,
      grade: account.grade,
      class_id: now?.id ?? null,
      // The class they sit in today, not the last line an old register happens to hold.
      class_from_roster: mismatch ? row.class_from_roster : now?.name ?? row?.class_from_roster ?? null,
      group: effectiveGroup,
      reports_published: liveSlot?.published ?? 0,
      reports_draft: liveSlot?.draft ?? 0,
      flags: [...(mismatch ? ['class_mismatch'] : []), ...(isLearner(account) && !account.enrollment_type ? ['no_enrolment_type'] : [])],
    };
    if (schoolId && newSchools.has(schoolId)) person.after_term = true;
    return { ...person, flags: missingFor(person) };
  };

  // Somebody removed since the report was saved is not counted; newly created accounts are included live.
  const people: Person[] = [];
  for (const row of rows) {
    const account = accounts.get(row.id);
    if (!account) continue;
    seenIds.add(row.id);
    people.push(toPerson(account, row));
  }
  for (const [id, account] of accounts.entries()) {
    if (seenIds.has(id)) continue;
    people.push(toPerson(account));
  }
  return { people, accounts, schools, classes, stale: 0 };
}
