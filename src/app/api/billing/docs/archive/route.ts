import { NextRequest, NextResponse } from 'next/server';
import { billingDocsDb, requireBillingDocsCaller } from '@/lib/billing/docs-auth';
import { getCallerSchoolIds } from '@/lib/auth/school-scope';
import { logAudit } from '@/lib/audit/log';
import { deriveDocCoverage } from '@/lib/billing/doc-coverage';
import { archiveDuplicateDocs, type ArchivedDuplicate } from '@/lib/billing/archive-dedupe';

/**
 * GET /api/billing/docs/archive
 * Admin: all recent docs (optional ?schoolId=).
 * School: only their school's docs.
 * Optional ?ref=DOC-REF returns a single doc (with html_body).
 *
 * POST /api/billing/docs/archive — admin only, create/upsert by doc_ref (stores html_body + entry_snapshot).
 * PATCH /api/billing/docs/archive — admin only, update existing doc in-place (including changing doc_type/variant, entry_snapshot, or restoring archived=false).
 * DELETE /api/billing/docs/archive?ref=… or ?id=… — admin only, soft-archive by default, or permanent delete when ?permanent=1.
 */
const DB_DOC_TYPES = ['payment_register', 'attendance_roster', 'billing_statement'] as const;

function normalizeDocTypeForDb(rawType: string): { dbType: string; variant: string } | null {
  const t = rawType.trim();
  if ((DB_DOC_TYPES as readonly string[]).includes(t)) {
    return { dbType: t, variant: t };
  }
  if (t === 'fee_slips') {
    return { dbType: 'billing_statement', variant: 'fee_slips' };
  }
  if (t === 'manual_sheet') {
    return { dbType: 'payment_register', variant: 'manual_sheet' };
  }
  if (t === 'settlement_pack') {
    return { dbType: 'billing_statement', variant: 'settlement_pack' };
  }
  return null;
}
/** Record what the document covers (section + terms) so duplicates can be found reliably. */
function withCoverage(docRef: string, termLabel: unknown, meta: Record<string, unknown>): Record<string, unknown> {
  const coverage = deriveDocCoverage({
    doc_ref: docRef,
    term_label: typeof termLabel === 'string' ? termLabel : null,
    metadata: { ...meta, coverage: undefined },
  });
  return coverage ? { ...meta, coverage } : meta;
}

/** After a save: archive older copies this document replaces. Never fails the save itself. */
async function archiveReplaced(
  db: ReturnType<typeof billingDocsDb>,
  schoolId: unknown,
  ref: string,
  actorId: string,
): Promise<ArchivedDuplicate[]> {
  if (typeof schoolId !== 'string' || !schoolId) return [];
  try {
    return await archiveDuplicateDocs(db, { schoolId, causedByRef: ref, actorId });
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  const caller = await requireBillingDocsCaller();
  if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { searchParams } = new URL(req.url);
  const schoolIdParam = searchParams.get('schoolId');
  const docRef = searchParams.get('ref');
  const includeHtml = searchParams.get('includeHtml') === '1' || Boolean(docRef);
  const limit = Math.min(parseInt(searchParams.get('limit') || '20', 10) || 20, 100);
  const includeArchived = caller.role === 'admin' && searchParams.get('includeArchived') === '1';
  const scope = await getCallerSchoolIds(caller);
  const db = billingDocsDb();

  const selectCols = includeHtml
    ? '*'
    : 'id, doc_ref, doc_type, school_id, school_name, term_label, amount, currency, invoice_number, student_count, period_label, due_date, created_by, created_at, metadata';

  if (docRef) {
    let one = db.from('billing_document_archive').select('*').eq('doc_ref', docRef).maybeSingle();
    if (!scope.unrestricted) {
      if (scope.schoolIds.length === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      one = db
        .from('billing_document_archive')
        .select('*')
        .eq('doc_ref', docRef)
        .in('school_id', scope.schoolIds)
        .maybeSingle();
    }
    const { data, error } = await one;
    if (error) {
      if (error.code === '42P01' || /does not exist/i.test(error.message)) {
        return NextResponse.json({ error: 'Archive table not migrated yet' }, { status: 503 });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (!includeArchived && (data.metadata as Record<string, unknown> | null)?.archived === true) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    return NextResponse.json({ data });
  }

  let q = db
    .from('billing_document_archive')
    .select(selectCols)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (!scope.unrestricted) {
    if (scope.schoolIds.length === 0) return NextResponse.json({ data: [] });
    q = q.in('school_id', scope.schoolIds);
  }
  if (schoolIdParam) q = q.eq('school_id', schoolIdParam);
  // Filter here, not after the limit: archived copies must not push current documents off the list.
  if (!includeArchived) q = q.or('metadata->>archived.is.null,metadata->>archived.neq.true');

  const { data, error } = await q;
  if (error) {
    if (error.code === '42P01' || /does not exist/i.test(error.message)) {
      return NextResponse.json({ data: [], warning: 'Archive table not migrated yet' });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ data: data ?? [] });
}

export async function POST(req: NextRequest) {
  const caller = await requireBillingDocsCaller({ adminOnly: true });
  if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const docRef = String(body.doc_ref || body.ref || '').trim();
  const rawDocType = String(body.doc_type || body.type || '').trim();
  if (!docRef || !rawDocType) {
    return NextResponse.json({ error: 'doc_ref and doc_type are required' }, { status: 400 });
  }
  const normalized = normalizeDocTypeForDb(rawDocType);
  if (!normalized) {
    return NextResponse.json({ error: 'Invalid doc_type' }, { status: 400 });
  }

  const htmlRaw = typeof body.html === 'string' ? body.html : (typeof body.html_body === 'string' ? body.html_body : null);
  // Strip auto-print scripts so reopening does not immediately print.
  const htmlBody = htmlRaw
    ? htmlRaw.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    : null;

  const baseMeta = body.metadata && typeof body.metadata === 'object' ? body.metadata as Record<string, unknown> : {};
  const row: Record<string, unknown> = {
    doc_ref: docRef,
    doc_type: normalized.dbType,
    school_id: body.school_id || null,
    school_name: body.school_name || body.school || null,
    term_label: body.term_label || body.term || null,
    amount: body.amount != null ? Number(body.amount) : null,
    currency: body.currency || 'NGN',
    invoice_number: body.invoice_number || body.invoiceNumber || null,
    student_count: body.student_count != null ? Number(body.student_count) : null,
    period_label: body.period_label || body.period || null,
    due_date: body.due_date || body.dueDate || null,
    metadata: withCoverage(docRef, body.term_label || body.term || null, {
      ...baseMeta,
      variant: typeof baseMeta.variant === 'string' && baseMeta.variant ? baseMeta.variant : normalized.variant,
      has_html: Boolean(htmlBody),
      // Saving again under an archived ref brings it back as the current copy.
      archived: false,
    }),
    created_by: caller.id,
  };
  if (htmlBody != null) row.html_body = htmlBody;

  const db = billingDocsDb();
  let { data, error } = await db
    .from('billing_document_archive')
    .upsert(row, { onConflict: 'doc_ref' })
    .select('id, doc_ref, doc_type, school_name, term_label, amount, currency, invoice_number, student_count, period_label, due_date, created_at')
    .maybeSingle();

  // Fallback if html_body column not migrated yet — store HTML in metadata.
  if (error && htmlBody && /html_body|column/i.test(error.message)) {
    const fallback = {
      ...row,
      metadata: {
        ...(typeof row.metadata === 'object' && row.metadata ? row.metadata as object : {}),
        html: htmlBody,
      },
    };
    delete (fallback as { html_body?: string }).html_body;
    const retry = await db
      .from('billing_document_archive')
      .upsert(fallback, { onConflict: 'doc_ref' })
      .select('id, doc_ref, doc_type, school_name, term_label, amount, currency, invoice_number, student_count, period_label, due_date, created_at')
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    if (error.code === '42P01' || /does not exist/i.test(error.message)) {
      return NextResponse.json({ error: 'Archive table not migrated yet', code: 'NOT_MIGRATED' }, { status: 503 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const replaced = await archiveReplaced(db, row.school_id, docRef, caller.id);
  return NextResponse.json({ data, replaced });
}

export async function PATCH(req: NextRequest) {
  const caller = await requireBillingDocsCaller({ adminOnly: true });
  if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  const docRef = String(body.doc_ref || body.ref || '').trim();
  if (!id && !docRef) {
    return NextResponse.json({ error: 'id or doc_ref is required' }, { status: 400 });
  }

  const db = billingDocsDb();
  const lookup = id
    ? await db.from('billing_document_archive').select('id, doc_ref, doc_type, metadata').eq('id', id).maybeSingle()
    : await db.from('billing_document_archive').select('id, doc_ref, doc_type, metadata').eq('doc_ref', docRef).maybeSingle();

  if (lookup.error) {
    if (lookup.error.code === '42P01' || /does not exist/i.test(lookup.error.message)) {
      return NextResponse.json({ error: 'Archive table not migrated yet', code: 'NOT_MIGRATED' }, { status: 503 });
    }
    return NextResponse.json({ error: lookup.error.message }, { status: 500 });
  }
  const existing = lookup.data;
  if (!existing) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  }

  const existingMeta = existing.metadata && typeof existing.metadata === 'object'
    ? existing.metadata as Record<string, unknown>
    : {};
  const incomingMeta = body.metadata && typeof body.metadata === 'object'
    ? body.metadata as Record<string, unknown>
    : {};

  const patchRow: Record<string, unknown> = {};
  let nextVariant = typeof incomingMeta.variant === 'string' && incomingMeta.variant
    ? incomingMeta.variant
    : (typeof existingMeta.variant === 'string' && existingMeta.variant ? existingMeta.variant : existing.doc_type);

  const rawDocType = typeof body.doc_type === 'string' ? body.doc_type.trim()
    : (typeof body.type === 'string' ? body.type.trim() : '');
  if (rawDocType) {
    const normalized = normalizeDocTypeForDb(rawDocType);
    if (!normalized) {
      return NextResponse.json({ error: 'Invalid doc_type' }, { status: 400 });
    }
    patchRow.doc_type = normalized.dbType;
    nextVariant = typeof incomingMeta.variant === 'string' && incomingMeta.variant
      ? incomingMeta.variant
      : normalized.variant;
  }

  if (typeof body.new_doc_ref === 'string' && body.new_doc_ref.trim()) {
    patchRow.doc_ref = body.new_doc_ref.trim();
  }
  if (body.school_id !== undefined) patchRow.school_id = body.school_id || null;
  if (body.school_name !== undefined || body.school !== undefined) {
    patchRow.school_name = body.school_name ?? body.school ?? null;
  }
  if (body.term_label !== undefined || body.term !== undefined) {
    patchRow.term_label = body.term_label ?? body.term ?? null;
  }
  if (body.amount !== undefined) {
    patchRow.amount = body.amount != null && body.amount !== '' ? Number(body.amount) : null;
  }
  if (body.currency !== undefined) patchRow.currency = body.currency || 'NGN';
  if (body.invoice_number !== undefined || body.invoiceNumber !== undefined) {
    patchRow.invoice_number = body.invoice_number ?? body.invoiceNumber ?? null;
  }
  if (body.student_count !== undefined) {
    patchRow.student_count = body.student_count != null ? Number(body.student_count) : null;
  }
  if (body.period_label !== undefined || body.period !== undefined) {
    patchRow.period_label = body.period_label ?? body.period ?? null;
  }
  if (body.due_date !== undefined || body.dueDate !== undefined) {
    patchRow.due_date = body.due_date ?? body.dueDate ?? null;
  }

  const htmlRaw = typeof body.html === 'string' ? body.html : (typeof body.html_body === 'string' ? body.html_body : null);
  const htmlBody = htmlRaw
    ? htmlRaw.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    : null;
  if (htmlBody != null) {
    patchRow.html_body = htmlBody;
  }

  const updatedAt = new Date().toISOString();
  const nextMeta: Record<string, unknown> = {
    ...existingMeta,
    ...incomingMeta,
    variant: nextVariant,
    has_html: htmlBody != null ? true : Boolean(existingMeta.has_html),
    updated_at: updatedAt,
    updated_by: caller.id,
  };
  if (body.archived === false) {
    nextMeta.archived = false;
    nextMeta.restored_at = updatedAt;
    nextMeta.restored_by = caller.id;
  } else if (body.archived === true) {
    nextMeta.archived = true;
    nextMeta.archived_at = updatedAt;
    nextMeta.archived_by = caller.id;
  }
  const finalRef = (patchRow.doc_ref as string) || existing.doc_ref;
  patchRow.metadata = withCoverage(finalRef, patchRow.term_label ?? null, nextMeta);

  let { data, error } = await db
    .from('billing_document_archive')
    .update(patchRow)
    .eq('id', existing.id)
    .select('id, doc_ref, doc_type, school_id, school_name, term_label, amount, currency, invoice_number, student_count, period_label, due_date, created_at, metadata')
    .maybeSingle();

  if (error && htmlBody && /html_body|column/i.test(error.message)) {
    const fallback = {
      ...patchRow,
      metadata: {
        ...(patchRow.metadata as Record<string, unknown>),
        html: htmlBody,
      },
    };
    delete (fallback as { html_body?: string }).html_body;
    const retry = await db
      .from('billing_document_archive')
      .update(fallback)
      .eq('id', existing.id)
      .select('id, doc_ref, doc_type, school_id, school_name, term_label, amount, currency, invoice_number, student_count, period_label, due_date, created_at, metadata')
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await logAudit(db as any, {
    action: 'update_billing_document',
    actorId: caller.id,
    resourceType: 'billing_document',
    resourceId: existing.id,
    oldValue: String(existingMeta.variant || existing.doc_type),
    newValue: String(nextVariant),
    newValues: {
      doc_ref: (patchRow.doc_ref as string) || existing.doc_ref,
      doc_type: (patchRow.doc_type as string) || existing.doc_type,
      variant: nextVariant,
      updated_at: updatedAt,
    },
  });

  const replaced = body.archived === true
    ? []
    : await archiveReplaced(db, (data as { school_id?: string | null } | null)?.school_id, finalRef, caller.id);
  return NextResponse.json({ data, replaced });
}

export async function DELETE(req: NextRequest) {
  const caller = await requireBillingDocsCaller({ adminOnly: true });
  if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { searchParams } = new URL(req.url);
  const docRef = searchParams.get('ref');
  const id = searchParams.get('id');
  const permanent = searchParams.get('permanent') === '1' || searchParams.get('permanent') === 'true';
  if (!docRef && !id) {
    return NextResponse.json({ error: 'ref or id is required' }, { status: 400 });
  }

  const db = billingDocsDb();
  const lookup = id
    ? await db.from('billing_document_archive').select('id, doc_ref, school_name, metadata').eq('id', id).maybeSingle()
    : await db.from('billing_document_archive').select('id, doc_ref, school_name, metadata').eq('doc_ref', docRef!).maybeSingle();
  const record = lookup.data;
  if (!record && !lookup.error) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const metadata = record?.metadata && typeof record.metadata === 'object' ? record.metadata as Record<string, unknown> : {};
  const result = lookup.error
    ? { error: lookup.error }
    : permanent
      ? await db.from('billing_document_archive').delete().eq('id', record!.id)
      : await db.from('billing_document_archive').update({ metadata: { ...metadata, archived: true, archived_at: new Date().toISOString(), archived_by: caller.id } }).eq('id', record!.id);
  const { error } = result;
  if (error) {
    if (error.code === '42P01' || /does not exist/i.test(error.message)) {
      return NextResponse.json({ error: 'Archive table not migrated yet', code: 'NOT_MIGRATED' }, { status: 503 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  await logAudit(db as any, {
    action: permanent ? 'delete_billing_document' : 'archive_billing_document',
    actorId: caller.id,
    resourceType: 'billing_document',
    resourceId: record!.id,
    oldValue: metadata.archived === true ? 'archived' : 'active',
    newValue: permanent ? 'deleted' : 'archived',
    newValues: {
      doc_ref: record!.doc_ref,
      school_name: record!.school_name ?? null,
      record_preserved: !permanent,
      permanent,
    },
  });
  return NextResponse.json({ success: true, action: permanent ? 'deleted' : 'archived' });
}
