import { r2Copy, r2Delete } from '@/lib/r2/client';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { MOST_STORED_BYTES, typeOf } from './recording-rules';

/**
 * A class recording goes away after its last day. A good lesson can be kept in the Library: it gets a file of its
 * own there, so the recording still ends on its day and the Library decides how long the lesson stays.
 */
export const KEPT = 'kept-lessons/';
export class KeepProblem extends Error {}

/** Everything lessons take up: class recordings, and the ones kept in the Library. */
export async function storedBytes(db: any): Promise<number> {
  const [recordings, kept] = await Promise.all([
    allRows<any>(db.from('session_recordings').select('id, size_bytes').eq('status', 'ready').order('id')),
    allRows<any>(db.from('files').select('id, file_size').like('storage_path', `${KEPT}%`).order('id')),
  ]);
  const error = recordings.error ?? kept.error;
  if (error) throw new Error(error.message);
  return (recordings.data ?? []).reduce((sum: number, r: any) => sum + (Number(r.size_bytes) || 0), 0)
    + (kept.data ?? []).reduce((sum: number, r: any) => sum + (Number(r.file_size) || 0), 0);
}

const pathOf = (recordingId: string, key: string) => `${KEPT}${recordingId}.${key.split('.').pop()}`;

/** Which of these recordings are in the Library now, and as which item. */
export async function keptItems(db: any, recordingIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!recordingIds.length) return out;
  const { data, error } = await db.from('files').select('storage_path, content_library(id)').in('storage_path', recordingIds.flatMap((id) => [`${KEPT}${id}.mp4`, `${KEPT}${id}.webm`]));
  if (error) throw new Error(error.message);
  for (const file of data ?? []) {
    const item = [file.content_library ?? []].flat()[0];
    if (item) out.set(String(file.storage_path).slice(KEPT.length).split('.')[0], item.id);
  }
  return out;
}

type Kept = { id: string; r2_key: string | null; status: string; title: string | null; size_bytes: number | null; program_id: string | null; school_id: string | null };

/** The office keeps a lesson for every school, a teacher for the school it was taught in. Returns the Library item. */
export async function keepInLibrary(db: any, rec: Kept, by: { id: string; role: string }, title: string): Promise<string> {
  if (rec.status !== 'ready' || !rec.r2_key) throw new KeepProblem('This recording is not ready yet.');
  const already = (await keptItems(db, [rec.id])).get(rec.id);
  if (already) return already;
  const size = Number(rec.size_bytes) || 0;
  if (await storedBytes(db) + size > MOST_STORED_BYTES) throw new KeepProblem('There is no free space left. Delete some old recordings first.');
  const school = by.role === 'admin' ? null : rec.school_id;
  const path = pathOf(rec.id, rec.r2_key), now = new Date().toISOString();
  await r2Copy(rec.r2_key, path);
  let fileId: string | null = null;
  try {
    const name = path.slice(KEPT.length);
    const { data: file, error } = await db.from('files').insert({
      school_id: school, uploaded_by: by.id, filename: name, original_filename: name, file_type: name.split('.').pop(), mime_type: typeOf(path), file_size: size,
      storage_path: path, storage_provider: 'r2', public_url: `${process.env.NEXT_PUBLIC_APP_URL ?? ''}/api/media/${path}`, metadata: { recording_id: rec.id }, created_at: now, updated_at: now,
    }).select('id').single();
    if (error) throw new Error(error.message);
    fileId = file.id;
    const { data: item, error: itemError } = await db.from('content_library').insert({
      school_id: school, created_by: by.id, title, content_type: 'video', file_id: file.id, category: 'Recorded lesson', tags: ['recorded lesson'],
      program_id: rec.program_id, is_active: true, is_approved: true, approved_by: by.id, approved_at: now, created_at: now, updated_at: now,
    }).select('id').single();
    if (itemError) throw new Error(itemError.message);
    return item.id;
  } catch (cause) {
    if (fileId) await db.from('files').delete().eq('id', fileId);
    await r2Delete(path).catch(() => {});
    throw cause;
  }
}

/** A kept lesson taken out of the Library gives its space back, unless a course still shows it. */
export async function dropKeptFile(db: any, fileId: string | null): Promise<boolean> {
  if (!fileId) return false;
  const { data: file, error } = await db.from('files').select('id, storage_path, public_url').eq('id', fileId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!file || !String(file.storage_path).startsWith(KEPT)) return false;
  const [courses, items] = await Promise.all([
    db.from('course_materials').select('id').eq('file_url', file.public_url).limit(1),
    db.from('content_library').select('id').eq('file_id', file.id).limit(1),
  ]);
  if (courses.error || items.error) throw new Error((courses.error ?? items.error).message);
  if (courses.data?.length || items.data?.length) return false;
  await r2Delete(file.storage_path);
  const { error: dropError } = await db.from('files').delete().eq('id', file.id);
  if (dropError) throw new Error(dropError.message);
  return true;
}
