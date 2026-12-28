import { allRows } from '@/lib/supabase/fetch-all-rows';
import { termWeekOn, type TermDates } from '@/lib/communication/message-timing';
import { outcomeOf } from '@/lib/communication/plain-delivery';
import { cronHealthCode, withRegisteredCronJobs } from '@/lib/operations/health-state';
import { cronLabel } from '@/lib/operations/cron-registry';

const DAY = 86_400_000;

/** One thing people did, counted from what the system saved when they did it. */
export type WeekFact = { key: string; label: string; now: number; before: number; who: Array<{ name: string; n: number }>; /** Nothing happening here is normal, not a warning. */ calm?: boolean; /** Done these seven days, but for an earlier term. Never added to `now`. */ older?: number };
export type Week = { facts: WeekFact[]; /** No term is running, so no lessons are expected. */ holiday: boolean };
export type SystemState = { late: string[]; unsent: number };

type Row = { term_id?: string | null };
/** This term's work and earlier terms' work, kept apart. A result with no term is taken as this term's, as in the count above it. */
export function byTerm<T extends Row>(rows: readonly T[], current: string | null): { current: T[]; older: T[] } {
  const isNow = (r: Row) => !current || !r.term_id || r.term_id === current;
  return { current: rows.filter(isNow), older: rows.filter((r) => !isNow(r)) };
}

type Event = { at: string | null | undefined; id: string; by?: string | null };

/** The last seven days beside the seven before them. The same thing saved twice is counted once. */
export function countWeek(key: string, label: string, events: readonly Event[], names: ReadonlyMap<string, string>, now = Date.now(), calm = false): WeekFact {
  const recent = new Map<string, string | null | undefined>(), earlier = new Set<string>();
  for (const e of events) {
    const age = now - Date.parse(e.at ?? '');
    if (!(age >= 0)) continue;
    if (age < 7 * DAY) recent.set(e.id, e.by); else if (age < 14 * DAY) earlier.add(e.id);
  }
  const who = new Map<string, number>();
  for (const by of recent.values()) { const name = by ? names.get(by) : null; if (name) who.set(name, (who.get(name) ?? 0) + 1); }
  return { key, label, now: recent.size, before: earlier.size, who: [...who].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)), ...(calm && { calm }) };
}

/** What really happened, read from the records themselves. Nothing here is worked out or guessed. */
export async function loadWeek(db: any, names: ReadonlyMap<string, string>, terms: ReadonlyArray<TermDates & { id: string; is_current: boolean | null }>, now = Date.now()): Promise<Week> {
  const since = new Date(now - 14 * DAY).toISOString();
  const [marks, written, published, messages, joined] = await Promise.all([
    allRows<any>(db.from('attendance').select('id, session_id, recorded_by, created_at').gte('created_at', since)),
    allRows<any>(db.from('student_progress_reports').select('id, teacher_id, term_id, created_at').gte('created_at', since)),
    allRows<any>(db.from('student_progress_reports').select('id, teacher_id, term_id, published_at').is('is_published', true).gte('published_at', since)),
    allRows<any>(db.from('communication_delivery_log').select('id, status, created_at').gte('created_at', since)),
    allRows<any>(db.from('portal_users').select('id, created_at').eq('role', 'student').not('is_deleted', 'is', true).gte('created_at', since)),
  ]);
  const broken = [marks, written, published, messages, joined].find((r) => r.error);
  if (broken) throw new Error(broken.error!.message);
  const rows = (r: { data: any[] | null }) => r.data ?? [];
  const missed = rows(messages).filter((m) => ['failed', 'held'].includes(outcomeOf(m, now)));
  const current = terms.find((t) => t.is_current)?.id ?? null;
  const results = (key: string, label: string, all: any[], at: 'created_at' | 'published_at') => {
    const split = byTerm(all, current), event = (r: any) => ({ at: r[at], id: r.id, by: r.teacher_id });
    const older = countWeek(key, label, split.older.map(event), names, now).now;
    return { ...countWeek(key, label, split.current.map(event), names, now), ...(older && { older }) };
  };
  return {
    holiday: terms.some((t) => t.start_date) && !termWeekOn(terms, new Date(now).toISOString().slice(0, 10)),
    facts: [
      countWeek('registers', 'Registers marked', rows(marks).map((m) => ({ at: m.created_at, id: m.session_id ?? m.id, by: m.recorded_by })), names, now),
      results('written', 'Results written', rows(written), 'created_at'),
      results('published', 'Results published', rows(published), 'published_at'),
      countWeek('joined', 'New learners added', rows(joined).map((r) => ({ at: r.created_at, id: r.id })), names, now, true),
      countWeek('messages', 'Messages sent', rows(messages).filter((m) => !missed.includes(m)).map((m) => ({ at: m.created_at, id: m.id })), names, now, true),
      countWeek('missed', 'Messages that did not go or arrive', missed.map((m) => ({ at: m.created_at, id: m.id })), names, now),
    ],
  };
}

/** Is the system itself working? The same rule the System check uses. */
export async function loadSystemState(db: any): Promise<SystemState> {
  const [jobs, unsent] = await Promise.all([
    db.from('cron_job_health').select('job_name, last_finished_at, next_expected_at, expected_interval_minutes, consecutive_failures'),
    db.from('notification_dead_letters').select('id', { count: 'exact', head: true }).in('status', ['pending', 'retrying']),
  ]);
  if (jobs.error || unsent.error) throw new Error((jobs.error ?? unsent.error).message);
  return { late: withRegisteredCronJobs(jobs.data ?? []).filter((job) => cronHealthCode(job) !== 'healthy').map((job) => cronLabel(job.job_name)), unsent: unsent.count ?? 0 };
}

/** When the office last sent each teacher a reminder, so nobody is asked twice in one day. */
export async function loadLastReminders(db: any, ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const sent = await allRows<any>(db.from('notifications').select('id, user_id, created_at').eq('source_type', 'accountability').in('user_id', ids));
  if (sent.error) throw new Error(sent.error.message);
  const last = new Map<string, string>();
  for (const one of sent.data ?? []) if (Date.parse(one.created_at) > Date.parse(last.get(one.user_id) ?? '1970-01-01')) last.set(one.user_id, one.created_at);
  return last;
}

/** When each teacher last came in. The app stamps a visit and the login service stamps a login; the later one is the truth. */
export async function loadLastSeen(db: any, teachers: ReadonlyArray<{ id: string; last_login: string | null }>): Promise<Map<string, string | null>> {
  return new Map(await Promise.all(teachers.map(async (t): Promise<[string, string | null]> => {
    const login = await db.auth.admin.getUserById(t.id).then((r: any) => r.data?.user?.last_sign_in_at ?? null, () => null);
    return [t.id, [t.last_login, login].filter((v): v is string => Boolean(v)).sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null];
  })));
}
