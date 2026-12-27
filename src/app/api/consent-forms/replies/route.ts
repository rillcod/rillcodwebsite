import { NextRequest, NextResponse } from 'next/server';
import { answerReply, loadReplies } from '@/lib/consent/reply-actions';
import { crmAuthErrorResponse, requireCustomerBookCaller } from '@/lib/crm/auth';
import { getCallerSchoolIds } from '@/lib/crm/scope';
import { joinFormFamilies } from '@/lib/parents/form-families';

export const dynamic = 'force-dynamic';

async function scope() {
  const { caller, db } = await requireCustomerBookCaller();
  const schools = await getCallerSchoolIds(db as any, caller);
  return { caller, db: db as any, only: { schoolIds: schools === 'all' ? undefined : schools } };
}

/** Children on forms who have not reached their place yet. */
export async function GET() {
  try {
    const { db, only } = await scope();
    return NextResponse.json({ children: (await loadReplies(db, only)).list });
  } catch (e) {
    return crmAuthErrorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { caller, db, only } = await scope();
    const body = await req.json().catch(() => ({}));
    if (body.action === 'sure') return NextResponse.json({ joined: (await joinFormFamilies(db, only)).joined });
    const done = await answerReply(db, only, caller, body);
    return done.ok ? NextResponse.json(done) : NextResponse.json({ error: done.error }, { status: done.status });
  } catch (e) {
    return crmAuthErrorResponse(e);
  }
}
