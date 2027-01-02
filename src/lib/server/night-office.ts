import { applyFill, loadSettling } from '@/lib/classes/settle-server';
import { updateEveryGoogle } from '@/lib/server/google-contacts';
import { stillInside } from '@/lib/classes/still-inside';
import { logAudit } from '@/lib/audit/log';
import { correctExamAnswers } from '@/lib/cbt/correct-answers';
import { makeMissingCards } from '@/lib/cards/missing-cards';
import { loadOfficeAutomationControls } from '@/lib/communication/automation-controls';
import { goesNow } from '@/lib/communication/message-timing';
import { joinFormFamilies, straightenForms } from '@/lib/parents/form-families';
import { inviteParents, joinEmailsToPeople, loadParentSetup } from '@/lib/parents/parent-setup';
import { removeOldRecordings } from '@/lib/live-sessions/recording-store';
import { deliverNotificationsOnce } from '@/lib/notifications/deliver-once';
import { carryClassOffering, FOLLOWS } from '@/lib/reports/class-offering';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';

/**
 * What the office does overnight without being asked, and the one note about it.
 * It only does what can be undone and what the records already prove. Published
 * results, releases and deleting always wait for a person. The one mark it touches is
 * an exam mark that a wrong saved answer took from a child, and it only gives marks back.
 */
const DAY = 86_400_000;
export const EMPTY_DAYS = 14;
/** More than this at once is a sign that something else is wrong, so a person looks first. */
export const MOST_IN_ONE_NIGHT = 8;
const PUT_AWAY = 'class_put_away_empty';
const LAST_NOTE = 'night_note_last_counts';

type Term = { start_date: string; end_date: string };
type EmptyInput = {
  classes: Array<{ id: string; name: string; status: string | null; created_at: string | null }>;
  /** Learners whose account names the class and is switched on. */
  attached: Array<{ id: string; class_id: string }>;
  register: any[];
  /** Classes with names still waiting to join. */
  waiting: ReadonlySet<string>;
  /** When this job last put a class away. Somebody who brought it back wants it. */
  putAwayBefore: ReadonlyMap<string, string>;
  terms: readonly Term[];
  today: string;
};

const at = (value: unknown) => Date.parse(String(value ?? '')) || 0;
function grouped<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const list = out.get(key(row));
    if (list) list.push(row); else out.set(key(row), [row]);
  }
  return out;
}

/**
 * A class goes away only when nobody is in it any more. A class whose teacher is late with names or
 * results still has its children, so it always stays. Holidays never count: only days of term do.
 */
export function classesToPutAway(input: EmptyInput): Array<{ id: string; name: string }> {
  const term = input.terms.filter((t) => t.start_date <= input.today).sort((a, b) => b.start_date.localeCompare(a.start_date))[0];
  if (!term) return [];
  const upTo = input.today < term.end_date ? input.today : term.end_date;
  const people = grouped(input.attached, (row) => row.class_id);
  const register = grouped(input.register, (row) => row.class_id);
  return input.classes.filter((room) => {
    if (room.status !== 'active' || input.waiting.has(room.id)) return false;
    const rows = register.get(room.id) ?? [];
    if (stillInside(room.id, (people.get(room.id) ?? []).map((p) => p.id), rows).inside.length > 0) return false;
    const lastEvent = Math.max(at(room.created_at), ...rows.flatMap((r) => [at(r.started_at), at(r.reinstated_at), at(r.ended_at)]));
    if (at(input.putAwayBefore.get(room.id)) > lastEvent) return false;
    return at(upTo) - Math.max(lastEvent, at(term.start_date)) >= EMPTY_DAYS * DAY;
  }).map(({ id, name }) => ({ id, name }));
}

async function read<T = any>(query: any, what: string): Promise<T[]> {
  const { data, error } = await allRows<any>(query);
  if (error) throw new Error(`${what}: ${error.message}`);
  return data ?? [];
}

export async function putEmptyClassesAway(db: any, today: string): Promise<{ away: string[]; tooMany: number }> {
  const terms = await read<Term>(db.from('academic_terms').select('id, start_date, end_date').lte('start_date', today).order('id'), 'terms');
  if (!terms.length) return { away: [], tooMany: 0 };
  const [classes, attached, register, waiting, before] = await Promise.all([
    read(db.from('classes').select('id, name, status, created_at').eq('status', 'active').order('id'), 'classes'),
    read(db.from('portal_users').select('id, class_id').eq('role', 'student').eq('is_active', true).not('is_deleted', 'is', true).not('class_id', 'is', null).order('id'), 'learners'),
    read(db.from('class_term_rosters').select('id, class_id, student_id, status, started_at, reinstated_at, ended_at').order('id'), 'register'),
    read(db.from('finance_workspace_records').select('id, record_key').eq('kind', 'class_intake_entry').order('id'), 'waiting names'),
    read(db.from('audit_logs').select('id, resource_id, created_at').eq('action', PUT_AWAY).order('id'), 'earlier runs'),
  ]);
  const putAwayBefore = new Map<string, string>();
  for (const row of before) if (at(row.created_at) > at(putAwayBefore.get(row.resource_id))) putAwayBefore.set(row.resource_id, row.created_at);
  const found = classesToPutAway({
    classes, attached, register, terms, today, putAwayBefore,
    waiting: new Set(waiting.map((row) => String(row.record_key).split(':')[1])),
  });
  if (found.length > MOST_IN_ONE_NIGHT) return { away: [], tooMany: found.length };
  const away: string[] = [];
  for (const room of found) {
    const { data, error } = await db.from('classes').update({ status: 'completed' }).eq('id', room.id).eq('status', 'active').select('id');
    if (error) { console.error('[night-office] put away', room.id, error.message); continue; }
    if (!data?.length) continue;
    await logAudit(db, { action: PUT_AWAY, resourceType: 'class', resourceId: room.id, tableName: 'classes', recordId: room.id, oldValue: 'active', newValue: 'completed' });
    away.push(room.name);
  }
  return { away, tooMany: 0 };
}

/** More children than this in one night is left for a person to press. */
export const MOST_MOVES = 120;

/** Children still sitting in last year's class go to the class their own teacher has for their grade. */
export async function fillClassesByGrade(db: any): Promise<{ moved: number; splits: number }> {
  const { rooms, fills, splits } = await loadSettling(db);
  let moved = 0;
  if (fills.reduce((sum, fill) => sum + fill.ids.length, 0) <= MOST_MOVES) for (const fill of fills) moved += (await applyFill(db, fill, rooms, null)).moved.length;
  return { moved, splits: splits.length };
}

/** A holiday programme that has ended closes its classes. The learners, results and balances stay as they are. */
export async function closeFinishedProgrammes(db: any, today: string): Promise<string[]> {
  const rooms = await read(db.from('classes').select('id, name, academic_offerings!inner(enrollment_type, ends_on)').eq('status', 'active').eq('academic_offerings.enrollment_type', 'special').lt('academic_offerings.ends_on', today).order('id'), 'finished programmes');
  const closed: string[] = [];
  for (const room of rooms) {
    const { data, error } = await db.from('classes').update({ status: 'completed' }).eq('id', room.id).eq('status', 'active').select('id');
    if (error) { console.error('[night-office] finished programme', room.id, error.message); continue; }
    if (!data?.length) continue;
    await logAudit(db, { action: 'class_programme_finished', resourceType: 'class', resourceId: room.id, tableName: 'classes', recordId: room.id, oldValue: 'active', newValue: 'completed' });
    closed.push(room.name);
  }
  return closed;
}

/** This term's unpublished work that still points to the programme its class has left. */
export async function mendProgrammeLinks(db: any): Promise<number> {
  const classes = await read(db.from('classes').select('id, term_id, academic_offering_id').not('academic_offering_id', 'is', null).not('term_id', 'is', null).order('id'), 'classes');
  const byId = new Map(classes.map((row) => [row.id, row]));
  const stale = new Map<string, number>();
  for (const table of FOLLOWS) {
    let query = db.from(table).select('id, class_id, term_id, academic_offering_id').not('academic_offering_id', 'is', null).not('class_id', 'is', null);
    if (table === 'student_progress_reports') query = query.eq('is_published', false);
    for (const row of await read(query.order('id'), table)) {
      const room = byId.get(row.class_id);
      if (room && row.term_id === room.term_id && row.academic_offering_id !== room.academic_offering_id) stale.set(room.id, (stale.get(room.id) ?? 0) + 1);
    }
  }
  let mended = 0;
  for (const [classId, count] of stale) {
    const missed = await carryClassOffering(db, classId);
    if (missed.length) continue;
    mended += count;
    await logAudit(db, { action: 'class_programme_links_mended', resourceType: 'class', resourceId: classId, newValues: { records: count } });
  }
  return mended;
}

export type Counts = Record<string, number>;
const some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const DECISIONS: Array<[string, (n: number) => string]> = [
  ['examAnswers', (n) => `${some(n, 'exam question', 'exam questions')} may have a wrong answer saved, open Tests and exams to check`],
  ['papers', (n) => `${some(n, 'exam paper has', 'exam papers have')} waited over a week for marking`],
  ['families', (n) => `${some(n, 'child is', 'children are')} joined to more than one parent account`],
  ['noClass', (n) => `${some(n, 'learner has', 'learners have')} no class`],
  ['splits', (n) => `${some(n, 'grade has', 'grades have')} enough children for a class of their own`],
  ['noCourse', (n) => `${some(n, 'class has', 'classes have')} no course`],
  ['askFamilies', (n) => `${some(n, 'form names a child', 'forms name children')} we need you to confirm`],
  ['callParents', (n) => `${some(n, 'parent needs', 'parents need')} a call to open their account`],
  ['tooMany', (n) => `${n} classes look empty, too many to put away without asking`],
];

/** Speaks when something was done or something got worse, and on Mondays while work is still waiting. */
export function nightNote(done: string[], now: Counts, before: Counts, today: string): string | null {
  const waiting = DECISIONS.filter(([key]) => (now[key] ?? 0) > 0);
  const worse = waiting.some(([key]) => now[key] > (before[key] ?? 0));
  const monday = new Date(`${today}T12:00:00Z`).getUTCDay() === 1;
  if (!done.length && !worse && !(monday && waiting.length)) return null;
  return [
    done.length ? `Done for you: ${done.join('; ')}.` : '',
    waiting.length ? `Needs you: ${waiting.map(([key, say]) => say(now[key])).join('; ')}.` : 'Nothing needs you.',
  ].filter(Boolean).join(' ').slice(0, 500);
}

async function count(query: any, what: string): Promise<number> {
  const { count: n, error } = await query;
  if (error) throw new Error(`${what}: ${error.message}`);
  return n ?? 0;
}

/** Messages to families go in the morning, not with the night's tidying. */
export async function inviteParentsIfOn(db: any, now = new Date()): Promise<number> {
  const controls = await loadOfficeAutomationControls(db);
  if (!controls.parent_invites_enabled || !(await goesNow(db, 'parent_invites', controls.timings.parent_invites, now))) return 0;
  return inviteParents(db, now.getTime());
}

export async function runNightOffice(db: any, now = new Date()): Promise<{ note: string | null; errors: string[] }> {
  const today = schoolCalendarDate(now);
  const errors: string[] = [];
  const attempt = async <T,>(work: () => Promise<T>, otherwise: T): Promise<T> => {
    try { return await work(); } catch (cause) { errors.push(cause instanceof Error ? cause.message : String(cause)); return otherwise; }
  };

  const { moved, splits } = await attempt(() => fillClassesByGrade(db), { moved: 0, splits: 0 });
  const { away, tooMany } = await attempt(() => putEmptyClassesAway(db, today), { away: [], tooMany: 0 });
  const finished = await attempt(() => closeFinishedProgrammes(db, today), [] as string[]);
  const mended = await attempt(() => mendProgrammeLinks(db), 0);
  const exams = await attempt(() => correctExamAnswers(db, now), { corrected: [], ask: 0 });
  const cards = await attempt(() => makeMissingCards(db), 0);
  // Straight first, so a child is never joined through somebody else's line.
  await attempt(() => straightenForms(db), 0);
  const { joined, ask } = await attempt(() => joinFormFamilies(db), { joined: 0, ask: 0 });
  await attempt(() => joinEmailsToPeople(db), 0);
  await attempt(() => updateEveryGoogle(db), undefined);
  await attempt(async () => { await db.from('email_copies').delete().lt('created_at', new Date(now.getTime() - 60 * DAY).toISOString()); }, undefined);
  await attempt(() => removeOldRecordings(db, now), 0);
  const callParents = await attempt(async () => (await loadParentSetup(db, now.getTime())).rows.filter((r) => r.step === 'call' || r.step === 'not_delivered').length, 0);
  // The tidy-up job has just run; its own count is used, but never an old one.
  const { data: tidy } = await db.from('cron_job_health').select('last_success_at, last_result').eq('job_name', 'integrity-sweep').maybeSingle();
  const tidied: Counts = tidy && now.getTime() - at(tidy.last_success_at) < DAY / 2 ? tidy.last_result ?? {} : {};
  const weekAgo = new Date(now.getTime() - 7 * DAY).toISOString();
  const head = { count: 'exact', head: true };
  const papers = await attempt(() => count(db.from('cbt_sessions').select('id', head).eq('needs_grading', true).lt('end_time', weekAgo), 'papers'), 0);
  const noClass = await attempt(() => count(db.from('portal_users').select('id', head).eq('role', 'student').eq('is_active', true).not('is_deleted', 'is', true).is('class_id', null), 'learners'), 0);
  const noCourse = await attempt(() => count(db.from('classes').select('id', head).eq('status', 'active').is('current_course_id', null).not('term_id', 'is', null), 'courses'), 0);

  const done = [
    moved ? `moved ${some(moved, 'child', 'children')} to the class for their grade` : '',
    away.length ? `put away ${some(away.length, 'empty class', 'empty classes')} (${away.slice(0, 3).join(', ')}${away.length > 3 ? ' and others' : ''})` : '',
    finished.length ? `closed ${some(finished.length, 'class', 'classes')} whose programme has ended (${finished.slice(0, 3).join(', ')}${finished.length > 3 ? ' and others' : ''})` : '',
    mended ? `corrected the programme on ${some(mended, 'record', 'records')}` : '',
    exams.corrected.length ? `corrected wrong answers in ${some(exams.corrected.length, 'exam', 'exams')} (${exams.corrected.slice(0, 3).map((e) => e.title).join(', ')}${exams.corrected.length > 3 ? ' and others' : ''}) and marked ${some(exams.corrected.reduce((n, e) => n + e.learners, 0), 'paper', 'papers')} again` : '',
    cards ? `made ${some(cards, 'missing card', 'missing cards')}, ready to print` : '',
    joined ? `joined ${some(joined, 'child', 'children')} to the parent who filled their form` : '',
    tidied.siblingsLinked ? `joined ${some(tidied.siblingsLinked, 'child', 'children')} to a parent already on file` : '',
    tidied.gradesRepaired ? `corrected ${some(tidied.gradesRepaired, 'learner’s grade', 'learners’ grades')}` : '',
  ].filter(Boolean);
  const counts: Counts = { examAnswers: exams.ask, papers, splits, noClass, noCourse, tooMany, askFamilies: ask, callParents, families: Number(tidied.duplicateParentLinks ?? 0) };

  const { data: saved } = await db.from('app_settings').select('value').eq('key', LAST_NOTE).maybeSingle();
  const before: Counts = await attempt(async () => JSON.parse(saved?.value || '{}'), {});
  const note = nightNote(done, counts, before, today);
  if (note) {
    const { data: office, error } = await db.from('portal_users').select('id').eq('role', 'admin').eq('is_active', true).not('is_deleted', 'is', true);
    if (error) errors.push(error.message);
    const sent = await deliverNotificationsOnce(db, (office ?? []).map((person: any) => ({
      user_id: person.id, title: 'Your morning note', message: note, type: 'info', is_read: false, action_url: '/dashboard/office',
    })), { sourceType: 'night_note', sourceId: 'office', version: today }, { replaceUnread: true });
    if (sent.error) errors.push(sent.error);
  }
  const { error: saveError } = await db.from('app_settings')
    .upsert({ key: LAST_NOTE, value: JSON.stringify(counts), updated_at: now.toISOString() }, { onConflict: 'key' });
  if (saveError) errors.push(saveError.message);
  return { note, errors };
}
