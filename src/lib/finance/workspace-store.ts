import type { SupabaseClient } from '@supabase/supabase-js';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import {
  FINANCE_KINDS,
  parseWorkspaceKey,
  summarizeWorkspacePayload,
  type ParsedWorkspaceKey,
} from './workspace-keys';

/**
 * Server-side store for Finance Document Center workspace records
 * (`finance_workspace_records`). Every write is revision-checked: a write based on
 * an older revision than the database holds is refused with a conflict instead of
 * silently overwriting another admin's (or another device's) work.
 */

type Db = SupabaseClient<any>;

const TABLE = 'finance_workspace_records';
const MAX_PAYLOAD_BYTES = 2_000_000;
const RECORD_COLS =
  'id, record_key, school_id, kind, academic_year, term_number, section, payload, row_count, total_amount, revision, created_at, updated_at, deleted_at, updated_by, updater:portal_users!finance_workspace_records_updated_by_fkey(full_name)';

export interface WorkspaceRecordDto {
  key: string;
  kind: string;
  schoolId: string;
  academicYear: string | null;
  termNumber: string | null;
  section: string | null;
  /** null when the record is deleted (a tombstone tells devices to drop their copy). */
  payload: unknown;
  rowCount: number;
  totalAmount: number;
  revision: number;
  updatedAt: string;
  updatedByName: string | null;
  deleted: boolean;
}

export type WriteResult =
  | { ok: true; record: WorkspaceRecordDto }
  | { ok: false; status: 400 | 404 | 409 | 413 | 500; error: string; record?: WorkspaceRecordDto };

function toDto(row: any): WorkspaceRecordDto {
  const updater = Array.isArray(row.updater) ? row.updater[0] : row.updater;
  return {
    key: row.record_key,
    kind: row.kind,
    schoolId: row.school_id,
    academicYear: row.academic_year,
    termNumber: row.term_number,
    section: row.section,
    payload: row.deleted_at ? null : row.payload,
    rowCount: Number(row.row_count) || 0,
    totalAmount: Number(row.total_amount) || 0,
    revision: Number(row.revision) || 0,
    updatedAt: row.updated_at,
    updatedByName: updater?.full_name ?? null,
    deleted: Boolean(row.deleted_at),
  };
}

export function parseKeyForSchool(key: unknown): ParsedWorkspaceKey | null {
  return typeof key === 'string' ? parseWorkspaceKey(key.trim()) : null;
}

export async function listWorkspaceRecords(db: Db, schoolId: string): Promise<WorkspaceRecordDto[]> {
  // The store also holds class lists. Finance only ever reads its own kinds.
  const { data, error } = await allRows<any>(db
    .from(TABLE)
    .select(RECORD_COLS)
    .eq('school_id', schoolId)
    .in('kind', FINANCE_KINDS)
    .order('updated_at', { ascending: false }));
  if (error) throw new Error(error.message);
  return (data ?? []).map(toDto);
}

async function loadOne(db: Db, key: string): Promise<{ row: any | null; error?: string }> {
  const { data, error } = await db.from(TABLE).select(RECORD_COLS).eq('record_key', key).maybeSingle();
  if (error) return { row: null, error: error.message };
  return { row: data };
}

/**
 * Create or update one record.
 * - baseRevision = the revision this device last saw (null = it has never synced this key).
 */
export async function writeWorkspaceRecord(
  db: Db,
  input: { parsed: ParsedWorkspaceKey; payload: unknown; baseRevision: number | null; /** Null when the system wrote it, like a payment made online. */ actorId: string | null },
): Promise<WriteResult> {
  const { parsed, actorId, payload } = input;
  if (payload === undefined) return { ok: false, status: 400, error: 'payload is required' };
  const size = JSON.stringify(payload).length;
  if (size > MAX_PAYLOAD_BYTES) return { ok: false, status: 413, error: 'Record is too large to save' };

  const current = await loadOne(db, parsed.key);
  if (current.error) return { ok: false, status: 500, error: current.error };
  const existing = current.row;
  const now = new Date().toISOString();

  if (!existing) {
    const summary = summarizeWorkspacePayload(parsed.kind, payload);
    const { data, error } = await db
      .from(TABLE)
      .insert({
        record_key: parsed.key,
        school_id: parsed.schoolId,
        kind: parsed.kind,
        academic_year: parsed.academicYear,
        term_number: parsed.termNumber,
        section: parsed.section,
        payload,
        row_count: summary.rowCount,
        total_amount: summary.totalAmount,
        revision: 1,
        created_by: actorId,
        updated_by: actorId,
        updated_at: now,
      })
      .select(RECORD_COLS)
      .single();
    if (error) {
      // Someone else created it a moment ago: report a conflict with their copy.
      if (error.code === '23505') {
        const again = await loadOne(db, parsed.key);
        return { ok: false, status: 409, error: 'This record was just created elsewhere', record: again.row ? toDto(again.row) : undefined };
      }
      // The school no longer exists: retrying can never succeed.
      if (error.code === '23503') return { ok: false, status: 400, error: 'This school no longer exists' };
      return { ok: false, status: 500, error: error.message };
    }
    return { ok: true, record: toDto(data) };
  }

  if (input.baseRevision !== existing.revision) {
    return {
      ok: false,
      status: 409,
      error: existing.deleted_at ? 'This record was deleted on another device' : 'This record was changed elsewhere',
      record: toDto(existing),
    };
  }

  const summary = summarizeWorkspacePayload(parsed.kind, payload);
  const { data, error } = await db
    .from(TABLE)
    .update({
      payload,
      row_count: summary.rowCount,
      total_amount: summary.totalAmount,
      revision: existing.revision + 1,
      updated_by: actorId,
      updated_at: now,
      deleted_at: null,
      deleted_by: null,
    })
    .eq('id', existing.id)
    .eq('revision', existing.revision) // guards the read→write gap
    .select(RECORD_COLS)
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) {
    const again = await loadOne(db, parsed.key);
    return { ok: false, status: 409, error: 'This record was changed elsewhere', record: again.row ? toDto(again.row) : undefined };
  }
  return { ok: true, record: toDto(data) };
}

/** Soft delete: the payload stays in the row and in history, so it can be restored. */
export async function deleteWorkspaceRecord(
  db: Db,
  input: { parsed: ParsedWorkspaceKey; baseRevision: number | null; actorId: string },
): Promise<WriteResult> {
  const current = await loadOne(db, input.parsed.key);
  if (current.error) return { ok: false, status: 500, error: current.error };
  const existing = current.row;
  if (!existing) return { ok: false, status: 404, error: 'Not found' };
  if (existing.deleted_at) return { ok: true, record: toDto(existing) };
  if (input.baseRevision != null && input.baseRevision !== existing.revision) {
    return { ok: false, status: 409, error: 'This record was changed elsewhere', record: toDto(existing) };
  }
  const now = new Date().toISOString();
  const { data, error } = await db
    .from(TABLE)
    .update({ deleted_at: now, deleted_by: input.actorId, updated_by: input.actorId, updated_at: now, revision: existing.revision + 1 })
    .eq('id', existing.id)
    .eq('revision', existing.revision)
    .select(RECORD_COLS)
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) return { ok: false, status: 409, error: 'This record was changed elsewhere' };
  return { ok: true, record: toDto(data) };
}

export interface WorkspaceRevisionDto {
  revision: number;
  action: string;
  rowCount: number;
  totalAmount: number;
  changedAt: string;
  changedByName: string | null;
}

export async function listWorkspaceHistory(db: Db, key: string): Promise<{ record: WorkspaceRecordDto | null; revisions: WorkspaceRevisionDto[] }> {
  const current = await loadOne(db, key);
  if (current.error) throw new Error(current.error);
  if (!current.row) return { record: null, revisions: [] };
  const { data, error } = await db
    .from('finance_workspace_revisions')
    .select('revision, action, row_count, total_amount, changed_at, changer:portal_users!finance_workspace_revisions_changed_by_fkey(full_name)')
    .eq('record_id', current.row.id)
    .order('revision', { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return {
    record: toDto(current.row),
    revisions: (data ?? []).map((r: any) => {
      const changer = Array.isArray(r.changer) ? r.changer[0] : r.changer;
      return {
        revision: r.revision,
        action: r.action,
        rowCount: Number(r.row_count) || 0,
        totalAmount: Number(r.total_amount) || 0,
        changedAt: r.changed_at,
        changedByName: changer?.full_name ?? null,
      };
    }),
  };
}

/** Restore an earlier revision's payload as a NEW revision (history is never rewritten). */
export async function restoreWorkspaceRevision(
  db: Db,
  input: { parsed: ParsedWorkspaceKey; revision: number; actorId: string },
): Promise<WriteResult> {
  const current = await loadOne(db, input.parsed.key);
  if (current.error) return { ok: false, status: 500, error: current.error };
  if (!current.row) return { ok: false, status: 404, error: 'Not found' };
  const { data: rev, error } = await db
    .from('finance_workspace_revisions')
    .select('payload')
    .eq('record_id', current.row.id)
    .eq('revision', input.revision)
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!rev) return { ok: false, status: 404, error: 'That version no longer exists' };
  return writeWorkspaceRecord(db, {
    parsed: input.parsed,
    payload: rev.payload,
    baseRevision: current.row.revision,
    actorId: input.actorId,
  });
}
