import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { clipIn, clipKey, clipPath, filmIn, filmKey, isFilmKey, isSiteKey } from '@/lib/lab/site';
import { formsOnFile } from '@/lib/consent/forms-on-file';
import { removeMedia } from '@/lib/schools/gallery-media';
import { classOf, manages, maySee, signedIn } from '@/lib/server/showcase-access';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const FIELDS = 'id, title, description, file_url, item_type, is_published, is_pinned, updated_at, school_id, student_id, class_id, schools(name), classes(name), portal_users!showcase_items_student_id_fkey(full_name, class_id, school_id)';
const OWNER = 'id, item_type, file_url, class_id, portal_users!showcase_items_student_id_fkey(class_id)';
const NOT_YOURS = 'Only the class teacher or an administrator can do this.';

/**
 * Films, websites and class posts. Staff see what is hidden too. Others see the website and their own class's posts.
 * GET ?forms=<class> — for its teacher: which learners of the class have a consent form in the app.
 */
export async function GET(req: NextRequest) {
  try {
    const me = await signedIn();
    if (!me) return reply({ error: 'Please sign in.' }, 401);
    const db = createAdminClient() as any;
    const room = req.nextUrl.searchParams.get('forms');
    if (room) {
      if (!isId(room) || !(await manages(db, me))(room)) return reply({ error: NOT_YOURS }, 403);
      const { data, error } = await db.from('portal_users').select('id').eq('class_id', room).eq('role', 'student');
      if (error) throw error;
      return reply({ data: { learners: await formsOnFile(db, (data ?? []).map((one: { id: string }) => one.id)) } });
    }
    const staff = me.role === 'admin' || me.role === 'teacher';
    let query = db.from('showcase_items').select(FIELDS).not('file_url', 'is', null);
    if (!staff) {
      if (!me.school_id) return reply({ data: { items: [], canAdd: false } });
      query = query.eq('school_id', me.school_id);
    }
    const { data, error } = await allRows<any>(query);
    if (error) throw error;
    const mine = await manages(db, me);
    const items = ((data ?? []) as any[])
      .filter((row) => (isSiteKey(row.file_url) || isFilmKey(row.file_url) || clipIn(row.file_url)) && (staff ? mine(classOf(row)) : maySee(me, row)))
      .sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || String(b.updated_at).localeCompare(String(a.updated_at)))
      .map((row) => {
        const clip = clipIn(row.file_url);
        return {
          id: row.id, title: row.title, about: row.description ?? '', film: isFilmKey(row.file_url) ? filmIn(row.file_url) : null,
          clip: clip && { kind: clip.kind, src: clipPath(row.id) }, inClass: row.item_type === 'class', room: row.item_type === 'class' ? row.classes?.name ?? '' : '',
          online: row.is_published, first: row.is_pinned, school: row.schools?.name ?? '', learner: staff ? row.portal_users?.full_name ?? '' : '',
        };
      });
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

/**
 * POST { learner, link, title?, about?, agreed } — put a learners' film online. The film stays on YouTube.
 * POST { room, learner?, link | media, title?, about?, everyone, agreed? } — a class at work. `media` is a
 * photo or video already in the school's gallery. Without `everyone`, only the class and the school see it.
 */
export async function POST(req: NextRequest) {
  try {
    const me = await signedIn();
    if (!me) return reply({ error: 'Please sign in.' }, 401);
    const { learner, link, media, room, title, about, everyone, agreed } = await req.json().catch(() => ({}));
    const inClass = isId(room);
    const online = inClass ? everyone === true : true;
    if (!inClass && !isId(learner)) return reply({ error: 'Choose the team or learner who made it.' }, 400);
    const film = typeof link === 'string' ? filmIn(link) : null;
    const upload = inClass && isId(media) ? media : null;
    if (!film && !upload) return reply({ error: inClass ? 'Choose a photo or video, or paste a YouTube link.' : 'Paste the link of the film on YouTube.' }, 400);
    if (online && agreed !== true) return reply({ error: 'Please confirm that you watched it and the parents agreed.' }, 400);

    const db = createAdminClient() as any;
    const mine = await manages(db, me);
    let person: { id: string; class_id: string | null; school_id: string | null } | null = null;
    if (isId(learner)) {
      const { data, error } = await db.from('portal_users').select('id, class_id, school_id').eq('id', learner).eq('role', 'student').maybeSingle();
      if (error) throw error;
      person = data;
      if (!person || !mine(person.class_id)) return reply({ error: NOT_YOURS }, 403);
      if (inClass && person.class_id !== room) return reply({ error: 'This learner is not in that class.' }, 400);
    }
    let schoolId = person?.school_id ?? null;
    if (inClass) {
      if (!mine(room)) return reply({ error: NOT_YOURS }, 403);
      const { data, error } = await db.from('classes').select('school_id').eq('id', room).maybeSingle();
      if (error) throw error;
      if (!data) return reply({ error: 'This class could not be found.' }, 404);
      schoolId = data.school_id ?? schoolId;
    }

    let key: string, called = '';
    if (upload) {
      const { data, error } = await db.from('school_gallery_media').select('id, school_id, title, media_type, r2_key, uploaded_by').eq('id', upload).maybeSingle();
      if (error) throw error;
      if (!data?.r2_key || data.school_id !== schoolId || (me.role !== 'admin' && data.uploaded_by !== me.id)) return reply({ error: 'This photo or video could not be found. Please choose it again.' }, 404);
      key = clipKey(data.id, data.media_type);
      called = data.title;
    } else {
      let known: { title: string } | null;
      try { known = await lookUp(film!); } catch { return reply({ error: 'YouTube did not answer. Please try again in a minute.' }, 503); }
      if (!known) return reply({ error: 'YouTube cannot find this film, or it is private. On YouTube, set it to Public or Unlisted, then try again.' }, 400);
      key = filmKey(film!);
      called = known.title;
    }

    const words = (value: unknown, most: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');
    const row = {
      title: words(title, 90) || words(called, 90) || 'Our film', description: words(about, 300) || null, is_published: online, updated_at: new Date().toISOString(),
      item_type: inClass ? 'class' : 'project', class_id: inClass ? room : null, student_id: person?.id ?? null, school_id: schoolId,
    };
    // The same film is one entry, however often it is added.
    const { data: old, error: findError } = await db.from('showcase_items').select(OWNER).eq('file_url', key).order('created_at').limit(1).maybeSingle();
    if (findError) throw findError;
    if (old && !mine(classOf(old))) return reply({ error: 'This film is already in the showcase for another class.' }, 409);
    const { error } = old
      ? await db.from('showcase_items').update(row).eq('id', old.id)
      : await db.from('showcase_items').insert({ ...row, file_url: key });
    if (error) throw error;
    return reply({ data: { title: row.title, online } });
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
    const { data: item, error: itemError } = await db.from('showcase_items').select(OWNER).eq('id', id).maybeSingle();
    if (itemError) throw itemError;
    if (!item || !(await manages(db, me))(classOf(item))) return reply({ error: NOT_YOURS }, 403);
    const { error } = await db.from('showcase_items').update({ ...(typeof online === 'boolean' && { is_published: online }), ...(typeof first === 'boolean' && { is_pinned: first, pinned_by: first ? me.id : null }) }).eq('id', id);
    if (error) throw error;
    return reply({ data: { ok: true } });
  } catch (error) {
    console.error('[showcase change]', error);
    return reply({ error: 'That did not work. Please try again.' }, 500);
  }
}

/** DELETE { id } — remove a class post for good, with its photo or video. */
export async function DELETE(req: NextRequest) {
  try {
    const me = await signedIn();
    if (!me) return reply({ error: 'Please sign in.' }, 401);
    const { id } = await req.json().catch(() => ({}));
    if (!isId(id)) return reply({ error: 'Choose what to delete.' }, 400);
    const db = createAdminClient() as any;
    const { data: item, error: itemError } = await db.from('showcase_items').select(OWNER).eq('id', id).maybeSingle();
    if (itemError) throw itemError;
    if (!item || item.item_type !== 'class' || !(await manages(db, me))(classOf(item))) return reply({ error: NOT_YOURS }, 403);
    const clip = clipIn(item.file_url);
    if (clip) await removeMedia(db, clip.id);
    const { error } = await db.from('showcase_items').delete().eq('id', id);
    if (error) throw error;
    return reply({ data: { ok: true } });
  } catch (error) {
    console.error('[showcase delete]', error);
    return reply({ error: 'It could not be deleted. Please try again.' }, 500);
  }
}
