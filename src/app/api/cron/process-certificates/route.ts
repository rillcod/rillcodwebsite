import { NextRequest, NextResponse } from 'next/server';
import { tellFamilies } from '@/lib/certificates/server';
import { runMonitoredCron } from '@/lib/operations/cron-monitor';
import { cronInterval } from '@/lib/operations/cron-registry';
import { extractCronSecret, isValidCronSecret } from '@/lib/server/cron-auth';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

/** GET or POST /api/cron/process-certificates: tells families about certificates the office has just given. */
export async function GET(req: NextRequest) {
  return runMonitoredCron('process-certificates', cronInterval('process-certificates'), () => tell(req));
}
export const POST = GET;

async function tell(req: NextRequest) {
  if (!isValidCronSecret(extractCronSecret(req))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    return NextResponse.json({ success: true, ...(await tellFamilies(createAdminClient())) });
  } catch (error) {
    console.error('[cron/process-certificates]', error);
    return NextResponse.json({ error: 'Families could not be told about their certificates.' }, { status: 500 });
  }
}
