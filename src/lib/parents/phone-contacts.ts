import { parseBandLabel, parseGrades, shortSchoolName } from '@/lib/classes/naming';

/** Parents as they appear on a staff phone: "REG JSS1 Ada Obi (Mrs Obi)". Each child carries their own grade. */

export type PhoneClass = { id: string; name: string; school_id: string | null };
export type PhoneContact = { phone: string; name: string; /** The parent's own name, or empty. */ parent: string; learners: string[]; learnerIds: string[]; /** The parent's own account, when there is one. */ userIds: string[]; classIds: string[]; /** Every school a child of theirs is in, also a child with no class now. */ schoolIds: string[]; /** What to type to find the children of each class. */ tags: Array<{ classId: string; tag: string }>; number: 'fine' | 'check' };

const letters = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '');
const COMMON = new Set(['SCHOOL', 'SCHOOLS', 'OF', 'THE', 'AND', 'GROUP', 'CAMPUS']);

export function cleanSchoolCode(raw: unknown): string {
  return letters(String(raw ?? '')).slice(0, 6);
}

/** One short name for each school, never the same for two. A name already kept is not touched. */
export function schoolCodes(schools: Array<{ id: string; name: string; short_code?: string | null }>): Map<string, string> {
  const out = new Map<string, string>(), used = new Set<string>();
  for (const s of schools) {
    const kept = cleanSchoolCode(s.short_code);
    if (kept && !used.has(kept)) { out.set(s.id, kept); used.add(kept); }
  }
  const base = (name: string) => {
    const words = shortSchoolName(name).split(' ').map(letters).filter(Boolean);
    return words.length >= 3 && words.some((w) => COMMON.has(w)) ? words.map((w) => w[0]).join('') : words.join('').slice(0, 3);
  };
  const waiting = [...schools].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const wordsOf = (name: string) => name.split(/[^A-Za-z0-9]+/).map(letters).filter((w) => w && !COMMON.has(w));
  const alike = new Map<string, string[]>();
  for (const s of waiting) alike.set(base(s.name), [...(alike.get(base(s.name)) ?? []), s.name]);
  for (const s of waiting) {
    if (out.has(s.id)) continue;
    const start = base(s.name) || 'SCH';
    const group = alike.get(start) ?? [];
    // Two schools with one name: the first letter of the word that tells them apart.
    const own = wordsOf(s.name), sharedByAll = (w: string) => group.length > 1 && group.every((name) => wordsOf(name).includes(w));
    const more = own.slice(1).filter((w) => !sharedByAll(w)).map((w) => start + w[0]);
    const tries = [...(group.length > 1 ? more : [start]), ...more, start];
    let code = tries.find((c) => !used.has(c));
    for (let n = 2; !code; n += 1) if (!used.has(start + n)) code = start + n;
    out.set(s.id, code); used.add(code);
  }
  return out;
}

const SHORT: Record<string, string> = { Basic: 'Basic', JSS: 'JSS', SS: 'SS', Nursery: 'Nursery', Year: 'Year' };

/** "Regila · Young Innovators · Basic 4-6" is Basic4-6. Two classes that would look the same also carry the programme. */
export function classCodes(classes: PhoneClass[]): Map<string, string> {
  const parts = (name: string) => name.split('·').map((p) => p.trim()).filter(Boolean);
  const initials = (text: string) => { const w = text.split(/[^A-Za-z0-9]+/).filter(Boolean); return w.length === 1 ? letters(w[0]).slice(0, 4) : letters(w.map((x) => (/^\d+$/.test(x) ? x : x[0])).join('')).slice(0, 6); };
  const grade = (name: string) => {
    for (const part of parts(name).reverse()) {
      const label = parseBandLabel(part)?.label ?? part;
      const all = parseGrades(label), from = all[0], last = all.at(-1);
      if (!from || !last) continue;
      const to = Number(label.match(/\d+\s*-\s*(\d+)\s*$/)?.[1] ?? last.n);
      const short = (lvl: string) => SHORT[lvl] ?? letters(lvl);
      if (last.lvl !== from.lvl) return `${short(from.lvl)}${from.n}-${short(last.lvl)}${to}`;
      return `${short(from.lvl)}${from.n}${to !== from.n ? `-${to}` : ''}`;
    }
    return '';
  };
  const middle = (name: string) => { const p = parts(name); return initials((p.length > 2 ? p[1] : p.length === 2 && !grade(p[1]) ? p[1] : p[0]) ?? ''); };
  const out = new Map<string, string>(), count = new Map<string, number>(), used = new Set<string>();
  const key = (c: PhoneClass, code: string) => `${c.school_id}|${code}`;
  for (const c of classes) { const k = key(c, grade(c.name)); count.set(k, (count.get(k) ?? 0) + 1); }
  for (const c of [...classes].sort((a, b) => a.id.localeCompare(b.id))) {
    const g = grade(c.name);
    const first = !g ? middle(c.name) || 'CLASS' : (count.get(key(c, g)) ?? 0) > 1 ? `${g} ${middle(c.name)}`.trim() : g;
    let code = first;
    for (let n = 2; used.has(key(c, code)); n += 1) code = `${first} ${n}`;
    used.add(key(c, code)); out.set(c.id, code);
  }
  return out;
}

const LADDER = [...[1, 2, 3].map((n) => `Nursery${n}`), ...[1, 2, 3, 4, 5, 6].map((n) => `Basic${n}`), ...[1, 2, 3].map((n) => `JSS${n}`), ...[1, 2, 3].map((n) => `SS${n}`)];
function gradesIn(code: string): string[] {
  const m = code.match(/^((Nursery|Basic|JSS|SS)\d)(?:-(Nursery|Basic|JSS|SS|)(\d))?(?: |$)/);
  if (!m) return [];
  const from = LADDER.indexOf(m[1]), to = m[4] ? LADDER.indexOf((m[3] || m[2]) + m[4]) : from;
  return from < 0 ? [] : LADDER.slice(from, Math.max(from, to) + 1);
}

/** "Basic 4" is Basic4. */
export function gradeCode(grade: string | null | undefined): string {
  const found = parseGrades(grade)[0];
  return found ? `${SHORT[found.lvl] ?? letters(found.lvl)}${found.n}` : '';
}

/** Grades taught in more than one class of a school: there the name also says which class. */
export function sharedGrades(classes: PhoneClass[], codes: Map<string, string>): Set<string> {
  const seen = new Map<string, number>(), keys = (c: PhoneClass) => gradesIn(codes.get(c.id) ?? '').map((g) => `${c.school_id}|${g}`);
  for (const c of classes) for (const k of keys(c)) seen.set(k, (seen.get(k) ?? 0) + 1);
  return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
}

/** A Nigerian mobile number has one shape. Numbers from other countries are left alone. */
export function numberLooksRight(phone: string): boolean {
  if (phone === '2348012345678' || /(\d)\1{7}/.test(phone)) return false;
  return phone.startsWith('234') ? /^234[789]\d{9}$/.test(phone) : phone.length >= 11 && phone.length <= 15;
}

const plainName = (name: string | null | undefined) => {
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim();
  return /^(parent|guardian|parent\/guardian|unknown|n\/?a|none|)$/i.test(clean) ? '' : clean;
};

/** One contact for each number, so brothers and sisters come under one name. A child between classes has an empty classId. */
export function buildContacts(rows: Array<{ learnerId: string; learner: string; grade?: string | null; schoolId: string | null; classId: string; parents: Array<{ name: string; phone: string | null; userId?: string | null }> }>, schools: Map<string, string>, classes: Map<string, string>, shared: Set<string> = new Set()): PhoneContact[] {
  const byPhone = new Map<string, { parent: string; learnerIds: Set<string>; userIds: Set<string>; kids: Map<string, { prefix: string; name: string; classId: string; room: string }>; classIds: Set<string>; schoolIds: Set<string> }>();
  for (const row of [...rows].sort((a, b) => a.learner.localeCompare(b.learner) || a.classId.localeCompare(b.classId))) {
    const grade = gradeCode(row.grade), room = classes.get(row.classId) ?? '';
    const prefix = [schools.get(row.schoolId ?? '') ?? 'RIL', grade || room].filter(Boolean).join(' ');
    for (const parent of row.parents) {
      if (!parent.phone) continue;
      const found = byPhone.get(parent.phone) ?? { parent: '', learnerIds: new Set<string>(), userIds: new Set<string>(), kids: new Map(), classIds: new Set<string>(), schoolIds: new Set<string>() };
      found.parent ||= plainName(parent.name);
      if (!found.kids.has(`${row.learnerId}|${row.classId}`)) found.kids.set(`${row.learnerId}|${row.classId}`, { prefix, name: row.learner.replace(/\s+/g, ' ').trim(), classId: row.classId, room: grade && room !== grade && shared.has(`${row.schoolId}|${grade}`) ? room : '' });
      if (row.classId) found.classIds.add(row.classId);
      if (row.schoolId) found.schoolIds.add(row.schoolId);
      found.learnerIds.add(row.learnerId); if (parent.userId) found.userIds.add(parent.userId);
      byPhone.set(parent.phone, found);
    }
  }
  return [...byPhone.entries()].map(([phone, { parent, kids, classIds, schoolIds, learnerIds, userIds }]) => {
    const list = [...kids.values()], learners = [...new Set(list.map((k) => k.name))];
    const groups = new Map<string, string[]>();
    for (const k of list) groups.set(k.prefix, [...(groups.get(k.prefix) ?? []), k.name]);
    const about = [parent && !learners.includes(parent) ? parent : '', ...new Set(list.filter((k) => k.room).map((k) => `class ${k.room}`))].filter(Boolean).join(', ');
    const name = [...groups].map(([prefix, names]) => `${prefix} ${names.join(' & ')}`).join(', ') + (about ? ` (${about})` : '');
    return { phone, name, parent, learners, learnerIds: [...learnerIds], userIds: [...userIds], classIds: [...classIds], schoolIds: [...schoolIds], tags: list.filter((k) => k.classId).map((k) => ({ classId: k.classId, tag: k.prefix })), number: numberLooksRight(phone) && learners.length < 5 ? 'fine' as const : 'check' as const };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export type SavedContact = { phone: string; name: string; class_ids: string[] };
export type ContactState = 'new' | 'changed' | 'saved';

export function contactState(contact: Pick<PhoneContact, 'phone' | 'name'>, saved: Map<string, SavedContact>): { state: ContactState; was: string | null } {
  const old = saved.get(contact.phone);
  if (!old) return { state: 'new', was: null };
  return old.name === contact.name ? { state: 'saved', was: null } : { state: 'changed', was: old.name };
}

const vText = (text: string) => text.replace(/[\r\n]+/g, ' ').replace(/([\\,;])/g, '\\$1');

/** The file a phone opens as contacts. */
/** Ready to go onto the phone without a person looking. One already there is never added a second time, even when its name changed. */
export const readyForPhone = (c: Pick<PhoneContact, 'number'> & { state: string; onWhatsApp: boolean; quiet: boolean }) => c.state === 'new' && c.number === 'fine' && c.onWhatsApp && !c.quiet;

export function contactFile(contacts: Array<Pick<PhoneContact, 'phone' | 'name'>>): string {
  return contacts.map((c) => ['BEGIN:VCARD', 'VERSION:3.0', `N:;${vText(c.name)};;;`, `FN:${vText(c.name)}`, `TEL;TYPE=CELL:+${c.phone}`, 'ORG:Rillcod parents', 'END:VCARD'].join('\r\n')).join('\r\n') + '\r\n';
}
