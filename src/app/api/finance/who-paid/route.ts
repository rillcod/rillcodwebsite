import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getCallerSchoolIds } from '@/lib/auth/school-scope';
import { normalizeCollectionClass } from '@/lib/billing/class-grouping';
import { billingDocsDb, requireBillingDocsCaller } from '@/lib/billing/docs-auth';
import { loadRivers } from '@/lib/finance/load-river';
import { loadWhoPaid } from '@/lib/finance/load-who-paid';
import { thisTerm } from '@/lib/finance/invoice-term';
import { isReceiptPhoto } from '@/lib/finance/receipt-photo';
import { changeRecord, markWithFees, pricingKey, putPayment, registerKey } from '@/lib/finance/record-payment';
import { allPayers, claimIsFull, watched, type Handed, type Claim, type ListRow, type Writer } from '@/lib/finance/who-paid';
import { allRows } from '@/lib/supabase/fetch-all-rows';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const NOT_YOURS = 'This school is not one of yours.';
const TERM = /^\d{4}-[123]$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const text = (v: unknown, most: number) => (typeof v === 'string' ? v.trim().slice(0, most) : '');
const money = (v: unknown, most = 100_000_000) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= most ? n : null; };

/** GET ?school=&term=2026-1 — who has paid in a school, class by class. Without a school: the schools to choose from. */
export async function GET(req: NextRequest) {
  try {
    const caller = await requireBillingDocsCaller();
    if (!caller) return reply({ error: 'Please sign in again.' }, 401);
    const scope = await getCallerSchoolIds(caller);
    const db = billingDocsDb() as any;
    const params = req.nextUrl.searchParams;
    let query = db.from('schools').select('id, name').eq('status', 'approved').order('name');
    if (!scope.unrestricted) query = query.in('id', scope.schoolIds.length ? scope.schoolIds : ['00000000-0000-0000-0000-000000000000']);
    const [schools, lists] = await Promise.all([allRows<any>(query), allRows<any>(db.from('finance_workspace_records').select('id, school_id, updated_at').eq('kind', 'sbs_register').is('deleted_at', null).gt('row_count', 0).order('updated_at', { ascending: false }))]);
    if (schools.error || lists.error) throw new Error((schools.error ?? lists.error)!.message);
    const mine = (schools.data ?? []) as Array<{ id: string; name: string }>;
    const some = params.get('watch')?.split(',').filter((id) => mine.some((s) => s.id === id)).slice(0, 8);
    if (some) {
      const pages = await Promise.all(some.map((id) => loadWhoPaid(db, id, { wanted: TERM.test(params.get('term') ?? '') ? params.get('term') : null, role: caller.role, light: true })));
      return reply({ data: { rows: pages.flatMap((p) => (p ? [watched(p)] : [])) } });
    }
    if (params.has('schools')) {
      const { data: terms, error } = await allRows<any>(db.from('academic_terms').select('id, academic_year, term_number, term_label, is_current'));
      if (error) throw new Error(error.message);
      const all = ((terms ?? []) as any[]).map((t) => ({ key: `${String(t.academic_year).slice(0, 4)}-${t.term_number}`, label: `${t.term_label} ${t.academic_year}`, now: !!t.is_current })).sort((a, b) => b.key.localeCompare(a.key));
      const now = all.find((t) => t.now)?.key ?? all[0]?.key ?? '';
      return reply({ data: { schools: mine, now, terms: all.filter((t) => t.key <= now).slice(0, 6) } });
    }
    const flows = params.get('river');
    if (flows) {
      if (caller.role === 'teacher' || !mine.some((s) => s.id === flows)) return reply({ error: NOT_YOURS }, 403);
      return reply({ data: (await loadRivers(db, [flows])).get(flows) ?? null });
    }
    const asked = params.get('school');
    if (asked && !mine.some((s) => s.id === asked)) return reply({ error: NOT_YOURS }, 403);
    // A teacher opens on a school where they teach. Everyone else opens on one that has payments.
    const own = caller.role === 'teacher' && !asked ? ((await db.from('classes').select('school_id').eq('teacher_id', caller.id).eq('status', 'active')).data ?? []).map((c: any) => c.school_id as string) : [];
    const chosen = asked ?? ((lists.data ?? []) as Array<{ school_id: string }>).map((l) => l.school_id).find((id) => mine.some((s) => s.id === id) && (!own.length || own.includes(id))) ?? mine.find((s) => own.includes(s.id))?.id ?? mine[0]?.id;
    const term = params.get('term');
    const data = chosen ? await loadWhoPaid(db, chosen, { wanted: term && TERM.test(term) ? term : null, role: caller.role, me: caller.id }) : null;
    return reply({ data: { schools: mine, page: data } });
  } catch (cause) {
    console.error('[who-paid]', cause);
    return reply({ error: 'The payments could not be opened. Please try again.' }, 500);
  }
}

/** Somebody who pays for this term is here this term, so nobody has to say it again on the class page. */
async function isHere(db: any, term: string, learners: string[]) {
  if (term !== thisTerm()) return;
  await Promise.all(learners.slice(0, 200).map((id) => db.rpc('learner_is_here', { p_learner: id }).then(({ error }: any) => { if (error) console.error('[who-paid] not put on the register', error.message); })));
}

/**
 * PUT { school, term, do } — `paid` records a payment, `same` / `apart` answers "is this the same learner?",
 * `approve` / `not-paid` / `ask-again` answers a family that says it paid, `quiet` stops reminders to one family,
 * `weekly` turns the weekly reminder emails on or off, `with-fees` marks who paid with the school fees, `handed` / `handed-remove` keeps what the school sent to us,
 * `remove` takes a payment off, `put-back` undoes that, `price` saves the price and how it is shared.
 */
export async function PUT(req: NextRequest) {
  try {
    const caller = await requireBillingDocsCaller();
    if (!caller) return reply({ error: 'Please sign in again.' }, 401);
    const body = await req.json().catch(() => ({}));
    const school = text(body.school, 40), term = text(body.term, 10), action = text(body.do, 20);
    const scope = await getCallerSchoolIds(caller);
    if (!school || (!scope.unrestricted && !scope.schoolIds.includes(school))) return reply({ error: NOT_YOURS }, 403);
    const db = billingDocsDb() as any;
    const by: Writer = { name: caller.full_name?.trim() || caller.role, on: new Date().toISOString() };
    if (caller.role === 'school' && action !== 'with-fees') return reply({ error: 'Your Rillcod teacher or our office does this. You can mark who paid with the school fees.' }, 403);

    if (action === 'handed' || action === 'handed-remove') {
      if (action === 'handed-remove' && caller.role !== 'admin') return reply({ error: 'Only the office can take this off.' }, 403);
      if (!TERM.test(term)) return reply({ error: 'Choose a term first.' }, 400);
      const uid = text(body.uid, 80), amount = money(body.amount), date = text(body.date, 10);
      if (action === 'handed' && (!amount || !DAY.test(date))) return reply({ error: 'Please type the amount and the date.' }, 400);
      const one: Handed = { uid: randomUUID(), term, date, amount: amount ?? 0, note: text(body.note, 120), by };
      const done = await changeRecord<{ handed?: Handed[] }>(db, pricingKey(school), caller.id, (before) => { const had = Array.isArray(before?.handed) ? before.handed : []; return { ...before, handed: action === 'handed' ? [...had, one] : had.filter((h) => h.uid !== uid) }; });
      return done.ok ? reply({ data: true }) : reply({ error: done.error }, done.status);
    }

    if (action === 'quiet') {
      const learner = text(body.learner, 40);
      if (!learner) return reply({ error: 'Choose a learner first.' }, 400);
      const done = await changeRecord<{ quiet?: string[] }>(db, pricingKey(school), caller.id, (before) => { const rest = (Array.isArray(before?.quiet) ? before.quiet : []).filter((id) => id !== learner); return { ...before, quiet: body.on === true ? [...rest, learner] : rest }; });
      return done.ok ? reply({ data: true }) : reply({ error: done.error }, done.status);
    }

    if (action === 'weekly') {
      const words = text(body.words, 1500), on = body.on === true;
      if (!TERM.test(term)) return reply({ error: 'Choose a term first.' }, 400);
      if (on && words.length < 20) return reply({ error: 'Please write the message first.' }, 400);
      const done = await changeRecord<Record<string, unknown>>(db, pricingKey(school), caller.id, (before) => ({ ...before, remind: on ? { term, words, link: body.link !== false, by } : null }));
      return done.ok ? reply({ data: true }) : reply({ error: done.error }, done.status);
    }

    if (action === 'price') {
      if (caller.role !== 'admin') return reply({ error: 'Only the office can change the price.' }, 403);
      const fee = money(body.fee), keep = money(body.keep), pct = money(body.pct, 100);
      const how = body.how === 'school' ? 'school' : 'receipt';
      if (fee == null || keep == null || pct == null) return reply({ error: 'Please check the price and the percentage.' }, 400);
      if (keep > fee) return reply({ error: 'The part for facilities cannot be more than the price.' }, 400);
      const clean = (all: unknown) => Object.fromEntries(Object.entries(all && typeof all === 'object' ? all : {}).slice(0, 500).filter(([, v]) => v !== '' && v != null && money(v) != null));
      const classPrices = Object.fromEntries(Object.entries(clean(body.classPrices)).map(([k, v]) => [normalizeCollectionClass(k) || k, String(v)]));
      const people = Object.fromEntries(Object.entries(clean(body.people)).map(([k, v]) => [k, Number(v)]));
      const done = await changeRecord<Record<string, unknown>>(db, pricingKey(school), caller.id, (before) => ({ ...before, how, unitPrice: String(fee), keep, rillcodPct: String(pct), online: body.online === true, classPrices, people }));
      return done.ok ? reply({ data: true }) : reply({ error: done.error }, done.status);
    }

    if (!TERM.test(term)) return reply({ error: 'Choose a term first.' }, 400);
    if (action === 'with-fees') {
      const page = await loadWhoPaid(db, school, { wanted: term, role: caller.role });
      if (!page || page.term.key !== term) return reply({ error: 'This term could not be found.' }, 400);
      if (page.terms.how !== 'school') return reply({ error: 'Families here pay with a receipt. The office can change this under Price and sharing.' }, 400);
      const wanted = new Set((Array.isArray(body.learners) ? body.learners : []).map(String));
      const people = allPayers(page).filter((p) => wanted.has(p.id));
      if (!people.length) return reply({ error: 'Choose a learner first.' }, 400);
      if (body.paid === true && people.some((p) => p.fee <= 0)) return reply({ error: 'The price for this school is not set yet. Please ask the Rillcod office to set it.' }, 400);
      const done = await changeRecord<ListRow[]>(db, registerKey(school, term), caller.id, (before) => markWithFees(Array.isArray(before) ? before : [], people.map((p) => ({ id: p.id, name: p.name, fee: p.fee, classLabel: normalizeCollectionClass(p.grade || p.className) })), body.paid === true, by, () => `fees-${randomUUID()}`));
      if (done.ok && body.paid === true) await isHere(db, term, people.map((p) => p.id));
      return done.ok ? reply({ data: true }) : reply({ error: done.error }, done.status);
    }
    const uid = text(body.uid, 80);
    const change = (fn: (rows: ListRow[]) => ListRow[]) => changeRecord<ListRow[]>(db, registerKey(school, term), caller.id, (before) => fn(Array.isArray(before) ? before : []));
    const learnerOf = async (id: string) => {
      const { data, error } = await db.from('portal_users').select('id, full_name, grade, section_class').eq('id', id).eq('role', 'student').eq('school_id', school).maybeSingle();
      if (error) throw new Error(error.message);
      return data as { id: string; full_name: string; grade: string | null; section_class: string | null } | null;
    };

    if (action === 'paid') {
      const learner = await learnerOf(text(body.learner, 40));
      if (!learner) return reply({ error: 'This learner is not in this school.' }, 400);
      const amount = money(body.amount), date = text(body.date, 10), receipt = text(body.receipt, 60), photo = text(body.photo, 200) || null;
      if (!amount) return reply({ error: 'Please type how much was paid.' }, 400);
      if (date && !DAY.test(date)) return reply({ error: 'Please check the date.' }, 400);
      if (!receipt && !photo) return reply({ error: 'Add the receipt number or a photo of the receipt, so the payment has proof.' }, 400);
      if (photo && !isReceiptPhoto(photo, school)) return reply({ error: 'Please add the photo again.' }, 400);
      let made = '';
      const done = await change((rows) => putPayment(rows, { learner: { id: learner.id, name: learner.full_name, classLabel: normalizeCollectionClass(learner.grade || learner.section_class || '') }, uid, receipt, date, amount, photo, by }, () => (made = uid.startsWith('sent-') ? uid : `paid-${randomUUID()}`)));
      if (done.ok) await isHere(db, term, [learner.id]);
      return done.ok ? reply({ data: { uid: made || uid } }) : reply({ error: done.error }, done.status);
    }
    if (action === 'same' || action === 'apart') {
      const learner = await learnerOf(text(body.learner, 40));
      if (!learner) return reply({ error: 'This learner is not in this school.' }, 400);
      const done = await change((rows) => rows.map((r) => r.uid !== uid ? r : action === 'same' ? { ...r, student_id: learner.id, on_system: true } : { ...r, student_id: r.student_id === learner.id ? null : r.student_id, apart: [...new Set([...(r.apart ?? []), learner.id])] }));
      return done.ok ? reply({ data: true }) : reply({ error: done.error }, done.status);
    }
    if (action === 'approve' || action === 'not-paid' || action === 'ask-again') {
      const page = await loadWhoPaid(db, school, { wanted: term, role: caller.role, light: true });
      const one = page?.term.key === term ? allPayers(page).find((p) => p.claim?.uid === uid) : null;
      if (!one?.claim) return reply({ error: 'Somebody has answered this already.' }, 409);
      const { claim } = one;
      if (action === 'approve') {
        if (!claimIsFull(claim) && !money(body.amount)) return reply({ error: 'The amount is missing. Please read the photo and fill it in.' }, 400);
        const paid = await change((rows) => (rows.some((r) => r.uid === claim.uid) ? rows : putPayment(rows, { learner: { id: one.id, name: one.name, classLabel: normalizeCollectionClass(one.grade || one.className) }, receipt: claim.receipt, date: claim.date || claim.on.slice(0, 10), amount: money(body.amount) || claim.amount, photo: claim.photo, by }, () => claim.uid)));
        if (paid.ok) await isHere(db, term, [one.id]);
        return paid.ok ? reply({ data: true }) : reply({ error: paid.error }, paid.status);
      }
      const done = await changeRecord<{ claims?: Claim[] }>(db, pricingKey(school), caller.id, (before) => { const all = Array.isArray(before?.claims) ? before.claims : []; return { ...before, claims: all.map((c) => { if (c.uid !== uid) return c; const { no: _, ...rest } = c; return action === 'not-paid' ? { ...rest, no: by } : rest; }) }; });
      return done.ok ? reply({ data: true }) : reply({ error: done.error }, done.status);
    }
    if (uid.startsWith('doc-')) return reply({ error: 'This receipt is written in the billing document. Please change it there.' }, 400);
    if (uid.startsWith('online-')) return reply({ error: 'This was paid online, so it cannot be changed here.' }, 400);
    if (action === 'remove') {
      let gone: ListRow | undefined;
      const done = await change((rows) => { gone = rows.find((r) => r.uid === uid); return rows.filter((r) => r.uid !== uid); });
      return done.ok ? reply({ data: { row: gone ?? null } }) : reply({ error: done.error }, done.status);
    }
    if (action === 'put-back') {
      const row = body.row as ListRow | undefined;
      if (!row?.uid || !text(row.full_name, 200)) return reply({ error: 'There is nothing to put back.' }, 400);
      if (row.photo && !isReceiptPhoto(row.photo, school)) delete row.photo;
      const back: ListRow = { uid: text(row.uid, 80), student_id: text(row.student_id, 40) || null, full_name: text(row.full_name, 200), class_label: text(row.class_label, 60) || '—', amount: money(row.amount) ?? 0, receipt_no: text(row.receipt_no, 60), payment_date: text(row.payment_date, 10), on_system: row.on_system === true, by, ...(row.photo && { photo: row.photo }), ...(row.via === 'school' && { via: 'school' as const }), ...(Array.isArray(row.apart) && { apart: row.apart.map((x) => text(x, 40)).filter(Boolean).slice(0, 50) }) };
      const done = await change((rows) => (rows.some((r) => r.uid === back.uid) ? rows : [...rows, back]));
      return done.ok ? reply({ data: true }) : reply({ error: done.error }, done.status);
    }
    return reply({ error: 'Nothing to do.' }, 400);
  } catch (cause) {
    console.error('[who-paid]', cause);
    return reply({ error: 'This was not saved. Please try again.' }, 500);
  }
}
