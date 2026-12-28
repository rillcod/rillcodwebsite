import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { connectedOffice, STATE_COOKIE } from '@/lib/server/google-contacts-caller';
import { disconnectGoogle, googleConsentUrl, googleReady, googleStatus, updateGoogle } from '@/lib/server/google-contacts';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** GET: is a Google account joined, and how the last update went. */
export async function GET() {
  const me = await connectedOffice();
  if (!me) return reply({ error: 'Only the office can open this.' }, 403);
  try { return reply(await googleStatus(createAdminClient(), me.id)); } catch (cause) {
    console.error('[google-contacts] status', cause);
    return reply({ error: 'Google Contacts could not be checked.' }, 500);
  }
}

/** POST { do: 'start' | 'update' | 'stop' } */
export async function POST(req: NextRequest) {
  const me = await connectedOffice();
  if (!me) return reply({ error: 'Only the office can do this.' }, 403);
  if (!googleReady()) return reply({ error: 'Google Contacts is not set up yet.' }, 409);
  const what = (await req.json().catch(() => null))?.do;
  const db = createAdminClient();
  if (what === 'start') {
    const state = randomBytes(24).toString('base64url');
    const res = reply({ url: googleConsentUrl(state) });
    res.cookies.set(STATE_COOKIE, `${me.id}.${state}`, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/google-contacts', maxAge: 900 });
    return res;
  }
  try {
    if (what === 'stop') { await disconnectGoogle(db, me.id); return reply(await googleStatus(db, me.id)); }
    if (what !== 'update') return reply({ error: 'Nothing to do.' }, 400);
    const done = await updateGoogle(db, me);
    if (done === 'busy') return reply({ error: 'An update is already running. Look again in a few minutes.' }, 409);
    if (done === 'off') return reply({ error: 'Connect Google first.' }, 409);
    return reply(await googleStatus(db, me.id));
  } catch (cause) {
    console.error('[google-contacts]', what, cause);
    return reply({ error: what === 'update' && cause instanceof Error ? cause.message : 'That did not work. Please try again.' }, 502);
  }
}
