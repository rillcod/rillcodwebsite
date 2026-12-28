import { randomBytes, randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { brandContact } from '@/config/brand';
import { env } from '@/config/env';
import { CLASS_FEE } from '@/lib/finance/online-payment';
import { openFamilyLink, type FamilyFee } from '@/lib/finance/pay-link';
import { loadContacts } from '@/lib/finance/reach';
import { MOST_BYTES, receiptPhotoKey } from '@/lib/finance/receipt-photo';
import { changeRecord, pricingKey } from '@/lib/finance/record-payment';
import type { Claim } from '@/lib/finance/who-paid';
import { notifyStaffOfPayment } from '@/lib/payments/notify-staff';
import { createPendingPayment, removePendingPayment } from '@/lib/payments/pending-transaction';
import { r2Upload } from '@/lib/r2/client';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ token: string }> };
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
const CLOSED = 'This link does not open any more. Please ask the teacher for a new one.';
const paystack = (path: string, init?: RequestInit) => fetch(`https://api.paystack.co/transaction/${path}`, { ...init, headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000) }).then((r) => r.json());
const canPay = (f: FamilyFee) => !!env.PAYSTACK_SECRET_KEY && f.page.terms.online && f.left > 0;
/** What the family may see: their own child and nothing of the school. */
const show = (f: FamilyFee) => ({ child: f.one.name, school: f.page.schoolName, term: f.page.term.label, fee: f.one.fee, paid: f.paid, left: f.left, state: f.one.state, online: canPay(f), withFees: f.page.terms.how === 'school', claim: f.one.claim ? { on: f.one.claim.on, no: !!f.one.claim.no } : null });

/** GET — the family's page. `?reference=` is there when they come back from paying: it is checked with Paystack at once. */
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { token } = await params;
    try { await checkCustomRateLimit({ key: `fee-open:${getClientIp(req)}`, max: 120, window: 600 }); } catch { return reply({ error: 'Too many tries. Please wait a few minutes.' }, 429); }
    const db = createAdminClient() as any;
    let fee = await openFamilyLink(db, token);
    if (!fee) return reply({ error: CLOSED }, 404);
    const reference = req.nextUrl.searchParams.get('reference')?.slice(0, 80);
    if (reference) {
      const { data: tx, error } = await db.from('payment_transactions').select('id, amount, portal_user_id, payment_status, payment_gateway_response').eq('transaction_reference', reference).maybeSingle();
      if (error) throw new Error(error.message);
      if (tx && tx.portal_user_id === fee.one.id && tx.payment_gateway_response?.payment_type === CLASS_FEE && env.PAYSTACK_SECRET_KEY) {
        const said = await paystack(`verify/${encodeURIComponent(reference)}`).catch(() => null);
        if (said?.data?.status === 'success' && said.data.currency === 'NGN' && Number(said.data.amount) / 100 + 1 >= Number(tx.amount)) {
          const { processSuccessfulPayment } = await import('@/lib/payments/process-successful-payment');
          await processSuccessfulPayment(reference, 'paystack', said.data);
          fee = (await openFamilyLink(db, token)) ?? fee;
        }
      }
    }
    return reply({ data: show(fee) });
  } catch (cause) {
    console.error('[fee page]', cause);
    return reply({ error: 'The page could not be opened. Please try again.' }, 500);
  }
}

/** POST { do: 'pay', amount } starts an online payment. POST form { file, amount, date, receipt } tells the teacher it was paid already. */
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { token } = await params;
    try { await checkCustomRateLimit({ key: `fee-send:${getClientIp(req)}`, max: 20, window: 600 }); } catch { return reply({ error: 'Too many tries. Please wait a few minutes.' }, 429); }
    const db = createAdminClient() as any;
    const fee = await openFamilyLink(db, token);
    if (!fee) return reply({ error: CLOSED }, 404);
    const { page, one } = fee;

    if (req.headers.get('content-type')?.includes('application/json')) {
      const body = await req.json().catch(() => ({}));
      if (body.do !== 'pay' || !canPay(fee)) return reply({ error: 'There is nothing to pay online here.' }, 400);
      const amount = Math.round(Number(body.amount));
      if (!Number.isFinite(amount) || amount < Math.min(1000, fee.left) || amount > fee.left) return reply({ error: `Please type an amount from ₦${Math.min(1000, fee.left).toLocaleString('en-NG')} to ₦${fee.left.toLocaleString('en-NG')}.` }, 400);
      const parent = (await loadContacts(db, [one.id])).get(one.id)?.find((c) => c.email);
      const reference = `FEE-${page.term.key}-${randomBytes(5).toString('hex').toUpperCase()}`;
      const about = { payment_type: CLASS_FEE, term: page.term.key, term_label: page.term.label, student_name: one.name, program_title: `Rillcod class, ${page.term.label}`, ...(parent?.email && { parent_email: parent.email }) };
      const pending = await createPendingPayment(db, { portalUserId: one.id, schoolId: page.schoolId, amount, method: 'paystack', reference, metadata: about });
      if (!pending.ok) throw new Error(pending.error.message);
      const started = await paystack('initialize', { method: 'POST', body: JSON.stringify({
        email: parent?.email ?? brandContact.email, amount: amount * 100, currency: 'NGN', reference, callback_url: `${(process.env.NEXT_PUBLIC_APP_URL || 'https://www.rillcod.com').replace(/\/$/, '')}/fee/${encodeURIComponent(token)}`,
        metadata: { payment_type: CLASS_FEE, term: page.term.key, custom_fields: [{ display_name: 'Learner', variable_name: 'learner', value: one.name }, { display_name: 'School', variable_name: 'school', value: page.schoolName }, { display_name: 'Term', variable_name: 'term_label', value: page.term.label }] },
      }) }).catch(() => null);
      if (!started?.status || !started.data?.authorization_url) {
        await removePendingPayment(db, String((pending.data as { id: string }).id));
        return reply({ error: 'Online payment did not open. Please try again in a moment.' }, 502);
      }
      return reply({ data: { go: started.data.authorization_url } });
    }

    const form = await req.formData().catch(() => null);
    if (!form) return reply({ error: 'Please try again.' }, 400);
    if (one.state === 'paid' || one.state === 'free') return reply({ error: 'This is already marked as paid. Thank you.' }, 400);
    const file = form.get('file'), has = file instanceof File && file.size > 0, amount = Math.round(Number(String(form.get('amount') ?? '').replace(/[^\d.]/g, '')));
    const date = String(form.get('date') ?? '').slice(0, 10), receipt = String(form.get('receipt') ?? '').trim().slice(0, 60);
    // With a photo the teacher can read the amount, so a parent who only snaps it is not sent back.
    if (!Number.isFinite(amount) || amount > 10_000_000 || (amount <= 0 && !has)) return reply({ error: 'Please type how much you paid.' }, 400);
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return reply({ error: 'Please check the date.' }, 400);
    if (!has && page.terms.how !== 'school') return reply({ error: 'Please add a photo of the receipt.' }, 400);
    let photo: string | null = null;
    if (has) {
      photo = receiptPhotoKey(page.schoolId, randomUUID(), file.type);
      if (!photo) return reply({ error: 'Please use a photo (JPG, PNG or WebP).' }, 400);
      if (file.size > MOST_BYTES) return reply({ error: 'This photo is too big. Please take it again.' }, 400);
      await r2Upload(photo, Buffer.from(await file.arrayBuffer()), file.type, 'private, no-store');
    }
    // One question for each learner and term: sending again takes the place of the first.
    const claim: Claim = { uid: `sent-${randomUUID()}`, term: page.term.key, learner: one.id, amount, receipt, date, photo, on: new Date().toISOString() };
    const asked = !one.claim || one.claim.no;
    const done = await changeRecord<{ claims?: Claim[] }>(db, pricingKey(page.schoolId), null, (before) => ({ ...before, claims: [...(Array.isArray(before?.claims) ? before.claims : []).filter((c) => !(c.learner === one.id && c.term === page.term.key)), claim] }));
    if (!done.ok) return reply({ error: 'This was not sent. Please try again.' }, 500);
    if (asked) void notifyStaffOfPayment({ schoolId: page.schoolId, title: `${one.name}: a parent says this is paid`, message: amount > 0 ? `₦${amount.toLocaleString('en-NG')} for ${page.term.label} at ${page.schoolName}. Please check and approve it.` : `Only a photo of the receipt came, for ${page.term.label} at ${page.schoolName}. Please read it and fill in the amount.`, actionUrl: `/dashboard/finance?workspace=paid&school=${page.schoolId}&term=${page.term.key}` });
    return reply({ data: show({ ...fee, one: { ...one, claim } }) });
  } catch (cause) {
    console.error('[fee page]', cause);
    return reply({ error: 'This was not sent. Please try again.' }, 500);
  }
}
