import type { SupabaseClient } from '@supabase/supabase-js';
import { deriveDocCoverage, findDuplicateDocs, type CoverageDoc } from './doc-coverage';

type Db = SupabaseClient<any>;

export interface ArchivedDuplicate {
  id: string;
  ref: string;
  replacedBy: string[];
}

/**
 * Archive (never delete) saved finance documents that another document replaces, so each
 * term keeps exactly one document. Archived copies stay restorable from "Show Archived".
 *
 * - `causedByRef` set (after a save): only copies replaced BY that document are archived,
 *   so a save never hides unrelated documents the person did not touch.
 * - `causedByRef` omitted ("Tidy up duplicates"): every duplicate for the school(s).
 */
export async function archiveDuplicateDocs(
  db: Db,
  opts: { schoolId?: string | null; schoolIds?: string[]; causedByRef?: string; actorId: string; dryRun?: boolean },
): Promise<ArchivedDuplicate[]> {
  let q = db
    .from('billing_document_archive')
    .select('id, doc_ref, school_id, term_label, created_at, metadata')
    .order('created_at', { ascending: false })
    .limit(1000);
  if (opts.schoolId) q = q.eq('school_id', opts.schoolId);
  else if (opts.schoolIds) {
    if (opts.schoolIds.length === 0) return [];
    q = q.in('school_id', opts.schoolIds);
  }
  const { data, error } = await q;
  if (error) throw new Error(error.message);

  const rows = data ?? [];
  const docs: CoverageDoc[] = rows.map((r: any) => ({
    id: r.id,
    ref: r.doc_ref,
    schoolId: r.school_id,
    savedAt: (typeof r.metadata?.updated_at === 'string' && r.metadata.updated_at) || r.created_at,
    archived: r.metadata?.archived === true,
    coverage: deriveDocCoverage(r),
  }));

  const dupes = findDuplicateDocs(docs);
  const out: ArchivedDuplicate[] = [];
  const now = new Date().toISOString();
  for (const r of rows as any[]) {
    const replacedBy = dupes.get(r.id);
    if (!replacedBy) continue;
    if (opts.causedByRef && !replacedBy.includes(opts.causedByRef)) continue;
    const duplicate = { id: r.id, ref: r.doc_ref, replacedBy };
    if (opts.dryRun) { out.push(duplicate); continue; }
    const meta = r.metadata && typeof r.metadata === 'object' ? r.metadata : {};
    const { error: updateError } = await db
      .from('billing_document_archive')
      .update({
        metadata: {
          ...meta,
          archived: true,
          archived_at: now,
          archived_by: opts.actorId,
          archived_reason: 'replaced',
          replaced_by: replacedBy,
        },
      })
      .eq('id', r.id);
    if (updateError) throw new Error(updateError.message); // report only what was really archived
    out.push(duplicate);
  }
  return out;
}
