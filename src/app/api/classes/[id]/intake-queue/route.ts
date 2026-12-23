import { NextRequest, NextResponse } from 'next/server';
import { WORKSPACE_TABLE, classRecordPrefix, requireClassStaff, workspaceError } from '@/lib/server/class-staff';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };
const text = (v: unknown, max: number) => (v == null ? undefined : String(v).slice(0, max));

/** POST { add, remove } → applies this phone's changes and returns the class's whole waiting list. */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const auth = await requireClassStaff(id);
  if (auth.error) return auth.error;
  const body = await request.json().catch(() => ({}));
  const table = () => auth.admin.from(WORKSPACE_TABLE);
  const prefix = classRecordPrefix(id, 'class_intake_entry');
  const now = new Date().toISOString();

  const add = (Array.isArray(body?.add) ? body.add : []).slice(0, 300)
    .filter((e: any) => e?.localId && String(e?.full_name ?? '').trim())
    .map((e: any) => ({
      school_id: auth.cls.school_id, kind: 'class_intake_entry', record_key: prefix + String(e.localId).slice(0, 80),
      updated_by: auth.caller.id, updated_at: now,
      payload: {
        localId: String(e.localId).slice(0, 80), full_name: text(e.full_name, 160), grade: text(e.grade, 40) ?? '',
        parent_name: text(e.parent_name, 160), parent_phone: text(e.parent_phone, 40) ?? '',
        matched_student_id: e.matched_student_id ? text(e.matched_student_id, 120) : null,
        matched_label: text(e.matched_label, 160) ?? null, matched_verified: e.matched_verified === true, consent_signed: e.consent_signed === true, is_new: e.is_new === true,
      },
    }));
  if (add.length) {
    const { error } = await table().upsert(add, { onConflict: 'record_key' });
    if (error) return workspaceError(error.message);
  }
  const remove = (Array.isArray(body?.remove) ? body.remove : []).map(String).slice(0, 300);
  for (let i = 0; i < remove.length; i += 100) {
    const { error } = await table().delete().eq('kind', 'class_intake_entry').in('record_key', remove.slice(i, i + 100).map((key: string) => prefix + key.slice(0, 80)));
    if (error) return workspaceError(error.message);
  }
  const { data, error } = await table().select('payload').eq('kind', 'class_intake_entry').like('record_key', `${prefix}%`).order('created_at', { ascending: false }).limit(1000);
  if (error) return workspaceError(error.message);
  return NextResponse.json({ entries: (data ?? []).map((r: any) => r.payload) }, { headers: { 'Cache-Control': 'no-store' } });
}
