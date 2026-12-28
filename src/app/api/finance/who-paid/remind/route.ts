import { NextRequest, NextResponse } from 'next/server';
import { getCallerSchoolIds } from '@/lib/auth/school-scope';
import { billingDocsDb, requireBillingDocsCaller } from '@/lib/billing/docs-auth';
import { loadWhoPaid } from '@/lib/finance/load-who-paid';
import { loadContacts } from '@/lib/finance/reach';
import { familyLink } from '@/lib/finance/pay-link';
import { aboutReminder, emailFamilies, familyName } from '@/lib/finance/remind-families';
import { deliverReminder } from '@/lib/finance/reminders/orchestrator';
import { mayRemind, owes } from '@/lib/finance/who-paid';
import { manualWhatsAppUrl } from '@/lib/whatsapp/approval';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const MOST = 60;

/**
 * POST { school, term, by: 'email' | 'whatsapp', learners, words } — a soft reminder to families with no payment
 * written down. Email goes now. WhatsApp gives back a ready message for one family, for a person to send.
 */
export async function POST(req: NextRequest) {
  try {
    const caller = await requireBillingDocsCaller();
    if (!caller) return reply({ error: 'Please sign in again.' }, 401);
    if (!['admin', 'teacher'].includes(caller.role)) return reply({ error: 'Only the teacher and the office can write to families.' }, 403);
    const body = await req.json().catch(() => ({}));
    const school = String(body.school ?? ''), words = String(body.words ?? '').trim().slice(0, 1500);
    const scope = await getCallerSchoolIds(caller);
    if (!school || (!scope.unrestricted && !scope.schoolIds.includes(school))) return reply({ error: 'This school is not one of yours.' }, 403);
    if (words.length < 20) return reply({ error: 'Please write the message first.' }, 400);
    const by = body.by === 'whatsapp' ? 'whatsapp' : 'email';
    const db = billingDocsDb() as any;
    const page = await loadWhoPaid(db, school, { wanted: String(body.term ?? ''), role: caller.role });
    if (!page || page.term.key !== body.term) return reply({ error: 'This term could not be found.' }, 400);
    const asked = new Set((Array.isArray(body.learners) ? body.learners : []).map(String));
    const today = new Date().toISOString().slice(0, 10);
    // Checked again here: somebody may have paid, or been reminded, since the page was opened.
    const people = page.classes.flatMap((c) => c.people).filter((p) => asked.has(p.id) && owes(p) && mayRemind(p.reach, by, today)).slice(0, by === 'email' ? MOST : 1);
    if (!people.length) return reply({ error: 'Nobody here needs this message now.' }, 400);

    if (by === 'whatsapp') {
      const [one] = people, to = (await loadContacts(db, [one.id])).get(one.id)?.find((c) => c.phone);
      if (!to?.phone) return reply({ error: 'This family has no WhatsApp number.' }, 400);
      await deliverReminder({ ...aboutReminder(page, today, caller.id), entityId: one.id, channel: 'whatsapp', deliver: async () => {} });
      return reply({ data: { link: manualWhatsAppUrl(to.phone, `Hello ${familyName(to)}. ${words.replaceAll('{child}', one.name)}${body.link !== false ? `\n\n${page.terms.online ? 'Pay or send your receipt here' : 'Send your receipt here'}: ${familyLink(one.id, page.term.key)}` : ''}\n\nRillcod Technologies`) } });
    }
    const { sent, failed } = await emailFamilies(db, page, people, words, { today, by: caller.id, automated: false, link: body.link !== false });
    return reply({ data: { sent, failed, left: Math.max(0, asked.size - people.length) } });
  } catch (cause) {
    console.error('[who-paid remind]', cause);
    return reply({ error: 'The message was not sent. Please try again.' }, 500);
  }
}
