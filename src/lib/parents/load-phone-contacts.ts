import 'server-only';
import { getAllowedSchoolIds } from '@/lib/auth/school-scope';
import { stillInside } from '@/lib/classes/still-inside';
import { loadContacts } from '@/lib/finance/reach';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { groupLinkFrom } from '@/lib/whatsapp/group-link';
import type { SchoolLine } from './school-lines';
import { buildContacts, classCodes, cleanSchoolCode, contactState, schoolCodes, sharedGrades, type ContactState, type PhoneContact, type SavedContact } from './phone-contacts';

export type PhoneBook = {
  contacts: Array<PhoneContact & { state: ContactState; was: string | null; onWhatsApp: boolean; quiet: boolean }>;
  classes: Array<{ id: string; name: string; code: string; school_id: string | null; school: string | null; learners: number; group: string | null }>;
  /** The class or school asked for, with its WhatsApp group. */
  place: Place | null;
  /** The group for the whole school of that class, when there is one. */
  wholeSchool: { id: string; name: string; group: string | null; inNow: number } | null;
  /** Parents who typed their number on the join link and wait for a yes. */
  asked: Array<{ id: string; child: string; parent: string; phone: string; learnerId: string | null; learner: string | null; has: string | null }>;
  learners: Array<{ id: string; name: string }>;
  schools: Array<{ id: string; name: string; code: string }>;
  missing: Array<{ id: string; learner: string; classId: string }>;
  gone: Array<{ phone: string; name: string }>;
  /** Asked for on the page of groups only: every school this person may work on as a whole. */
  lines?: SchoolLine[];
};
export type Place = { id: string; kind: 'class' | 'school'; name: string; code: string; group: string | null; groupId: string | null; inGroup: string[]; join: string | null };
type Me = { id: string; role: string; school_id: string | null };
const must = <T,>(result: { data: T; error: any }): T => { if (result.error) throw new Error(result.error.message); return result.data; };

/** The parents of the classes this person works with: one class, one school, or all of them. */
export async function loadPhoneContacts(db: any, me: Me, want: { classId?: string | null; schoolId?: string | null; lines?: boolean; /** The office's own address book: also parents of learners who are in no running class now. */ everyone?: boolean }): Promise<PhoneBook> {
  const [everyClass, everySchool, allowed] = await Promise.all([
    allRows<any>(db.from('classes').select('id, name, school_id, teacher_id').eq('status', 'active').order('id')).then(must) as Promise<any[]>,
    allRows<any>(db.from('schools').select('id, name, short_code, is_deleted').order('id')).then(must) as Promise<any[]>,
    me.role === 'admin' ? Promise.resolve(new Set<string>()) : getAllowedSchoolIds(me.id, me),
  ]);
  // With nothing chosen a teacher gets the classes they teach. One class or school may be any they work in.
  const mine = everyClass.filter((c) => {
    if (want.classId && c.id !== want.classId) return false;
    if (want.schoolId && c.school_id !== want.schoolId) return false;
    if (me.role === 'admin') return true;
    if (me.role === 'school') return !!me.school_id && c.school_id === me.school_id;
    return c.teacher_id === me.id || (!!(want.classId || want.schoolId) && allowed.has(c.school_id));
  });
  // A school switched off keeps its short name while it still has classes.
  const inUse = everySchool.filter((s) => !s.is_deleted || everyClass.some((c) => c.school_id === s.id));
  const codes = schoolCodes(inUse), rooms = classCodes(everyClass);
  const schoolName = new Map(everySchool.map((s) => [s.id, s.name as string]));
  const ids = mine.map((c) => c.id as string), wanted = new Set(ids);

  const [home, register, groups] = await Promise.all([
    fetchRowsByIds<any>(ids, (some) => allRows<any>(db.from('portal_users').select('id, full_name, grade, class_id').in('class_id', some).eq('role', 'student').eq('is_active', true).neq('is_deleted', true).order('id')) as any).then(must),
    fetchRowsByIds<any>(ids, (some) => allRows<any>(db.from('class_term_rosters').select('id, student_id, class_id, term_id, status, started_at, reinstated_at, updated_at, classes!inner(academic_offerings(enrollment_type))').in('class_id', some).order('id')) as any).then(must),
    fetchRowsByIds<any>(ids, (some) => db.from('whatsapp_groups').select('id, class_id, link').eq('status', 'active').in('class_id', some)).then(must),
  ]);
  const one = (value: any) => (Array.isArray(value) ? value[0] : value) ?? null;
  const beside = register.filter((r) => r.status === 'active' && ['special', 'online'].includes(one(one(r.classes)?.academic_offerings)?.enrollment_type));
  const names = new Map(home.map((p) => [p.id as string, p.full_name as string]));
  const grades = new Map(home.map((p) => [p.id as string, p.grade as string | null]));
  const more = [...new Set(beside.map((r) => r.student_id as string))].filter((id) => !names.has(id));
  for (const p of must(await fetchRowsByIds<any>(more, (some) => db.from('portal_users').select('id, full_name, grade').in('id', some).eq('is_active', true).neq('is_deleted', true)))) { names.set(p.id, p.full_name); grades.set(p.id, p.grade); }

  const members = new Map<string, Set<string>>();
  for (const id of ids) {
    const inside = stillInside(id, home.filter((p) => p.class_id === id).map((p) => p.id), register.filter((r) => r.class_id === id)).inside;
    members.set(id, new Set([...inside, ...beside.filter((r) => r.class_id === id && names.has(r.student_id)).map((r) => r.student_id)]));
  }
  const learnerIds = [...new Set([...members.values()].flatMap((set) => [...set]))];
  const parents = await loadContacts(db, learnerIds);
  const missing: PhoneBook['missing'] = [];
  const rows = mine.flatMap((c) => [...members.get(c.id)!].map((learnerId) => {
    const own = parents.get(learnerId) ?? [], learner = names.get(learnerId) || 'Learner';
    if (!own.some((p) => p.phone)) missing.push({ id: learnerId, learner, classId: c.id });
    return { learnerId, learner, grade: grades.get(learnerId), schoolId: c.school_id as string | null, classId: c.id as string, parents: own };
  }));
  const between = want.everyone && me.role === 'admin' ? await betweenClasses(db, new Set(learnerIds)) : [];
  const contacts = buildContacts([...rows, ...between], codes, rooms, sharedGrades(everyClass, rooms));

  const [saves, away, quiet] = await Promise.all([
    allRows<any>(db.from('phone_contact_saves').select('phone, name, class_ids').eq('owner_id', me.id), 1000, 'phone').then(must) as Promise<SavedContact[]>,
    fetchRowsByIds<any>(contacts.map((c) => c.phone), (some) => db.from('numbers_not_on_whatsapp').select('phone').in('phone', some)).then(must),
    allRows<any>(db.from('whatsapp_conversations').select('phone_number').eq('opted_out', true).order('id')).then(must) as Promise<any[]>,
  ]);
  const saved = new Map(saves.map((s) => [s.phone, s]));
  const notThere = new Set(away.map((r) => r.phone)), asked = new Set(quiet.map((r) => String(r.phone_number).replace(/\D/g, '')));
  const now = new Set(contacts.map((c) => c.phone));

  async function schoolLines(): Promise<SchoolLine[]> {
    const open = inUse.filter((s) => mine.some((c) => c.school_id === s.id) && (me.role === 'admin' || me.role === 'school' || allowed.has(s.id)));
    // A teacher's list holds only their own classes, but the group is for the whole school. So each school is read whole.
    if (me.role === 'teacher') {
      return Promise.all(open.map(async (s) => {
        const book = await loadPhoneContacts(db, me, { schoolId: s.id }), without = new Set(book.missing.map((m) => m.id)), there = new Set(book.contacts.map((c) => c.phone));
        return { id: s.id, name: s.name, code: codes.get(s.id)!, learners: book.learners.length, reached: book.learners.length - without.size, parents: there.size, inNow: book.place?.inGroup.filter((p) => there.has(p)).length ?? 0, group: !!book.place?.group, join: book.place?.join ?? null, asked: book.asked.length };
      }));
    }
    const schoolIds = open.map((s) => s.id as string), schoolOf = new Map(everyClass.map((c) => [c.id as string, c.school_id as string | null]));
    const [groupsOf, inside, links] = await Promise.all([
      fetchRowsByIds<any>(schoolIds, (some) => db.from('whatsapp_groups').select('school_id, link').eq('status', 'active').is('class_id', null).eq('group_type', 'parents').in('school_id', some)).then(must),
      fetchRowsByIds<any>(schoolIds, (some) => allRows<any>(db.from('whatsapp_group_people').select('place_id, phone').in('place_id', some).order('place_id'), 1000, 'phone') as any).then(must),
      allRows<any>(db.from('join_links').select('code, school_id, class_id').order('code'), 1000, 'code').then(must) as Promise<any[]>,
    ]);
    const waiting = must(await allRows<any>(db.from('join_answers').select('id, code').eq('status', 'waiting').order('id'))) as any[];
    // An answer on a class's own link is waited for by its school too.
    const linkSchool = new Map(links.map((l) => [l.code as string, (l.school_id ?? schoolOf.get(l.class_id) ?? null) as string | null]));
    return open.map((s) => {
      const there = new Set(contacts.filter((c) => c.classIds.some((id) => schoolOf.get(id) === s.id)).map((c) => c.phone));
      const own = rows.filter((r) => r.schoolId === s.id);
      return {
        id: s.id, name: s.name, code: codes.get(s.id)!, learners: new Set(own.map((r) => r.learnerId)).size,
        reached: new Set(own.filter((r) => r.parents.some((p) => p.phone)).map((r) => r.learnerId)).size,
        parents: there.size, inNow: inside.filter((p) => p.place_id === s.id && there.has(p.phone)).length, group: groupsOf.some((g) => g.school_id === s.id && !!groupLinkFrom(g.link)),
        join: links.find((l) => l.school_id === s.id)?.code ?? null, asked: waiting.filter((a) => linkSchool.get(a.code) === s.id).length,
      };
    });
  }

  const oneClass = want.classId ? mine[0] : null, schoolId = (oneClass?.school_id ?? want.schoolId ?? null) as string | null;
  // A whole school's group is only for somebody who sees the whole school. Otherwise other teachers' parents would look like strangers.
  const wholeOpen = !!schoolId && (me.role === 'admin' || me.role === 'school' || allowed.has(schoolId));
  const placeId = (oneClass?.id ?? (mine.length && wholeOpen ? want.schoolId : null) ?? null) as string | null;
  const around = [placeId, schoolId].filter(Boolean) as string[];
  const [inside, schoolGroup, link] = placeId ? await Promise.all([
    allRows<any>(db.from('whatsapp_group_people').select('place_id, phone').in('place_id', around).order('place_id'), 1000, 'phone').then(must) as Promise<any[]>,
    schoolId ? db.from('whatsapp_groups').select('id, link').eq('status', 'active').eq('school_id', schoolId).is('class_id', null).eq('group_type', 'parents').order('created_at').limit(1).then(must) as Promise<any[]> : Promise.resolve([]),
    db.from('join_links').select('code').eq(oneClass ? 'class_id' : 'school_id', placeId).maybeSingle().then(must) as Promise<{ code: string } | null>,
  ]) : [[], [], null];
  const people = (id: string | null) => inside.filter((p) => p.place_id === id).map((p) => p.phone as string);
  const schoolLink = groupLinkFrom(schoolGroup[0]?.link);
  const answers = link ? must(await allRows<any>(db.from('join_answers').select('id, child_name, parent_name, phone, learner_id').eq('code', link.code).eq('status', 'waiting').order('created_at').order('id'))) as any[] : [];
  const lines = want.lines && !placeId ? await schoolLines() : undefined;
  return {
    ...(lines && { lines }),
    place: placeId ? {
      id: placeId, kind: oneClass ? 'class' : 'school', name: oneClass?.name ?? schoolName.get(placeId) ?? '', join: link?.code ?? null,
      code: oneClass ? [codes.get(schoolId ?? '') ?? 'RIL', rooms.get(placeId)].join(' ') : codes.get(placeId) ?? 'RIL',
      group: oneClass ? groupLinkFrom(groups.find((g) => g.class_id === placeId)?.link) : schoolLink, groupId: (oneClass ? groups.find((g) => g.class_id === placeId)?.id : schoolGroup[0]?.id) ?? null, inGroup: people(placeId),
    } : null,
    wholeSchool: oneClass && schoolId && wholeOpen ? { id: schoolId, name: schoolName.get(schoolId) ?? '', group: schoolLink, inNow: people(schoolId).length } : null,
    asked: answers.map((a) => ({ id: a.id, child: a.child_name, parent: a.parent_name, phone: a.phone, learnerId: a.learner_id && names.has(a.learner_id) ? a.learner_id : null, learner: names.get(a.learner_id) ?? null, has: parents.get(a.learner_id)?.find((p) => p.phone && p.phone !== a.phone)?.phone ?? null })),
    learners: placeId ? learnerIds.map((id) => ({ id, name: names.get(id) || 'Learner' })).sort((a, b) => a.name.localeCompare(b.name)) : [],
    contacts: contacts.map((c) => ({ ...c, ...contactState(c, saved), onWhatsApp: !notThere.has(c.phone), quiet: asked.has(c.phone) })),
    classes: mine.map((c) => ({ id: c.id, name: c.name, code: [codes.get(c.school_id) ?? 'RIL', rooms.get(c.id)].join(' '), school_id: c.school_id, school: schoolName.get(c.school_id) ?? null, learners: members.get(c.id)!.size, group: groupLinkFrom(groups.find((g) => g.class_id === c.id)?.link) }))
      .sort((a, b) => a.code.localeCompare(b.code)),
    schools: inUse.filter((s) => mine.some((c) => c.school_id === s.id) || between.some((r) => r.schoolId === s.id)).map((s) => ({ id: s.id, name: s.name, code: codes.get(s.id)! })),
    missing: missing.sort((a, b) => a.learner.localeCompare(b.learner)),
    // Saved for one of these classes before, and no longer a parent there.
    gone: saves.filter((s) => !now.has(s.phone) && s.class_ids.length > 0 && s.class_ids.every((id) => wanted.has(id))).map(({ phone, name }) => ({ phone, name })),
  };
}

/** Learners with an open account whose class has ended, or who were taken off this term's list. Their parents are still our parents. */
async function betweenClasses(db: any, inClass: ReadonlySet<string>) {
  const all = must(await allRows<any>(db.from('portal_users').select('id, full_name, grade, school_id').eq('role', 'student').eq('is_active', true).neq('is_deleted', true).order('id'))) as any[];
  const rest = all.filter((p) => !inClass.has(p.id));
  const parents = await loadContacts(db, rest.map((p) => p.id));
  return rest.map((p) => ({ learnerId: p.id as string, learner: (p.full_name as string) || 'Learner', grade: p.grade as string | null, schoolId: p.school_id as string | null, classId: '', parents: parents.get(p.id) ?? [] }));
}

/** Remember what went onto this person's phone, and keep the school names used so they never change by themselves. */
export async function rememberSaved(db: any, me: Me, book: PhoneBook, phones: string[]) {
  const picked = new Set(phones), at = new Date().toISOString();
  const rows = book.contacts.filter((c) => picked.has(c.phone)).map((c) => ({ owner_id: me.id, phone: c.phone, name: c.name, class_ids: c.classIds, saved_at: at }));
  if (rows.length) must(await db.from('phone_contact_saves').upsert(rows, { onConflict: 'owner_id,phone' }));
  for (const s of book.schools) await db.from('schools').update({ short_code: s.code }).eq('id', s.id).is('short_code', null);
  return rows.length;
}

/** Parents this person already has on the phone, under a name of their own. They are never put there twice. */
export async function rememberHave(db: any, me: Me, book: PhoneBook, have: Array<{ phone: string; name: string }>) {
  const here = new Map(book.contacts.map((c) => [c.phone, c])), at = new Date().toISOString();
  const rows = [...new Map(have.filter((h) => here.get(h.phone)?.state === 'new').map((h) => [h.phone, h])).values()].map((h) => ({ owner_id: me.id, phone: h.phone, name: h.name.slice(0, 120) || here.get(h.phone)!.name, class_ids: here.get(h.phone)!.classIds, saved_at: at }));
  if (rows.length) must(await db.from('phone_contact_saves').upsert(rows, { onConflict: 'owner_id,phone' }));
  return rows.length;
}

/** Staff say who is in the WhatsApp group of a class or school, or who was taken out. The office sees the same number. */
export async function sayInGroup(db: any, me: Me, place: Pick<Place, 'id' | 'kind'>, phones: string[], isIn: boolean) {
  for (let from = 0; from < phones.length; from += 100) {
    const some = phones.slice(from, from + 100);
    must(isIn
      ? await db.from('whatsapp_group_people').upsert(some.map((phone) => ({ place_id: place.id, phone, put_by: me.id, put_at: new Date().toISOString() })), { onConflict: 'place_id,phone' })
      : await db.from('whatsapp_group_people').delete().eq('place_id', place.id).in('phone', some));
  }
  const { count } = await db.from('whatsapp_group_people').select('phone', { count: 'exact', head: true }).eq('place_id', place.id);
  const group = db.from('whatsapp_groups').update({ member_count: count ?? null }).eq('status', 'active');
  await (place.kind === 'class' ? group.eq('class_id', place.id) : group.eq('school_id', place.id).is('class_id', null).eq('group_type', 'parents'));
}

export async function changeSchoolCode(db: any, me: Me, schoolId: string, raw: unknown): Promise<string | null> {
  const code = cleanSchoolCode(raw);
  if (code.length < 2) return 'Use 2 to 6 letters.';
  if (me.role !== 'admin' && !(me.role === 'teacher' && (await getAllowedSchoolIds(me.id, me)).has(schoolId))) return 'Only the office or a teacher of this school can change its short name.';
  const all = must(await allRows<any>(db.from('schools').select('id, name, short_code, is_deleted').order('id'))) as any[];
  const other = [...schoolCodes(all)].find(([id, used]) => id !== schoolId && used === code);
  if (other) return `${code} is already used for ${all.find((s) => s.id === other[0])?.name}.`;
  must(await db.from('schools').update({ short_code: code }).eq('id', schoolId));
  return null;
}
