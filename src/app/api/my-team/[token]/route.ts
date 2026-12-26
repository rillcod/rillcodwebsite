import { NextRequest, NextResponse } from 'next/server';
import { readTeamLink } from '@/lib/practice/link';
import { createAdminClient } from '@/lib/supabase/admin';
import { isReady, withAnswers } from '@/lib/teams/team-work';
import { changeProgress } from '@/lib/teams/term-teams';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** { step, answers } — what the team wrote for the step it is on. The signed link is the key; it can open no other team. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const id = readTeamLink((await params).token);
    if (!id) return reply({ error: 'This link is not right. Ask your teacher for a new one.' }, 404);
    try {
      // A whole class behind one school connection saves together.
      await checkCustomRateLimit({ key: `my-team:${getClientIp(req)}`, max: 400, window: 600 });
    } catch {
      return reply({ error: 'Too many tries. Please wait a few minutes.' }, 429);
    }
    const body = await req.json().catch(() => ({}));
    const { progress, problem } = await changeProgress(createAdminClient() as any, id, (now) => withAnswers(now, String(body.step ?? ''), body.answers));
    if (!progress) return reply({ error: problem }, 400);
    return reply({ data: { ready: isReady(progress) } });
  } catch (error) {
    console.error('[my-team]', error);
    return reply({ error: 'That was not saved. Please try again.' }, 500);
  }
}
