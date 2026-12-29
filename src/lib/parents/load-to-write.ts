import 'server-only';
import { loadNeedsHelp } from '@/lib/analytics/needs-help';
import { loadWhoPaid } from '@/lib/finance/load-who-paid';
import { REMINDED } from '@/lib/finance/reach';
import { aboutReminder } from '@/lib/finance/remind-families';
import { deliverReminder } from '@/lib/finance/reminders/orchestrator';
import { allPayers, lastReminded, owes, type Payer, type WhoPaidData } from '@/lib/finance/who-paid';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { loadPhoneContacts, type PhoneBook } from './load-phone-contacts';
import { orderToWrite, RESULT_DAYS, toWriteFor, type Family, type FamilyMember, type Said, type ToWrite } from './to-write';

type Me = { id: string; role: string; school_id: string | null };
type Contact = PhoneBook['contacts'][number];
const must = <T,>(result: { data: T; error: any }): T => { if (result.error) throw new Error(result.error.message); return result.data; };
const digits = (text: unknown) => String(text ?? '').replace(/\D/g, '');
const later = (a: Said | null, b: Said | null) => (!a || (b && b.on > a.on) ? b : a);
const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`;

function paidWords(p: Payer | undefined, page: WhoPaidData | null, counts: boolean): string | null {
  if (!p || !page) return null;
  const sum = p.payments.reduce((n, x) => n + (x.amount ?? 0), 0);
  if (p.state === 'free') return 'Does not pay';
  if (p.state === 'paid') return sum ? `Paid ${naira(sum)}` : 'Paid';
  if (p.state === 'part') return `Paid ${naira(sum)} of ${naira(p.fee)}`;
  return counts ? 'No payment written' : null;
}

/** Everything we know about these families. The profile and the list of who to write to are both made from this. */
async function gather(db: any, me: Me, contacts: readonly Contact[], book: PhoneBook): Promise<Family[]> {
  if (!contacts.length) return [];
  const ids = [...new Set(contacts.flatMap((c) => c.learnerIds))], phones = contacts.map((c) => c.phone), accounts = contacts.flatMap((c) => c.userIds);
  const classOf = new Map(book.classes.map((c) => [c.id, c]));
  const schools = [...new Set(contacts.flatMap((c) => c.classIds.map((id) => classOf.get(id)?.school_id)).filter(Boolean))] as string[];
  // The schools' fees take longest, so they are read beside everything else, six at a time.
  const fees = (async () => {
    const found = new Map<string, WhoPaidData | null>(), left = [...schools];
    await Promise.all(Array.from({ length: 6 }, async () => { for (let id = left.shift(); id; id = left.shift()) found.set(id, await loadWhoPaid(db, id, { role: me.role })); }));
    return found;
  })();
  // Its problem, if any, is told where it is waited for below.
  fees.catch(() => {});
  const [term, people, chats, notes, group, help] = await Promise.all([
    db.from('academic_terms').select('id').eq('is_current', true).maybeSingle().then(must) as Promise<{ id: string } | null>,
    fetchRowsByIds<any>(ids, (some) => db.from('portal_users').select('id, full_name, class_id').in('id', some)).then(must),
    allRows<any>(db.from('whatsapp_conversations').select('id, phone_number').order('id')).then(must) as Promise<any[]>,
    fetchRowsByIds<any>([...phones, ...accounts], (some) => allRows<any>(db.from('crm_interactions').select('id, contact_id, content, staff_name, created_at').eq('direction', 'outbound').in('type', ['whatsapp', 'email']).in('contact_id', some).order('id')) as any).then(must),
    fetchRowsByIds<any>(phones, (some) => allRows<any>(db.from('whatsapp_group_people').select('phone, place_id').in('phone', some).order('phone'), 1000, 'place_id') as any).then(must),
    loadNeedsHelp(db, { classIds: [...new Set(contacts.flatMap((c) => c.classIds))] }),
  ]);
  const fresh = new Date(Date.now() - RESULT_DAYS * 86_400_000).toISOString();
  const reports = must(await fetchRowsByIds<any>(ids, (some) => allRows<any>(db.from('student_progress_reports').select('id, student_id, term_id, report_term, is_published, published_at').in('student_id', some).or(`${term ? `term_id.eq.${term.id},` : ''}published_at.gte.${fresh}`).order('id')) as any)) as any[];

  const wanted = new Set(phones), chatOf = new Map(chats.filter((c) => wanted.has(digits(c.phone_number))).map((c) => [digits(c.phone_number), c.id as string]));
  const words = must(await fetchRowsByIds<any>([...chatOf.values()], (some) => allRows<any>(db.from('whatsapp_messages').select('id, conversation_id, direction, body, created_at').in('conversation_id', some).order('id')) as any)) as any[];

  const pages = await fees;
  const payer = new Map([...pages.values()].flatMap((page) => (page ? allPayers(page).map((p) => [p.id, { p, page }] as const) : [])));
  // Where nobody has written a single payment, "not paid" would only mean "we were not told".
  const told = new Map([...pages].map(([id, page]) => [id, !!page && allPayers(page).some((p) => p.payments.length)]));
  const waiting = new Set([...pages.values()].flatMap((page) => page?.waiting.map((p) => p.id) ?? []));

  const personOf = new Map(people.map((p) => [p.id as string, p])), needs = new Map(help.learners.map((l) => [l.id, l.reasons]));
  return contacts.map((c) => {
    const children: FamilyMember[] = c.learnerIds.map((id) => {
      const person = personOf.get(id), room = classOf.get(person?.class_id) ?? c.classIds.map((k) => classOf.get(k)).find(Boolean);
      const mine = reports.filter((r) => r.student_id === id), now = mine.filter((r) => r.term_id === term?.id), last = mine.filter((r) => r.is_published && r.published_at).sort((a, b) => String(a.published_at).localeCompare(String(b.published_at))).at(-1);
      const found = payer.get(id), page = found?.page ?? null, p = found?.p;
      const asks = !!p && !!page && page.terms.how === 'receipt' && p.fee > 0 && !!told.get(page.schoolId) && !waiting.has(id) && owes(p);
      return {
        id, name: person?.full_name?.trim() || 'Learner', school: room?.school ?? null, className: room?.name ?? null,
        paid: paidWords(p, page, !!page && !!told.get(page.schoolId) && !waiting.has(id)),
        fee: asks ? { name: p!.name, grade: p!.grade, fee: p!.fee, payments: p!.payments, state: p!.state, schoolId: page!.schoolId, school: page!.schoolName, term: page!.term.label, termKey: page!.term.key, last: lastReminded(p!.reach) } : null,
        result: now.some((r) => r.is_published) ? 'out' : now.length ? 'written' : 'none',
        out: last ? { on: last.published_at, term: last.report_term ?? null } : null, help: needs.get(id) ?? [],
      };
    });
    const chatId = chatOf.get(c.phone) ?? null, talk = words.filter((w) => w.conversation_id === chatId).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    const iso = (on: string) => new Date(on).toISOString();
    const say = (w: any): Said | null => (w ? { on: iso(w.created_at), words: String(w.body ?? '').trim() || 'A picture or a file', by: null } : null);
    const noted = notes.filter((n) => n.contact_id === c.phone || c.userIds.includes(n.contact_id)).reduce<Said | null>((best, n) => later(best, { on: iso(n.created_at), words: String(n.content ?? ''), by: n.staff_name ?? null }), null);
    return { phone: c.phone, parent: c.parent, children, chatId, wrote: later(noted, say(talk.filter((w) => w.direction === 'outbound').at(-1))), answered: say(talk.filter((w) => w.direction === 'inbound').at(-1)), inGroup: group.some((g) => g.phone === c.phone), onWhatsApp: c.onWhatsApp, quiet: c.quiet, numberFine: c.number === 'fine' };
  });
}

export type WriteRow = { family: Family; next: ToWrite };
export async function loadToWrite(db: any, me: Me, now = new Date()): Promise<{ rows: WriteRow[]; parents: number }> {
  const book = await loadPhoneContacts(db, me, {});
  const rows = (await gather(db, me, book.contacts, book)).flatMap((family) => { const next = toWriteFor(family, now); return next ? [{ family, next }] : []; });
  return { rows: orderToWrite(rows), parents: book.contacts.length };
}

/** One family, if this person may see it. */
export async function loadFamily(db: any, me: Me, phone: string, place: { classId?: string | null; schoolId?: string | null } = {}, now = new Date()): Promise<{ family: Family; next: ToWrite | null } | null> {
  const book = await loadPhoneContacts(db, me, place), one = book.contacts.find((c) => c.phone === phone);
  if (!one) return null;
  const [family] = await gather(db, me, [one], book);
  return { family, next: toWriteFor(family, now) };
}

/** A person opened WhatsApp with this message. It is kept, so nobody writes to the same family again this week. */
export async function noteWritten(db: any, me: Me & { full_name?: string | null }, family: Family, words: string, aboutFee: boolean): Promise<string> {
  const { data, error } = await db.from('crm_interactions').insert({ contact_id: family.phone, contact_type: 'parent', contact_name: family.parent || `Parent of ${family.children.map((c) => c.name).join(' and ')}`, type: 'whatsapp', direction: 'outbound', content: words, staff_id: me.id, staff_name: me.full_name ?? null }).select('id').single();
  if (error) throw new Error(error.message);
  const today = new Date().toISOString().slice(0, 10);
  // The Fees page counts the same reminder, so it is not sent twice from there.
  if (aboutFee) for (const c of family.children) if (c.fee) await deliverReminder({ ...aboutReminder({ schoolId: c.fee.schoolId, term: { key: c.fee.termKey } } as WhoPaidData, today, me.id), entityId: c.id, channel: 'whatsapp', deliver: async () => {} });
  return data.id;
}

/** It was not sent after all. */
export async function takeBack(db: any, me: Me, family: Family, id: string): Promise<boolean> {
  const gone = must(await db.from('crm_interactions').delete().eq('id', id).eq('staff_id', me.id).eq('contact_id', family.phone).select('id')) as any[];
  if (!gone.length) return false;
  const today = new Date().toISOString().slice(0, 10);
  must(await db.from('finance_automation_log').delete().eq('action', REMINDED).eq('channel', 'whatsapp').like('stage', `who-paid:%:${today}`).eq('metadata->>by', me.id).in('entity_id', family.children.map((c) => c.id)));
  return true;
}
