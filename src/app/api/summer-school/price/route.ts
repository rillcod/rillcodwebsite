import { NextRequest, NextResponse } from 'next/server';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';
import { RateLimitError } from '@/lib/errors';
import { getSpecialProgramBySlug, specialProgramsAdminClient } from '@/lib/special-programs/queries';
import { groupPrice } from '@/lib/special-programs/small-group';
import { isFamily, leftIn } from '@/lib/special-programs/places';
import { parentPhoneTail } from '@/lib/summer-school/registration-intake';

/**
 * POST /api/summer-school/price — what this family pays and how many places are left, before they pay.
 * It names nobody, asks for both the phone and the email, and is limited, so it cannot be used to look people up.
 */
export async function POST(req: NextRequest) {
  try {
    await checkCustomRateLimit({ key: `ss-price:${getClientIp(req)}`, max: 40, window: 600 });
  } catch (error) {
    if (error instanceof RateLimitError) return NextResponse.json({ error: 'Please wait a few minutes, then try again.' }, { status: 429 });
  }
  try {
    const body = await req.json();
    const page = await getSpecialProgramBySlug(String(body.slug ?? ''), { requirePublished: true });
    if (!page) return NextResponse.json({ error: 'This programme is not open.' }, { status: 404 });
    const db = specialProgramsAdminClient();
    const abroad = body.abroad === true;
    const [left, family] = await Promise.all([
      leftIn(db, page),
      !abroad && body.email && body.phone
        ? isFamily(db, page, { email: String(body.email), phoneTail: parentPhoneTail(body.phone), studentName: String(body.student_name ?? '') })
        : false,
    ]);
    return NextResponse.json({ left, ...groupPrice(page, { mode: String(body.mode || 'Online'), abroad, family }) });
  } catch (error) {
    console.error('[programme price]', error);
    return NextResponse.json({ error: 'The price could not be checked.' }, { status: 500 });
  }
}
