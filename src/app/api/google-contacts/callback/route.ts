import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { connectedOffice, STATE_COOKIE } from '@/lib/server/google-contacts-caller';
import { connectGoogle, googlePage, googleReady } from '@/lib/server/google-contacts';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

/** Google sends the person back here. Only the same person, on the same browser, can finish it. */
export async function GET(req: NextRequest) {
  const back = (said: string) => {
    const res = NextResponse.redirect(googlePage(said));
    res.cookies.set(STATE_COOKIE, '', { path: '/api/google-contacts', maxAge: 0 });
    return res;
  };
  const me = await connectedOffice();
  const { searchParams } = req.nextUrl;
  const kept = Buffer.from(req.cookies.get(STATE_COOKIE)?.value ?? ''), given = Buffer.from(`${me?.id}.${searchParams.get('state')}`);
  if (!me || !googleReady() || kept.length !== given.length || !timingSafeEqual(kept, given)) return back('again');
  const code = searchParams.get('code');
  if (!code) return back('no');
  try { return back(await connectGoogle(createAdminClient(), me.id, code)); } catch (cause) {
    console.error('[google-contacts] connect', cause);
    return back('again');
  }
}
