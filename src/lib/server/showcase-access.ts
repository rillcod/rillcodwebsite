import 'server-only';
import { getTeacherClassScope } from '@/lib/server/teacher-class-scope';
import { extraPlaces } from '@/lib/programmes/places';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export type Me = { id: string; role: string; school_id: string | null; class_id: string | null; also?: { class_id: string | null; school_id: string | null }[] };
/** A showcase entry with whose it is. A post about a class carries the class itself. */
export type Entry = { item_type: string; is_published: boolean; school_id: string | null; class_id: string | null; portal_users: { class_id: string | null } | null };

export async function signedIn(): Promise<Me | null> {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const { data } = await (createAdminClient() as any).from('portal_users').select('id, role, school_id, class_id, is_active, is_deleted').eq('id', user.id).maybeSingle();
  if (!data?.is_active || data.is_deleted) return null;
  // A learner also sees the posts of a programme they attend beside their home class.
  return data.role === 'student' ? { ...data, also: await extraPlaces(createAdminClient(), data.id, data.class_id).catch(() => []) } : data;
}

export const classOf = (entry: Pick<Entry, 'class_id' | 'portal_users'>) => entry.class_id ?? entry.portal_users?.class_id ?? null;

/** Which classes' work this person may manage: all for an admin, their own classes for a teacher. */
export async function manages(db: any, me: Me): Promise<(classId: string | null) => boolean> {
  if (me.role === 'admin') return () => true;
  if (me.role !== 'teacher') return () => false;
  const { classIds } = await getTeacherClassScope(db, me.id, me.school_id);
  return (classId) => !!classId && classIds.includes(classId);
}

/** What someone who does not manage it may see: what is on the website, and posts kept for the class and the school. */
export function maySee(me: Me, entry: Entry): boolean {
  if (me.also?.some((place) => maySee({ ...me, ...place, also: undefined }, entry))) return true;
  if (!me.school_id || entry.school_id !== me.school_id) return false;
  if (entry.is_published) return true;
  if (entry.item_type !== 'class') return false;
  return me.role === 'school' || (me.role === 'student' && !!me.class_id && entry.class_id === me.class_id);
}
