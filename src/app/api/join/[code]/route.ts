import { NextRequest, NextResponse } from 'next/server';
import { answerJoin, openJoin, tappedJoin } from '@/lib/parents/join';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ code: string }> };
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
const NO_CODE = 'We do not know this code. Please check it, or ask the teacher.';

/** The page a parent opens from the class link, the square code or the printed note. It never lists a child. */
export async function GET(req: NextRequest, { params }: Params) {
  try { await checkCustomRateLimit({ key: `join-open:${getClientIp(req)}`, max: 120, window: 600 }); } catch { return reply({ error: 'Too many tries. Please wait a few minutes.' }, 429); }
  try {
    const page = await openJoin(createAdminClient(), (await params).code);
    return page ? reply({ data: { code: page.code, className: page.className, school: page.schoolName } }) : reply({ error: NO_CODE }, 404);
  } catch (error) {
    console.error('[join] open', error);
    return reply({ error: 'The page did not open. Please try again.' }, 500);
  }
}

/** POST { child, parent, phone, email } | { tapped: id } */
export async function POST(req: NextRequest, { params }: Params) {
  try { await checkCustomRateLimit({ key: `join-send:${getClientIp(req)}`, max: 30, window: 600 }); } catch { return reply({ error: 'Too many tries. Please wait a few minutes.' }, 429); }
  try {
    const db = createAdminClient(), page = await openJoin(db, (await params).code);
    if (!page) return reply({ error: NO_CODE }, 404);
    const body = await req.json().catch(() => ({}));
    if (body.tapped) {
      if (/^[0-9a-f-]{36}$/i.test(String(body.tapped))) await tappedJoin(db, page, String(body.tapped));
      return reply({ ok: true });
    }
    const result = await answerJoin(db, page, { child: String(body.child ?? ''), parent: String(body.parent ?? ''), phone: String(body.phone ?? ''), email: String(body.email ?? '') });
    return 'error' in result ? reply({ error: result.error }, 400) : reply({ data: result });
  } catch (error) {
    console.error('[join] send', error);
    return reply({ error: 'It was not sent. Please try again.' }, 500);
  }
}
