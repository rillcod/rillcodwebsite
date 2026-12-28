import { NextRequest, NextResponse } from 'next/server';
import { billingDocsDb, requireBillingDocsCaller } from '@/lib/billing/docs-auth';
import { docsToList } from '@/lib/finance/record-payment';
import { getCallerSchoolIds } from '@/lib/auth/school-scope';
import {
  deleteWorkspaceRecord,
  listWorkspaceRecords,
  parseKeyForSchool,
  writeWorkspaceRecord,
} from '@/lib/finance/workspace-store';

/**
 * Finance Document Center workspace records (SBS registers, pricing, Split & Settlement
 * inputs, manual receipt ledger) — the database copy behind the document editors.
 *
 * GET    ?schoolId=            → every record for the school, deleted ones as tombstones
 * PUT    { key, payload, baseRevision } → create / update (409 on a stale revision)
 * DELETE ?key=&baseRevision=   → soft delete (restorable from history)
 *
 * Admin: any school. Teacher / school partner: only their own school(s).
 */

async function authorize(schoolId: string | null | undefined) {
  const caller = await requireBillingDocsCaller();
  // 401, not 403: an expired session must keep the device's unsaved changes waiting.
  if (!caller) return { error: NextResponse.json({ error: 'Please sign in again' }, { status: 401 }) };
  if (!schoolId) return { error: NextResponse.json({ error: 'schoolId is required' }, { status: 400 }) };
  const scope = await getCallerSchoolIds(caller);
  if (!scope.unrestricted && !scope.schoolIds.includes(schoolId)) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }
  return { caller };
}

function notMigrated(message: string) {
  return /does not exist|schema cache/i.test(message);
}

export async function GET(req: NextRequest) {
  const schoolId = new URL(req.url).searchParams.get('schoolId');
  const auth = await authorize(schoolId);
  if (auth.error) return auth.error;
  try {
    const records = await listWorkspaceRecords(billingDocsDb(), schoolId!);
    return NextResponse.json({ data: { records, serverTime: new Date().toISOString() } });
  } catch (err: any) {
    const message = err?.message || 'Failed to load finance workspace';
    if (notMigrated(message)) {
      return NextResponse.json({ error: 'Finance workspace table not migrated yet', code: 'NOT_MIGRATED' }, { status: 503 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const parsed = parseKeyForSchool(body?.key);
  if (!parsed) return NextResponse.json({ error: 'Unknown record key' }, { status: 400 });
  const auth = await authorize(parsed.schoolId);
  if (auth.error) return auth.error;

  const baseRevision = Number.isInteger(body?.baseRevision) ? Number(body.baseRevision) : null;
  const result = await writeWorkspaceRecord(billingDocsDb(), {
    parsed,
    payload: body?.payload,
    baseRevision,
    actorId: auth.caller!.id,
  });
  if (!result.ok) {
    if (result.status === 500 && notMigrated(result.error)) {
      return NextResponse.json({ error: 'Finance workspace table not migrated yet', code: 'NOT_MIGRATED' }, { status: 503 });
    }
    return NextResponse.json({ error: result.error, record: result.record ?? null }, { status: result.status });
  }
  // The document itself is safe already. If the list is busy, the payments page still reads the document directly.
  if (parsed.kind === 'manual_receipts') await docsToList(billingDocsDb(), parsed.schoolId, `${parsed.academicYear}-${parsed.termNumber}`, body.payload, auth.caller!.id).catch((cause) => console.error('[finance workspace] receipts not copied to the list', cause));
  return NextResponse.json({ data: result.record });
}

export async function DELETE(req: NextRequest) {
  const sp = new URL(req.url).searchParams;
  const parsed = parseKeyForSchool(sp.get('key'));
  if (!parsed) return NextResponse.json({ error: 'Unknown record key' }, { status: 400 });
  const auth = await authorize(parsed.schoolId);
  if (auth.error) return auth.error;
  const rawBase = sp.get('baseRevision');
  const baseRevision = rawBase != null && /^\d+$/.test(rawBase) ? Number(rawBase) : null;
  const result = await deleteWorkspaceRecord(billingDocsDb(), { parsed, baseRevision, actorId: auth.caller!.id });
  if (!result.ok) {
    return NextResponse.json({ error: result.error, record: result.record ?? null }, { status: result.status });
  }
  return NextResponse.json({ data: result.record });
}
