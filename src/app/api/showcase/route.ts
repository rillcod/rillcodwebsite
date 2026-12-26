import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { filmIn, filmKey, isFilmKey, isSiteKey } from '@/lib/lab/site';
import { getTeacherClassScope } from '@/lib/server/teacher-class-scope';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const FIELDS = 'id, title, description, file_url, is_published, is_pinned, updated_at, school_id, student_id, schools(name), portal_users!showcase_items_student_id_fkey(full_name, class_id, school_id)';

type Me = { id: string; role: string; school_id: string | null };
async function signedIn(): Promise<Me | null> {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const { data } = await (createAdminClient() as any).from('portal_users').select('id, role, school_id, is_active, is_deleted').eq('id', user.id).maybeSingle();
  return data?.is_active && !data.is_deleted ? data : null;
}

/** Which learners' work this person may manage: all for an admin, their own classes for a teacher. */
async function manages(db: any, me: Me): Promise<(learner: { class_id?: string | null } | null) => boolean> {
  if (me.role === 'admin') return () => true;
  if (me.role !== 'teacher') return () => false;
  const { classIds } = await getTeacherClassScope(db, me.id, me.school_id);
  return (learner) => !!learner?.class_id && classIds.includes(learner.class_id);
}

/** Films and websites. Staff see what is hidden too. A learner and a school see what their school has online. */
export async function GET() {
  try {
    const me = await signedIn();
    if (!me) return reply({ error: 'Please sign in.' }, 401);
    const db = createAdminClient() as any;
    const staff = me.role === 'admin' || me.role === 'teacher';
    let query = db.from('showcase_items').select(FIELDS).not('file_url', 'is', null);
    if (!staff) {
      if (!me.school_id) return reply({ data: { items: [], canAdd: false } });
      query = query.eq('school_id', me.school_id).eq('is_published', true);
    }
    const { data, error } = await allRows<any>(query);
    if (error) throw error;
    const mine = await manages(db, me);
    const items = ((data ?? []) as any[])
      .filter((row) => (isSiteKey(row.file_url) || isFilmKey(row.file_url)) && (!staff || mine(row.portal_users)))
      .sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || String(b.updated_at).localeCompare(String(a.updated_at)))
      .map((row) => ({
        id: row.id, title: row.title, about: row.description ?? '', film: isFilmKey(row.file_url) ? filmIn(row.file_url) : null,
        online: row.is_published, first: row.is_pinned, school: row.schools?.name ?? '', learner: staff ? row.portal_users?.full_name ?? '' : '',
      }));
    return reply({ data: { items, canAdd: staff } });
  } catch (error) {
    console.error('[showcase]', error);
    return reply({ error: 'The showcase could not be opened. Please try again.' }, 500);
  }
}

/** What YouTube knows about this film. Null when there is no such film or nobody may watch it. */
async function lookUp(film: string): Promise<{ title: string } | null> {
  const found = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${film}`)}`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if ([400, 401, 403, 404].includes(found.status)) return null;
  if (!found.ok) throw new Error(`YouTube ${found.status}`);
  return { title: String((await found.json()).title ?? '') };
}

/** POST { learner, link, title?, about?, agreed } — put a film online. The film itself stays on YouTube. */
export async function POST(req: NextRequest) {
  try {
    const me = await signedIn();
    if (!me) return reply({ error: 'Please sign in.' }, 401);
    const { learner, link, title, about, agreed } = await req.json().catch(() => ({}));
    if (!isId(learner)) return reply({ error: 'Choose the team or learner who made it.' }, 400);
    const film = typeof link === 'string' ? filmIn(link) : null;
    if (!film) return reply({ error: 'Paste the link of the film on YouTube.' }, 400);
    if (agreed !== true) return reply({ error: 'Please confirm that you watched it and the parents agreed.' }, 400);
    const db = createAdminClient() as any;
    const { data: person, error: personError } = await db.from('portal_users').select('id, class_id, school_id').eq('id', learner).eq('role', 'student').maybeSingle();
    if (personError) throw personError;
    if (!person || !(await manages(db, me))(person)) return reply({ error: 'Only the class teacher or an administrator can do this.' }, 403);

    let known: { title: string } | null;
    try { known = await lookUp(film); } catch { return reply({ error: 'YouTube did not answer. Please try again in a minute.' }, 503); }
    if (!known) return reply({ error: 'YouTube cannot find this film, or it is private. On YouTube, set it to Public or Unlisted, then try again.' }, 400);

    const key = filmKey(film);
    const words = (value: unknown, most: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');
    const row = { title: words(title, 90) || words(known.title, 90) || 'Our film', description: words(about, 300) || null, is_published: true, updated_at: new Date().toISOString() };
    // The same film is one entry, however often it is added.
    const { data: old, error: findError } = await db.from('showcase_items').select('id, portal_users!showcase_items_student_id_fkey(class_id)').eq('file_url', key).order('created_at').limit(1).maybeSingle();
    if (findError) throw findError;
    if (old && !(await manages(db, me))(old.portal_users)) return reply({ error: 'This film is already in the showcase for another class.' }, 409);
    const { error } = old
      ? await db.from('showcase_items').update({ ...row, student_id: person.id, school_id: person.school_id }).eq('id', old.id)
      : await db.from('showcase_items').insert({ ...row, student_id: person.id, school_id: person.school_id, item_type: 'project', file_url: key });
    if (error) throw error;
    return reply({ data: { title: row.title } });
  } catch (error) {
    console.error('[showcase add]', error);
    return reply({ error: 'That did not work. Please try again.' }, 500);
  }
}

/** PATCH { id, online?, first?, agreed? } — take work down, put it back, or show it first. */
export async function PATCH(req: NextRequest) {
  try {
    const me = await signedIn();
    if (!me) return reply({ error: 'Please sign in.' }, 401);
    const { id, online, first, agreed } = await req.json().catch(() => ({}));
    if (!isId(id) || (typeof online !== 'boolean' && typeof first !== 'boolean')) return reply({ error: 'Choose what to change.' }, 400);
    if (online === true && agreed !== true) return reply({ error: 'Please confirm that the parents agreed.' }, 400);
    const db = createAdminClient() as any;
    const { data: item, error: itemError } = await db.from('showcase_items').select('id, portal_users!showcase_items_student_id_fkey(class_id)').eq('id', id).maybeSingle();
    if (itemError) throw itemError;
    if (!item || !(await manages(db, me))(item.portal_users)) return reply({ error: 'Only the class teacher or an administrator can do this.' }, 403);
    const { error } = await db.from('showcase_items').update({ ...(typeof online === 'boolean' && { is_published: online }), ...(typeof first === 'boolean' && { is_pinned: first, pinned_by: first ? me.id : null }) }).eq('id', id);
    if (error) throw error;
    return reply({ data: { ok: true } });
  } catch (error) {
    console.error('[showcase change]', error);
    return reply({ error: 'That did not work. Please try again.' }, 500);
  }
}
