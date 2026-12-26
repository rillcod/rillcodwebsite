import { NextResponse } from 'next/server';
import { withApiProxy } from '@/lib/api-wrapper';
import { techNow } from '@/lib/lessons/tech-now';

/** GET /api/tech-now?topic=Loops: the newest true story that fits a lesson, so older lessons stay current. */
async function getHandler(req: Request) {
  const topic = (new URL(req.url).searchParams.get('topic') ?? '').slice(0, 200);
  const [story] = topic ? await techNow(topic, 1) : [];
  return NextResponse.json({ data: story ?? null }, { headers: { 'Cache-Control': 'private, max-age=21600' } });
}

export const GET = (req: any, ctx: any) => withApiProxy(getHandler, { requireAuth: true, requireTenant: false })(req, ctx);
