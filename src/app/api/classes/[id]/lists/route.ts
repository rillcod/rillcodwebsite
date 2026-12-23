import { NextRequest, NextResponse } from 'next/server';
import { WORKSPACE_TABLE, classRecordPrefix, requireClassStaff, workspaceError } from '@/lib/server/class-staff';
import { listKey, normalizeListConfig } from '@/lib/classes/class-list';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };
const MAX_HTML = 2_000_000;

/** GET → saved layouts and the PDF bank for a class. `?document=<id>` → one saved list, to reopen. */
export async function GET(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const auth = await requireClassStaff(id);
  if (auth.error) return auth.error;
  const documentId = new URL(request.url).searchParams.get('document');
  const table = auth.admin.from(WORKSPACE_TABLE);
  if (documentId) {
    const { data, error } = await table.select('id, payload').eq('id', documentId).eq('kind', 'class_list_document').like('record_key', `${classRecordPrefix(id, 'class_list_document')}%`).maybeSingle();
    if (error) return workspaceError(error.message);
    if (!data) return NextResponse.json({ error: 'That saved list no longer exists.' }, { status: 404 });
    return NextResponse.json({ id: data.id, title: data.payload?.title ?? '', html: data.payload?.html ?? '' }, { headers: { 'Cache-Control': 'no-store' } });
  }
  // The page itself is left out here: only its details are needed to list it.
  const { data, error } = await table
    .select('id, kind, title:payload->>title, updated_at, config:payload->config, count:payload->count')
    .in('kind', ['class_list_layout', 'class_list_document']).like('record_key', `class:${id}:%`).order('updated_at', { ascending: false }).limit(300);
  if (error) return workspaceError(error.message);
  const rows = (data ?? []) as any[];
  return NextResponse.json({
    layouts: rows.filter((r) => r.kind === 'class_list_layout').map((r) => ({ id: r.id, title: r.title, config: normalizeListConfig(r.config) })),
    documents: rows.filter((r) => r.kind === 'class_list_document').map((r) => ({ id: r.id, title: r.title, count: Number(r.count) || 0, updated_at: r.updated_at, config: normalizeListConfig(r.config) })),
  }, { headers: { 'Cache-Control': 'no-store' } });
}

/** Saves a layout or a finished list. The same title replaces the earlier copy. */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const auth = await requireClassStaff(id);
  if (auth.error) return auth.error;
  const body = await request.json().catch(() => ({}));
  const kind = body?.kind === 'document' ? 'class_list_document' : body?.kind === 'layout' ? 'class_list_layout' : null;
  const title = String(body?.title ?? '').trim().slice(0, 160);
  if (!kind || !title) return NextResponse.json({ error: 'Give the list a name first.' }, { status: 400 });
  const html = kind === 'class_list_document' ? String(body?.html ?? '') : '';
  if (kind === 'class_list_document' && !html) return NextResponse.json({ error: 'There is nothing to save yet.' }, { status: 400 });
  if (html.length > MAX_HTML) return NextResponse.json({ error: 'This list is too long to keep. Choose fewer classes.' }, { status: 413 });
  const row = {
    school_id: auth.cls.school_id, kind, record_key: classRecordPrefix(id, kind) + listKey(title), updated_by: auth.caller.id, updated_at: new Date().toISOString(),
    payload: { title, config: normalizeListConfig(body?.config), ...(html ? { html, count: Math.max(0, Math.trunc(Number(body?.count)) || 0) } : {}) },
  };
  const { data, error } = await auth.admin.from(WORKSPACE_TABLE).upsert(row, { onConflict: 'record_key' }).select('id').single();
  if (error) return workspaceError(error.message);
  return NextResponse.json({ id: data.id });
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const auth = await requireClassStaff(id);
  if (auth.error) return auth.error;
  const record = new URL(request.url).searchParams.get('record') ?? '';
  const { error } = await auth.admin.from(WORKSPACE_TABLE).delete()
    .eq('id', record).in('kind', ['class_list_layout', 'class_list_document']).like('record_key', `class:${id}:%`);
  if (error) return workspaceError(error.message);
  return NextResponse.json({ ok: true });
}
