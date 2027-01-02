import { fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { postgrestEventFilter, type ParsedLogQuery } from './log-query';
import type { LogScopeDecision } from './log-scope';

/** What the words typed in the search box belong to. Null when nothing was typed. */
export type Found = { schools: string[]; people: string[]; classes: string[]; words: string } | null;

const MOST_FOUND = 60;

/** Looks in every record, not only in the lines on the screen. */
export async function findForSearch(db: any, words: string | null): Promise<Found> {
  if (!words) return null;
  const like = `%${words}%`;
  const [schools, people, classes] = await Promise.all([
    db.from('schools').select('id').ilike('name', like).limit(MOST_FOUND),
    db.from('portal_users').select('id').or(`full_name.ilike.${like},email.ilike.${like}`).order('created_at', { ascending: false }).limit(MOST_FOUND),
    db.from('classes').select('id').ilike('name', like).limit(MOST_FOUND),
  ]);
  const failed = schools.error ?? people.error ?? classes.error;
  if (failed) throw new Error(failed.message);
  const ids = (r: { data: Array<{ id: string }> | null }) => (r.data ?? []).map((row) => row.id);
  return { schools: ids(schools), people: ids(people), classes: ids(classes), words };
}

/** The one set of filters for the list and for the file, so the two can never answer differently. */
export function applyLogFilters(query: any, filters: ParsedLogQuery, access: Extract<LogScopeDecision, { ok: true }>, found: Found): any {
  const audit = filters.type === 'audit', event = audit ? 'action' : 'event_type';
  let out = query;
  if (access.scope === 'schools') out = out.in('school_id', access.schoolIds);
  if (filters.userId) out = out.eq('user_id', filters.userId);
  if (audit && filters.schoolId) out = out.eq('about_school', filters.schoolId);
  if (filters.eventPatterns.length > 1) out = out.or(postgrestEventFilter(event, filters.eventPatterns).join(','));
  else if (filters.eventPatterns[0]?.includes('*')) out = out.like(event, filters.eventPatterns[0].replace(/\*/g, '%'));
  else if (filters.eventPatterns[0]) out = out.eq(event, filters.eventPatterns[0]);
  if (audit && filters.accessMethod) out = out.filter('new_values->>access_method', 'eq', filters.accessMethod);
  if (audit && filters.resourceType) out = out.eq('resource_type', filters.resourceType);
  if (filters.from) out = out.gte('created_at', filters.from);
  if (filters.to) out = out.lte('created_at', filters.to);
  if (found) {
    const any: string[] = [];
    const among = (column: string, ids: string[]) => { if (ids.length) any.push(`${column}.in.(${ids.join(',')})`); };
    among('user_id', found.people);
    if (audit) {
      among('record_id', [...found.people, ...found.classes]);
      among('about_school', found.schools);
      any.push(`new_value.ilike.%${found.words}%`, `old_value.ilike.%${found.words}%`);
      for (const key of ['student_name', 'school_name', 'class_name', 'to_class_name', 'summary']) any.push(`new_values->>${key}.ilike.%${found.words}%`);
    } else among('school_id', found.schools);
    any.push(`${event}.ilike.%${found.words.replace(/\s+/g, '_')}%`);
    out = out.or(any.join(','));
  }
  return out;
}

/** Who and where a line is about, read from the records as they are now. */
export type About = { learner?: string; school?: string; klass?: string; /** The people in one save, by name. */ people?: string[] };
type Saved = { record_id?: string | null; resource_type?: string | null; table_name?: string | null; about_school?: string | null; new_values?: any };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const idsIn = (l: Saved): string[] => (Array.isArray(l.new_values?.record_ids) && !l.new_values?.names ? l.new_values.record_ids.map(String).filter((id: string) => UUID.test(id)) : []);

/** Old lines hold only ids. The names of the people, the class and the school are put beside them, and nothing saved is changed. */
export async function nameTheLines<T extends Saved>(db: any, lines: readonly T[]): Promise<Array<T & { about: About }>> {
  const some = (list: unknown[]) => [...new Set(list.map((id) => String(id ?? '')).filter((id) => UUID.test(id)))];
  const read = <R,>(table: string, columns: string, ids: string[]) => fetchRowsByIds<R>(ids, (part) => db.from(table).select(columns).in('id', part));
  const sessions = await read<{ id: string; class_id: string | null }>('class_sessions', 'id, class_id', some(lines.map((l) => l.new_values?.session_id)));
  const classOfDay = new Map(sessions.data.map((s) => [s.id, s.class_id]));
  const classId = (l: Saved) => l.new_values?.to_class_id ?? l.new_values?.class_id ?? classOfDay.get(l.new_values?.session_id) ?? (l.resource_type === 'class' || l.table_name === 'classes' ? l.record_id : null);
  const [people, schools, classes] = await Promise.all([
    read<{ id: string; full_name: string | null; role: string }>('portal_users', 'id, full_name, role', some(lines.flatMap((l) => [l.record_id, l.new_values?.student_id, ...idsIn(l)]))),
    read<{ id: string; name: string }>('schools', 'id, name', some(lines.map((l) => l.about_school))),
    read<{ id: string; name: string }>('classes', 'id, name', some(lines.map(classId))),
  ]);
  // The line itself is still true when a name cannot be read, so it is shown without one.
  const failed = [sessions, people, schools, classes].find((r) => r.error);
  if (failed) console.warn('[audit] some names could not be read', failed.error);
  const person = new Map(people.data.map((p) => [p.id, p])), school = new Map(schools.data.map((s) => [s.id, s.name])), klass = new Map(classes.data.map((c) => [c.id, c.name]));
  return lines.map((l) => {
    const child = [l.record_id, l.new_values?.student_id].map((id) => person.get(id ?? '')).find((p) => p?.role === 'student')?.full_name;
    const at = school.get(l.about_school ?? ''), room = klass.get(classId(l) ?? ''), all = idsIn(l).flatMap((id) => person.get(id)?.full_name ?? []);
    return { ...l, about: { ...(child && { learner: child }), ...(at && { school: at }), ...(room && { klass: room }), ...(all.length && { people: all }) } };
  });
}
