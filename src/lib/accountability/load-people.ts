import { fetchAllSupabaseRows } from '@/lib/supabase/fetch-all-rows';
import { loadStandings, type Standing } from '@/lib/academic/standing';
import { isLearner, missingFor } from './figures';
import type { Group, Person } from './types';

const GROUP: Record<Standing, Group> = { confirmed_current: 'here', carryover_unconfirmed: 'check', withdrawn: 'left' };

export type AccountRow = { id: string; role: string; school_id: string | null; class_id: string | null; is_active: boolean | null; enrollment_type: string | null; created_at: string | null; last_login: string | null; phone: string | null; metadata: unknown; grade: string | null; gender: string | null; date_of_birth: string | null };
export type SchoolRecord = { id: string; name: string; city: string | null; state: string | null; status: string | null };
export type ClassRecord = { id: string; name: string; school_id: string | null; teacher_id: string | null; status: string | null };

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
  const [saved, live, schoolRows, classRows] = await Promise.all([
    all<any>('accountability_people_mv', '*'),
    all<AccountRow>('portal_users', 'id, role, school_id, class_id, is_active, enrollment_type, created_at, last_login, phone, metadata, grade, gender, date_of_birth', (q) => q.not('is_deleted', 'is', true)),
    all<SchoolRecord>('schools', 'id, name, city, state, status', (q) => q.not('is_deleted', 'is', true)),
    all<ClassRecord>('classes', 'id, name, school_id, teacher_id, status'),
  ]);
  const accounts = new Map(need(live, 'the accounts').map((one) => [one.id, one]));
  const schools = need(schoolRows, 'the schools');
  const classes = need(classRows, 'the classes');
  const schoolById = new Map(schools.map((one) => [one.id, one.name]));
  const schoolByName = new Map(schools.map((one) => [one.name.trim().toLowerCase(), one.id]));
  const classById = new Map(classes.map((one) => [one.id, one]));
  const standings = await loadStandings(db, [...accounts.values()].filter(isLearner) as any[]);

  const rows = need(saved, 'the saved report');
  // Somebody removed since the report was saved is not counted.
  const people = rows.filter((row) => accounts.has(row.id)).map((row): Person => {
    const account = accounts.get(row.id)!;
    const now = account.class_id ? classById.get(account.class_id) : undefined;
    const schoolId = account.school_id ?? now?.school_id ?? schoolByName.get(String(row.school_name ?? '').trim().toLowerCase()) ?? null;
    const person: Person = {
      ...row,
      is_active: account.is_active !== false,
      school_id: schoolId,
      school_name: (schoolId && schoolById.get(schoolId)) || row.school_name || null,
      grade: account.grade,
      class_id: now?.id ?? null,
      // The class they sit in today, not the last line an old register happens to hold.
      class_from_roster: now?.name ?? row.class_from_roster ?? null,
      group: isLearner(account) ? GROUP[standings.get(row.id) ?? 'carryover_unconfirmed'] : account.is_active !== false ? 'here' : 'left',
      reports_published: Number(row.reports_published) || 0,
      reports_draft: Number(row.reports_draft) || 0,
      flags: row.flags ?? [],
    };
    return { ...person, flags: missingFor(person) };
  });
  return { people, accounts, schools, classes, stale: accounts.size - people.length };
}
