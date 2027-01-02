import { NextRequest, NextResponse } from 'next/server';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';
import { RateLimitError } from '@/lib/errors';
import { getSpecialProgramBySlug, specialProgramsAdminClient } from '@/lib/special-programs/queries';
import { bookingsOf, ofChild, teachersBusy } from '@/lib/special-programs/private-bookings';
import { freeTimes, isPaid, privateOf } from '@/lib/special-programs/private-lessons';

export const dynamic = 'force-dynamic';

/**
 * GET /api/online-classes/times?slug=… — the lesson times that are still free, without saying whose they are.
 * With &again=<booking>, a family carrying on also gets the times they have now.
 */
export async function GET(req: NextRequest) {
  try {
    await checkCustomRateLimit({ key: `private-times:${getClientIp(req)}`, max: 60, window: 600 });
  } catch (error) {
    if (error instanceof RateLimitError) return NextResponse.json({ error: 'Please wait a few minutes, then try again.' }, { status: 429 });
  }
  try {
    const params = new URL(req.url).searchParams;
    const page = await getSpecialProgramBySlug(params.get('slug') ?? '', { requirePublished: true });
    const lessons = page && privateOf(page);
    if (!page || !lessons) return NextResponse.json({ error: 'Private lessons are not open.' }, { status: 404 });
    const db = specialProgramsAdminClient();
    const all = await bookingsOf(db, page);
    const before = all.find((b) => b.id === params.get('again') && isPaid(b));
    const mine = before ? ofChild(all, before) : [];
    const free = freeTimes(lessons, await teachersBusy(db, page, all, mine));
    const latest = mine.filter(isPaid).sort((a, b) => a.booking.until.localeCompare(b.booking.until)).at(-1);
    return NextResponse.json({
      teachers: free.map((t) => t.times),
      // First name only: this link may be passed on.
      again: latest ? { id: latest.id, child: latest.child.trim().split(/\s+/)[0], times: latest.booking.times, until: latest.booking.until, abroad: latest.abroad, months: latest.booking.months } : null,
    });
  } catch (error) {
    console.error('[private times]', error);
    return NextResponse.json({ error: 'The free times could not be loaded.' }, { status: 500 });
  }
}
