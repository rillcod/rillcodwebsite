import { NextRequest, NextResponse } from 'next/server';
import { isInAppEmail } from '@/lib/email/in-app-email';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { notificationsService } from '@/services/notifications.service';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The same number is written as 0803, +234803 or 234803. The last ten figures are the number. An email is never a number. */
const lastTen = (value: unknown) => { const text = String(value ?? ''); const figures = text.includes('@') ? '' : text.replace(/\D/g, ''); return figures.length >= 10 ? figures.slice(-10) : ''; };

async function office() {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const { data } = await createAdminClient().from('portal_users').select('id, role, is_active').eq('id', user.id).maybeSingle();
  return data?.role === 'admin' && data.is_active !== false ? data.id : null;
}

/** GET ?days=30 (0 = everything): every message of that time, with who it was for. ?words=<id>: what one email said. */
export async function GET(req: NextRequest) {
  if (!(await office())) return reply({ error: 'Only the office can open this.' }, 403);
  const db = createAdminClient() as any;
  const wanted = req.nextUrl.searchParams.get('words');
  if (wanted) {
    const { data, error } = await db.from('email_copies').select('html').eq('delivery_id', wanted).maybeSingle();
    if (error) return reply({ error: 'The words did not load. Please try again.' }, 500);
    return data?.html ? reply({ html: data.html }) : reply({ error: 'The words of this message were not kept.' }, 404);
  }
  const days = Math.max(0, Math.min(3650, Number(req.nextUrl.searchParams.get('days') ?? 30) || 0));
  let query = db.from('communication_delivery_log')
    .select('id, channel, recipient, recipient_user_id, provider, status, automated, template_key, source_type, error, subject:metadata->>subject, reason:metadata->>provider_reason, person:metadata->>parent_name, settled_at:metadata->>settled_at, sent_at, delivered_at, read_at, failed_at, created_at')
    .order('created_at', { ascending: false }).order('id');
  if (days) query = query.gte('created_at', new Date(Date.now() - days * 86_400_000).toISOString());
  const [{ data, error }, unmatchedResult] = await Promise.all([
    allRows<any>(query),
    db.from('communication_delivery_events').select('id', { count: 'exact', head: true }).is('delivery_id', null),
  ]);
  if (error) return reply({ error: 'The messages could not be loaded. Please try again.' }, 500);

  const list = (data ?? []) as any[];
  const addresses = [...new Set(list.map((r) => String(r.recipient ?? '').toLowerCase()).filter((a) => a.includes('@')))];
  const ids = [...new Set(list.map((r) => r.recipient_user_id).filter(Boolean))] as string[];
  const who = 'id, email, full_name, role, school_name';
  const phones = new Set(list.map((r) => lastTen(r.recipient)).filter(Boolean));
  const holders = (table: string, columns: string, phone: string) => (phones.size ? allRows<any>(db.from(table).select(columns).not(phone, 'is', null)) : Promise.resolve({ data: [], error: null }));
  const [byAddress, byId, copies, children, families, accountsByPhone] = await Promise.all([
    fetchRowsByIds<any>(addresses, (some) => db.from('portal_users').select(who).in('email', some)),
    fetchRowsByIds<any>(ids, (some) => db.from('portal_users').select(who).in('id', some)),
    fetchRowsByIds<any>(list.filter((r) => r.channel === 'email').map((r) => r.id), (some) => db.from('email_copies').select('delivery_id').in('delivery_id', some)),
    // A parent's school is the school of the child the message is about.
    fetchRowsByIds<any>(addresses, (some) => db.from('students').select('parent_email, parent_name, school_name').in('parent_email', some)),
    holders('students', 'id, parent_phone, parent_name, school_name', 'parent_phone'),
    holders('portal_users', 'id, phone, full_name, role, school_name', 'phone'),
  ]);
  const operatorDataReady = ![byAddress, byId, copies, children, families, accountsByPhone].some((r) => r.error) && !unmatchedResult.error;
  const people = new Map<string, any>(byAddress.data?.map((p) => [String(p.email).toLowerCase(), p]) ?? []);
  const accounts = new Map<string, any>(byId.data?.map((p) => [p.id, p]) ?? []);
  const parents = new Map<string, any>(children.data?.map((c) => [String(c.parent_email).toLowerCase(), c]) ?? []);
  // A WhatsApp number is shown with its owner: an account first, then the parent written on a child's record.
  const owners = new Map<string, any>();
  for (const c of families.data ?? []) if (c.parent_name) owners.set(lastTen(c.parent_phone), { full_name: c.parent_name, role: 'parent', school_name: c.school_name });
  for (const p of accountsByPhone.data ?? []) if (p.role !== 'student') owners.set(lastTen(p.phone), p);
  owners.delete('');
  const kept = new Set(copies.data?.map((c) => c.delivery_id) ?? []);
  return reply({
    rows: list.map((r) => {
      const address = String(r.recipient ?? '').toLowerCase();
      const person = accounts.get(r.recipient_user_id) ?? people.get(address) ?? owners.get(lastTen(r.recipient)), parent = parents.get(address);
      return {
        id: r.id, channel: r.channel, recipient: r.recipient, provider: r.provider, status: r.status, automated: r.automated,
        kind: r.template_key ?? r.source_type, subject: r.subject, error: r.error || r.reason || null, settled_at: r.settled_at,
        name: person?.full_name ?? parent?.parent_name ?? r.person ?? null, role: person?.role ?? (parent ? 'parent' : null), school: person?.school_name || parent?.school_name || null,
        internal: isInAppEmail(String(r.recipient ?? '')), can_send_again: r.status === 'failed' && kept.has(r.id), has_words: kept.has(r.id),
        sent_at: r.sent_at, delivered_at: r.delivered_at, read_at: r.read_at, failed_at: r.failed_at, created_at: r.created_at,
      };
    }),
    unmatched_receipts: unmatchedResult.count ?? 0,
    ledger_ready: operatorDataReady,
  });
}

async function settle(db: any, address: string, how: string) {
  const rows = await allRows<any>(db.from('communication_delivery_log').select('id, metadata').eq('channel', 'email').eq('status', 'failed').ilike('recipient', address.replace(/([\\%_])/g, '\\$1')).order('id'));
  if (rows.error) throw new Error(rows.error.message);
  for (const row of rows.data ?? []) {
    if (row.metadata?.settled_at) continue;
    const { error } = await db.from('communication_delivery_log').update({ metadata: { ...row.metadata, settled_at: new Date().toISOString(), settled_how: how } }).eq('id', row.id);
    if (error) throw new Error(error.message);
  }
}

/** The right address goes on the child's record and in Contacts, so the next message arrives by itself. A login is never changed here. */
async function correctAddress(db: any, before: string, after: string): Promise<{ changed: number; login: boolean }> {
  const same = before.replace(/([\\%_])/g, '\\$1');
  const kids = await db.from('students').update({ parent_email: after }).ilike('parent_email', same).select('id');
  if (kids.error) throw new Error(kids.error.message);
  const { data: taken } = await db.from('customer_contact_book').select('id').ilike('email', after.replace(/([\\%_])/g, '\\$1')).limit(1);
  const book = taken?.length ? { data: [] } : await db.from('customer_contact_book').update({ email: after }).ilike('email', same).select('id');
  const { data: login } = await db.from('portal_users').select('id').ilike('email', same).limit(1);
  return { changed: (kids.data?.length ?? 0) + (book.data?.length ?? 0), login: !!login?.length };
}

/** POST { do: 'send' | 'address' | 'leave', id, to? } */
export async function POST(req: NextRequest) {
  const me = await office();
  if (!me) return reply({ error: 'Only the office can do this.' }, 403);
  const body = await req.json().catch(() => ({}));
  const db = createAdminClient() as any;
  try {
    const { data: row } = await db.from('communication_delivery_log').select('id, recipient, metadata').eq('id', String(body.id ?? '')).eq('channel', 'email').maybeSingle();
    if (!row) return reply({ error: 'That message is not here any more.' }, 404);
    const before = String(row.recipient ?? '').trim();
    if (body.do === 'leave') { await settle(db, before, 'left'); return reply({ ok: true, message: 'Taken off the list.' }); }
    if (body.do !== 'send' && body.do !== 'address') return reply({ error: 'Nothing to do.' }, 400);

    const to = String(body.to ?? before).trim().toLowerCase(), changed = to !== before.toLowerCase();
    if (!ADDRESS.test(to)) return reply({ error: 'That is not a full email address.' }, 400);
    if (isInAppEmail(to)) return reply({ error: 'That is a login name. Type the person’s own email.' }, 400);
    if (body.do === 'address' && !changed) return reply({ error: 'Type the right address first.' }, 400);

    if (body.do === 'send') {
      const { data: copy } = await db.from('email_copies').select('html').eq('delivery_id', row.id).maybeSingle();
      // Never send a letter that only says "we are sending our message again".
      if (!copy?.html) return reply({ error: 'The words of this email were not kept, so it cannot be sent again. Please write a new one.' }, 409);
      await notificationsService.sendExternalEmail({ to, subject: String(row.metadata?.subject || 'A message from Rillcod Technologies'), html: copy.html, automated: false, eventType: 'sent_again', referenceId: row.id });
    }
    const fixed = changed ? await correctAddress(db, before, to) : null;
    await settle(db, before, body.do === 'send' ? 'sent again' : 'address corrected');
    return reply({ ok: true, message: [
      body.do === 'send' ? `Sent to ${to}.` : 'Saved.',
      fixed?.changed ? 'New messages will use this address.' : '',
      fixed?.login ? 'Their login still uses the old address. Change it on their account.' : '',
    ].filter(Boolean).join(' ') });
  } catch (cause) {
    console.error('[email-log]', cause);
    return reply({ error: cause instanceof Error && body.do === 'send' ? cause.message : 'It was not saved. Please try again.' }, 500);
  }
}
