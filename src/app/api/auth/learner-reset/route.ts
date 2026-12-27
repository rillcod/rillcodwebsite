import { NextRequest, NextResponse } from 'next/server';
import { brandContact } from '@/config/brand';
import { askLearnerReset, findLearner, finishLearnerReset } from '@/lib/auth/learner-reset';
import { RateLimitError } from '@/lib/errors';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';

export const dynamic = 'force-dynamic';

const text = (value: unknown, most = 200) => (typeof value === 'string' ? value.slice(0, most) : '');

/** Ask for a learner's reset ({ login }), or finish it from the parent's link ({ token, password }). */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const db = createAdminClient();
  try {
    // A whole class may share one school internet address.
    await checkCustomRateLimit({ key: `learner-reset:${getClientIp(request)}`, max: 40, window: 600 });
    const token = text(body?.token);
    if (token) {
      const password = text(body.password, 100);
      if (password.length < 8) return NextResponse.json({ error: 'The password needs at least 8 characters.' }, { status: 400 });
      const done = await finishLearnerReset(db, token, password, { full_name: text(body.full_name, 120), gender: text(body.gender, 20), date_of_birth: text(body.date_of_birth, 20) });
      if (!done) return NextResponse.json({ error: 'This link has been used or is too old. Ask for a new one.', expired: true }, { status: 410 });
      return NextResponse.json(done);
    }
    const learner = await findLearner(db, text(body?.login, 120));
    if (!learner) return NextResponse.json({ error: `We cannot find a learner with that login. Check the spelling. Teachers and schools, please call ${brandContact.phone}.` }, { status: 404 });
    // Whoever is asking, one family gets at most three of these in an hour.
    await checkCustomRateLimit({ key: `learner-reset-for:${learner.id}`, max: 3, window: 3600 });
    const site = (process.env.NEXT_PUBLIC_APP_URL || 'https://www.rillcod.com').replace(/\/$/, '');
    return NextResponse.json(await askLearnerReset(db, learner, site));
  } catch (cause) {
    if (cause instanceof RateLimitError) return NextResponse.json({ error: 'Please wait a while before trying again.' }, { status: 429 });
    console.error('[learner-reset]', cause);
    return NextResponse.json({ error: 'It did not work just now. Please try again.' }, { status: 500 });
  }
}
