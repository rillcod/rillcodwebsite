import { NextRequest, NextResponse } from 'next/server';
import { billingDocsDb, requireBillingDocsCaller } from '@/lib/billing/docs-auth';
import { archiveDuplicateDocs } from '@/lib/billing/archive-dedupe';
import { logAudit } from '@/lib/audit/log';

/**
 * POST /api/billing/docs/archive/dedupe — admin only.
 * Body: { schoolId?: string, dryRun?: boolean }
 * Archives saved documents that another document replaces (one document per term).
 * Archived copies are kept and can be restored from "Show Archived".
 */
export async function POST(req: NextRequest) {
  const caller = await requireBillingDocsCaller({ adminOnly: true });
  if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const schoolId = typeof body?.schoolId === 'string' && body.schoolId ? body.schoolId : null;
  const dryRun = body?.dryRun === true;

  const db = billingDocsDb();
  try {
    const archived = await archiveDuplicateDocs(db, { schoolId, actorId: caller.id, dryRun });
    if (!dryRun && archived.length > 0) {
      await logAudit(db as any, {
        action: 'archive_duplicate_billing_documents',
        actorId: caller.id,
        resourceType: 'billing_document',
        resourceId: schoolId,
        newValue: `${archived.length} archived`,
        newValues: { school_id: schoolId, archived },
      });
    }
    return NextResponse.json({ data: { archived, dryRun } });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Could not tidy up duplicates' }, { status: 500 });
  }
}
