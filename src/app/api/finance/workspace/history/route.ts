import { NextRequest, NextResponse } from 'next/server';
import { billingDocsDb, requireBillingDocsCaller } from '@/lib/billing/docs-auth';
import { getCallerSchoolIds } from '@/lib/auth/school-scope';
import { listWorkspaceHistory, parseKeyForSchool, restoreWorkspaceRevision } from '@/lib/finance/workspace-store';

/**
 * GET  ?key=                 → the record plus its version history (newest first)
 * POST { key, revision }     → restore that version as a new version (history is never rewritten)
 */
async function authorizeKey(rawKey: unknown) {
  const parsed = parseKeyForSchool(rawKey);
  if (!parsed) return { error: NextResponse.json({ error: 'Unknown record key' }, { status: 400 }) };
  const caller = await requireBillingDocsCaller();
  // 401, not 403: an expired session must keep the device's unsaved changes waiting.
  if (!caller) return { error: NextResponse.json({ error: 'Please sign in again' }, { status: 401 }) };
  const scope = await getCallerSchoolIds(caller);
  if (!scope.unrestricted && !scope.schoolIds.includes(parsed.schoolId)) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }
  return { parsed, caller };
}

export async function GET(req: NextRequest) {
  const auth = await authorizeKey(new URL(req.url).searchParams.get('key'));
  if (auth.error) return auth.error;
  try {
    const data = await listWorkspaceHistory(billingDocsDb(), auth.parsed!.key);
    return NextResponse.json({ data });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to load history' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const auth = await authorizeKey(body?.key);
  if (auth.error) return auth.error;
  const revision = Number(body?.revision);
  if (!Number.isInteger(revision) || revision < 1) {
    return NextResponse.json({ error: 'revision is required' }, { status: 400 });
  }
  const result = await restoreWorkspaceRevision(billingDocsDb(), {
    parsed: auth.parsed!,
    revision,
    actorId: auth.caller!.id,
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.error, record: result.record ?? null }, { status: result.status });
  }
  return NextResponse.json({ data: result.record });
}
